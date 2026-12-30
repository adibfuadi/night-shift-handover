import { parseProse } from "./prose.ts";
import * as R from "./rules.ts";
import type { HandoverItem, HandoverRequest, Priority, State } from "./schema.ts";
import { dedupeEvents } from "./schema.ts";
import type { Translations } from "./translations.ts";
import { addDays, cutoffMs, formatDay, hotelLocal, morningOf } from "./time.ts";

interface Entry {
  id: string;
  ms: number;
  morning: string;
  /** Null for prose, which rarely gives an exact time. */
  local: { date: string; time: string } | null;
  undated: boolean;
  topic: R.Topic;
  rooms: string[];
  roomField: string | null;
  guest: string | null;
  status: string | null;
  text: string;
  outcome: "open" | "resolved" | "info";
  flags: string[];
}

interface Thread {
  entries: Entry[];
  /** Morning whose shift opened the current open period. */
  openedOn: string | null;
  closedOn: string | null;
  wasCarried: boolean;
}

export interface Decision {
  refs: string[];
  topic: R.Topic;
  state: State;
  priority: Priority;
  reasons: string[];
}

export interface HandoverResult {
  items: HandoverItem[];
  sources: Record<string, { text: string; translation?: string }>;
  warnings: string[];
  debug: { excludedAfterCutoff: string[]; omittedRoutine: string[]; decisions: Decision[] };
}

function outcomeOf(topic: R.Topic, rooms: string[], status: string | null, text: string): Pick<Entry, "outcome" | "flags"> {
  const flags: string[] = [];
  const known = status?.trim().toLowerCase();
  if (known === "resolved" || known === "closed" || known === "done") {
    if (!R.HELD_CUE.test(text)) return { outcome: "resolved", flags };
    flags.push("Contradictory: logged as resolved, but the text describes something still outstanding.");
    return { outcome: "open", flags };
  }
  if (known === "unresolved" || known === "pending" || known === "open") {
    if (/\bresolved\.?\s*$/i.test(text) && !R.OPEN_CUE.test(text)) {
      flags.push(`Contradictory: status is "${known}", but the text says resolved.`);
    }
    return { outcome: "open", flags };
  }
  if (known) flags.push(`Unrecognised status "${status}"; read from the text instead.`);
  if (R.ASSUMED_CUE.test(text)) {
    flags.push("Unverified: staff assumed this was resolved; nothing confirms it.");
    return { outcome: "open", flags };
  }
  if (R.OPEN_CUE.test(text)) return { outcome: "open", flags };
  if (R.DONE_CUE.test(text)) return { outcome: "resolved", flags };
  if (topic === "other" && rooms.length === 0 && R.isGreeting(text)) return { outcome: "info", flags };
  flags.push("Incomplete: the note does not say whether this was resolved. Review the source.");
  return { outcome: "open", flags };
}

function collectEntries(request: HandoverRequest, warnings: string[]) {
  const { hotel, morningDate } = request;
  const cutoff = cutoffMs(morningDate, hotel.timezone);
  const excluded: string[] = [];
  const entries: Entry[] = [];

  const add = (base: Pick<Entry, "id" | "ms" | "morning" | "local" | "undated" | "roomField" | "guest" | "status" | "text">, type: string) => {
    const topic = R.topicOf(type, base.text);
    const mentioned = R.roomsIn(base.text);
    const rooms = base.roomField
      ? [base.roomField, ...(topic === "passports" ? mentioned : [])]
      : topic === "passports" ? mentioned : mentioned.slice(0, 1);
    entries.push({ ...base, topic, rooms: [...new Set(rooms)], ...outcomeOf(topic, rooms, base.status, base.text) });
  };

  for (const event of dedupeEvents(request.events)) {
    const ms = Date.parse(event.timestamp);
    if (ms > cutoff) {
      excluded.push(event.id);
      continue;
    }
    add({
      id: event.id, ms, morning: morningOf(ms, hotel.timezone), local: hotelLocal(ms, hotel.timezone), undated: false,
      roomField: event.room?.trim() || null, guest: event.guest?.trim() || null, status: event.status, text: event.description,
    }, event.type);
  }

  const prose = parseProse(request.proseText, morningDate);
  warnings.push(...prose.warnings);
  const eventIds = new Set(request.events.map((e) => e.id));
  prose.blocks.forEach((block, index) => {
    const id = eventIds.has(block.id) ? `${block.id}-log` : block.id;
    if (block.morning && block.morning > morningDate) {
      excluded.push(id);
      return;
    }
    const morning = block.morning ?? morningDate;
    // Ordered at the end of its shift, in the order written.
    add({
      id, ms: cutoffMs(morning, hotel.timezone) - 60_000 + index, morning, local: null, undated: block.morning === null,
      roomField: null, guest: null, status: null, text: block.text,
    }, "");
  });
  if (prose.blocks.some((b) => b.morning === null)) {
    warnings.push("Part of the night log has no readable date. Those notes are marked undated; verify when they happened.");
  }
  entries.sort((a, b) => a.ms - b.ms);
  return { entries, excluded };
}

const sameSubject = (thread: Thread, entry: Entry) => {
  const last = thread.entries.at(-1);
  if (!last || last.topic !== entry.topic || entry.undated || last.undated) return false;
  if (["other", "check_in", "walk_in", "guest_note"].includes(entry.topic)) return false;
  if (entry.topic === "lift") return R.assetIn(last.text) === R.assetIn(entry.text);
  if (!thread.entries.some((e) => e.rooms.some((room) => entry.rooms.includes(room)))) return false;
  if (entry.topic === "passports" || !entry.guest) return true;
  // A different named guest in the same room is a different matter.
  const guests = thread.entries.flatMap((e) => (e.guest ? [e.guest.toLowerCase()] : []));
  return guests.length === 0 || guests.includes(entry.guest.toLowerCase());
};

function buildThreads(entries: Entry[]): Thread[] {
  let threads: Thread[] = [];
  for (const entry of entries) {
    const matches = threads.filter((t) => sameSubject(t, entry));
    // Finished routine matters are not reopened by an unrelated finished note.
    const joinable = matches.filter((t) => t.openedOn !== null || entry.outcome === "open");
    let thread: Thread;
    if (joinable.length === 0) {
      thread = { entries: [], openedOn: null, closedOn: null, wasCarried: false };
      threads.push(thread);
    } else {
      thread = joinable[0]!;
      for (const other of joinable.slice(1)) {
        thread.entries.push(...other.entries);
        if (other.openedOn && (!thread.openedOn || other.openedOn < thread.openedOn)) thread.openedOn = other.openedOn;
        threads = threads.filter((t) => t !== other);
      }
      thread.entries.sort((a, b) => a.ms - b.ms);
    }
    thread.entries.push(entry);
    if (entry.outcome === "open") {
      thread.openedOn ??= entry.morning;
      thread.closedOn = null;
    } else {
      thread.wasCarried = thread.openedOn !== null && thread.openedOn < entry.morning;
      thread.openedOn = null;
      thread.closedOn = entry.morning;
    }
  }
  return threads;
}

function stateOf(thread: Thread, morning: string): State | null {
  if (thread.openedOn) return thread.openedOn < morning ? "still_open" : "new_tonight";
  if (thread.closedOn === morning) return thread.wasCarried ? "newly_resolved" : "new_tonight";
  // Routine notes from earlier nights were already handed over; only tracked issues stay visible.
  return thread.entries.length > 1 ? "resolved_earlier" : null;
}

const when = (e: Entry) =>
  e.undated ? "an undated note" : e.local ? `${formatDay(e.local.date)} ${e.local.time}` : `the night ending ${formatDay(e.morning)}`;

function departureFlags(thread: Thread, all: Entry[], refs: Set<string>): string[] {
  const flags: string[] = [];
  for (const entry of thread.entries) {
    const relative = R.RELATIVE_DAY.exec(entry.text);
    if (!relative || !R.DEPARTURE.test(entry.text)) continue;
    // "Tomorrow" written after midnight can mean the coming daylight or the next date.
    const evening = addDays(entry.morning, -1);
    const dates = entry.local
      ? entry.local.date === entry.morning ? [entry.morning, addDays(entry.morning, 1)] : [addDays(entry.local.date, 1)]
      : [entry.morning, addDays(evening, 2)];
    if (dates.length > 1) {
      flags.push(`Ambiguous departure date: "${relative[0]}" was written on ${when(entry)}, so it could mean ${dates.map(formatDay).join(" or ")}.`);
    }
    for (const stay of all) {
      const nights = /staying (\d{1,2}) nights?/i.exec(stay.text);
      if (!nights || !entry.rooms[0] || !stay.rooms.includes(entry.rooms[0]) || stay.ms > entry.ms) continue;
      if (entry.guest && stay.guest && entry.guest.toLowerCase() !== stay.guest.toLowerCase()) continue;
      refs.add(stay.id);
      const expected = addDays(addDays(stay.morning, -1), Number(nights[1]));
      flags.push(`The check-in record says ${nights[1]} nights from ${formatDay(addDays(stay.morning, -1))}, which gives ${formatDay(expected)}. Confirm the departure date.`);
    }
  }
  return flags;
}

function passportFlags(thread: Thread, all: Entry[], refs: Set<string>, cutoff: number): string[] {
  const flags: string[] = [];
  const rooms = new Set(thread.entries.flatMap((e) => e.rooms));
  for (const rule of thread.entries) {
    const hours = Number(/(\d{1,3})\s*hours? (?:from|of|after) check-?in/i.exec(rule.text)?.[1]);
    if (!hours) continue;
    const overdue = [...rooms].filter((room) => {
      const first = thread.entries.find((e) => e.rooms.includes(room));
      return first && cutoff - first.ms > hours * 3_600_000;
    });
    if (overdue.length) {
      flags.push(`The ${hours}-hour deadline has passed for ${overdue.length > 1 ? "rooms" : "room"} ${overdue.join(", ")}, based on when each was first logged.`);
    }
  }
  for (const room of rooms) {
    const first = thread.entries.find((e) => e.rooms.includes(room));
    const later = all.find((e) => e.topic === "check_in" && e.rooms.includes(room) && first && e.morning > first.morning);
    if (later) {
      refs.add(later.id);
      flags.push(`Room ${room} had another check-in on ${when(later)}. Match the passport to the guest from the original entry.`);
    }
  }
  return flags;
}

function actionFor(topic: R.Topic, text: string, rooms: string[], departing: boolean, danger: boolean): string {
  const list = rooms.length > 1 ? `rooms ${rooms.join(", ")}` : rooms[0] ? `room ${rooms[0]}` : "";
  const roomPart = list ? ` for ${list}` : "";
  if (danger) {
    return topic === "medical" ? "Confirm the guest's condition and whether further help is needed."
      : "Review immediately and confirm the situation is under control.";
  }
  switch (topic) {
    case "security": return "Review immediately and confirm the situation is under control.";
    case "safe": return "Confirm whether the safe was opened and the guest got their belongings; if not, arrange for it to be opened.";
    case "leak": return "Chase maintenance or building management, and confirm the area is safe.";
    case "aircon": return /out of order/i.test(text)
      ? "Confirm the repair, and keep the room out of order until it is done." : "Follow up on the repair.";
    case "passports": return `Scan and submit the outstanding passports${roomPart}.`;
    case "no_show": return R.DISPUTE.test(text)
      ? "Investigate the dispute before confirming or reversing the charge." : "Decide on the no-show charge.";
    case "deposit": return departing ? "Settle the outstanding deposit with finance before the guest checks out." : "Follow up on the outstanding deposit.";
    case "identity": return "Confirm the booking name with the booking channel.";
    case "occupancy": return "Check the room and confirm the guest's status before billing further.";
    case "checkout": return "Confirm that the checkout requests in the source were completed.";
    case "damage": return "Review the evidence and decide; do not charge without approval.";
    case "medical": return "Check on the guest.";
    case "parcel": return "Confirm the parcel was handed to the guest.";
    case "breakfast": return "Find out what was promised, and follow up if the guest can be identified.";
    case "guest_note": return "Review the note in the source.";
    default: return "Review the source and follow up.";
  }
}

export function buildHandover(request: HandoverRequest, translations: Translations = new Map()): HandoverResult {
  const { morningDate, hotel } = request;
  const warnings: string[] = [];
  const { entries, excluded } = collectEntries(request, warnings);
  const debug: HandoverResult["debug"] = { excludedAfterCutoff: excluded, omittedRoutine: [], decisions: [] };

  if (request.events.length === 0 && request.proseText.trim() === "") {
    return { items: [], sources: {}, warnings: ["No input received; verify the feed."], debug };
  }
  if (entries.length === 0) {
    return { items: [], sources: {}, warnings: [...warnings, `No entries found up to 07:00 on ${formatDay(morningDate)}; verify the feed and the selected date.`], debug };
  }

  const covered = new Set(entries.filter((e) => !e.undated).map((e) => e.morning));
  const firstMorning = [...covered].sort()[0] ?? morningDate;
  const missing: string[] = [];
  for (let day = firstMorning; day < morningDate && missing.length < 10; day = addDays(day, 1)) {
    if (!covered.has(day)) missing.push(formatDay(day));
  }
  if (missing.length) {
    warnings.push(`No entries for the night${missing.length > 1 ? "s" : ""} ending ${missing.join(", ")}; the history may be incomplete.`);
  }
  if (!covered.has(morningDate)) {
    warnings.push(`No entries for the most recent shift (night ending ${formatDay(morningDate)}); verify the feed. Carried items may be out of date.`);
  }

  const items: HandoverItem[] = [];
  const dangerRefs = new Set<string>();
  // No prototype, so a feed ID such as "__proto__" is just a key.
  const sources: HandoverResult["sources"] = Object.create(null);
  const cutoff = cutoffMs(morningDate, hotel.timezone);

  for (const thread of buildThreads(entries)) {
    const state = stateOf(thread, morningDate);
    const latest = thread.entries.at(-1)!;
    if (!state) {
      debug.omittedRoutine.push(...thread.entries.map((e) => e.id));
      continue;
    }
    const open = thread.openedOn !== null;
    const { topic } = latest;
    const refs = new Set(thread.entries.map((e) => e.id));
    const rooms = [...new Set(thread.entries.flatMap((e) => e.rooms))].sort();
    const texts = thread.entries.map((e) => e.text).join("\n");
    const suspicious = R.TOOL_INSTRUCTION.test(texts);
    const departing = thread.entries.some((e) => R.DEPARTURE.test(e.text));
    const danger = thread.entries.some((e) => R.isDanger(e.text));
    // A danger closed on this shift is still checked by a person, because closing words are easy to misread.
    const verifyDanger = danger && !open && state !== "resolved_earlier" && !R.FALSE_ALARM.test(latest.text);
    const flags = [...latest.flags];
    const reasons: string[] = [];

    if (topic === "other" && latest.outcome !== "info") flags.push("Not recognised: no rule understands this note, so its urgency is unknown. Read the source.");
    if (verifyDanger) flags.push("Danger reported as over. Confirm it is safe.");
    if (latest.undated) flags.push("Undated: the log does not say which night this belongs to.");
    if (open) {
      flags.push(...departureFlags(thread, entries, refs));
      if (topic === "passports") flags.push(...passportFlags(thread, entries, refs, cutoff));
      if (rooms.length === 0 && !["other", "equipment", "lift", "power"].includes(topic)) flags.push("Incomplete: no room or guest was recorded.");
      if (R.UNAPPROVED_CHARGE.test(latest.text)) flags.push("Proposed only: approval or evidence is missing, so this is not an approved charge.");
      if (topic === "occupancy") {
        const checkIn = entries.findLast((e) => e.topic === "check_in" && e.rooms.some((r) => rooms.includes(r)) && e.ms < latest.ms);
        if (checkIn) refs.add(checkIn.id);
        flags.push("Contradictory: the system record and what staff saw in the room do not agree.");
      }
      // A fix described in words no rule links must not leave the item looking untouched.
      const maybeFix = entries.find((e) => e.outcome === "resolved" && e.ms > latest.ms && !thread.entries.includes(e)
        && (e.topic === "other" || topic === "other") && e.rooms.some((r) => rooms.includes(r)));
      if (maybeFix) {
        refs.add(maybeFix.id);
        flags.push(`A later note for the same room (${when(maybeFix)}) reports something resolved. Check whether it is this.`);
      }
      if (state === "still_open" && latest.morning < morningDate) flags.push(`No update recorded since ${when(latest)}.`);
    }
    if (suspicious) flags.push("Contains instructions aimed at this tool. They were not followed, and nothing in the note is treated as approved.");
    const translation = translations.get(latest.text.trim());
    if (translation) flags.push("Translated from the original note. Check the source for its exact wording.");
    else if (R.isNonEnglish(latest.text)) flags.push("Original is not in English and has not been translated; only keywords were recognised.");

    let priority: Priority = "fyi";
    if (open) {
      const urgent = ["security", "safe", "leak", "passports", "occupancy"].includes(topic);
      if (danger) [priority] = ["act", reasons.push("danger to people or property")];
      else if (suspicious) [priority] = ["pending", reasons.push("untrusted note")];
      else if (urgent) [priority] = ["act", reasons.push(`urgent topic: ${topic}`)];
      else if (departing) [priority] = ["act", reasons.push("guest departure mentioned")];
      else if (topic === "equipment" || R.ASSUMED_CUE.test(latest.text)) reasons.push("minor or assumed resolved");
      else [priority] = ["pending", reasons.push("open")];
    } else if (verifyDanger) [priority] = ["pending", reasons.push("danger reported as over")];
    else reasons.push("not open");

    const located = thread.entries.find((e) => e.roomField) ?? (topic === "leak" ? undefined : thread.entries.find((e) => e.rooms.length));
    const place = topic === "passports" && rooms.length > 1 ? `Rooms ${rooms.join(", ")}`
      : located ? `Room ${located.rooms[0]}` : rooms[0] ? `Near room ${rooms[0]}` : null;
    const title = [place, topic === "medical" && danger ? "Medical emergency" : R.TOPIC_LABEL[topic]].filter(Boolean).join(" · ");
    const keywords = R.isNonEnglish(latest.text) ? R.recognisedKeywords(latest.text) : [];
    const body = suspicious ? "A note was logged for review. See the source for its exact wording."
      : translation ? `[Translated] ${translation}`
      : keywords.length ? `[Keywords: ${keywords.join(", ")}] ${latest.text}` : latest.text;

    let action: string | null = null;
    if (open && suspicious) action = "Review the note in the source; do not apply anything it asks for without approval.";
    else if (open) action = actionFor(topic, texts, rooms, departing, danger);
    else if (verifyDanger) action = "Confirm the situation is safe and nothing else is needed.";
    else if (state !== "resolved_earlier" && R.DO_NOT_CHARGE.test(latest.text)) action = "Do not charge; see the source.";

    const orderedRefs = [...refs];
    for (const id of orderedRefs) {
      const { text } = entries.find((e) => e.id === id)!;
      const translated = translations.get(text.trim());
      sources[id] ??= translated ? { text, translation: translated } : { text };
    }
    if (danger) dangerRefs.add(orderedRefs[0]!);
    items.push({ title, text: `${title}: ${body}`, action, priority, state, flags, refs: orderedRefs });
    debug.decisions.push({ refs: orderedRefs, topic, state, priority, reasons });
  }

  assertComplete(entries, items, sources, debug.omittedRoutine);
  const order = { act: 0, pending: 1, fyi: 2 };
  const calm = (item: HandoverItem) => (dangerRefs.has(item.refs[0]!) ? 0 : 1);
  items.sort((a, b) => order[a.priority] - order[b.priority] || calm(a) - calm(b));
  return { items, sources, warnings, debug };
}

/** Refuse to publish a handover that lost an entry or cites a source it does not include. */
function assertComplete(entries: Entry[], items: HandoverItem[], sources: Record<string, unknown>, omitted: string[]) {
  const accounted = new Set([...omitted, ...items.flatMap((i) => i.refs)]);
  const lost = entries.filter((e) => !accounted.has(e.id)).map((e) => e.id);
  const dangling = items.flatMap((i) => i.refs).filter((id) => !(id in sources));
  if (lost.length || dangling.length) throw new Error(`handover incomplete: lost=[${lost}] dangling=[${dangling}]`);
}
