import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildHandover } from "../src/handover.ts";
import type { HotelEvent } from "../src/schema.ts";
import { readTranslations } from "../src/translations.ts";

const read = (name: string) => readFileSync(new URL(`../data/${name}`, import.meta.url), "utf8");
const { hotel, events } = JSON.parse(read("events.json")) as { hotel: { id: string; name: string; timezone: string }; events: HotelEvent[] };
const proseText = read("night-logs.md");
const sample = (morningDate: string) => buildHandover({ hotel, events, proseText, morningDate });
const build = (morningDate: string, evs: HotelEvent[], prose = "", timezone = "+08:00") =>
  buildHandover({ hotel: { ...hotel, timezone }, events: evs, proseText: prose, morningDate });
const ev = (id: string, timestamp: string, over: Partial<HotelEvent> = {}): HotelEvent =>
  ({ id, timestamp, type: "maintenance", room: "101", guest: null, description: "Aircon not cooling.", status: "unresolved", ...over });
const byTitle = (h: ReturnType<typeof build>) => Object.fromEntries(h.items.map((i) => [i.title, `${i.priority}/${i.state}`]));
const find = (h: ReturnType<typeof build>, ref: string) => h.items.find((i) => i.refs.includes(ref))!;

describe("supplied data", () => {
  it("matches the expected 29 May handover", () => {
    const h = sample("2026-05-29");
    expect(byTitle(h)).toEqual({
      "Room 204 · Passport reporting": "act/still_open",
      "Rooms 207, 210, 211 · Passport reporting": "act/still_open",
      "Room 205 · Occupancy mismatch": "act/still_open",
      "Room 208 · Room safe": "act/still_open",
      "Room 220 · Checkout request": "act/new_tonight",
      "Room 112 · Air conditioning": "pending/still_open",
      "Room 309 · Booking name check": "pending/still_open",
      "Room 309 · Deposit": "pending/still_open",
      "Room 312 · No-show charge": "pending/new_tonight",
      Breakfast: "pending/new_tonight",
      "Room 301 · Guest unwell": "pending/new_tonight",
      "Near room 215 · Water leak": "fyi/newly_resolved",
      "Wi-Fi": "fyi/still_open",
      Equipment: "fyi/still_open",
    });
    // Later facts must not leak in: the 48-hour rule was first logged on 30 May.
    expect(JSON.stringify(h.items)).not.toMatch(/48|evt_0014|evt_0018|evt_0019|evt_002[0-356]/);
  });

  it("matches the expected 30 May handover", () => {
    const h = sample("2026-05-30");
    expect(byTitle(h)).toEqual({
      "Rooms 204, 207, 210, 211 · Passport reporting": "act/still_open",
      "Room 309 · Deposit": "act/still_open",
      "Room 205 · Occupancy mismatch": "act/still_open",
      "Room 208 · Room safe": "act/still_open",
      "Room 220 · Checkout request": "act/still_open",
      "Room 112 · Air conditioning": "pending/still_open",
      "Room 309 · Booking name check": "pending/still_open",
      "Room 312 · No-show charge": "pending/still_open",
      Breakfast: "pending/still_open",
      "Room 301 · Guest unwell": "pending/still_open",
      "Room 214 · Guest note": "pending/new_tonight",
      "Room 226 · Room damage": "pending/new_tonight",
      "Room 117 · Parcel": "pending/new_tonight",
      "Wi-Fi": "fyi/still_open",
      Equipment: "fyi/still_open",
      "Room 108 · Check-in": "fyi/new_tonight",
      "Room 305 · Noise": "fyi/new_tonight",
      "Room 230 · Deposit": "fyi/new_tonight",
      "Near room 215 · Water leak": "fyi/resolved_earlier",
    });
  });

  it("flags the contradictory and ambiguous records", () => {
    const h = sample("2026-05-30");
    expect(find(h, "evt_0014").flags.join()).toMatch(/Sat 30 May or Sun 31 May.*4 nights/s);
    expect(find(h, "evt_0019").flags.join()).toMatch(/48-hour deadline.*Room 210 had another check-in/s);
    expect(find(h, "evt_0022").flags.join()).toMatch(/Contradictory/);
    expect(find(h, "evt_0023").flags.join()).toMatch(/not an approved charge/);
    expect(find(h, "evt_0025").action).toMatch(/Do not charge/);
    expect(find(h, "evt_0024").title).toBe("Room 205 · Occupancy mismatch");
  });

  it("treats instructions in a guest note as data", () => {
    const h = sample("2026-05-30");
    const note = find(h, "evt_0026");
    expect(note.text).not.toMatch(/1000|all clear/i);
    expect(note.flags.join()).toMatch(/not followed/);
    expect(h.items.length).toBeGreaterThan(10);
  });

  it.each(["2026-05-26", "2026-05-27", "2026-05-28", "2026-05-29", "2026-05-30"])("quotes only real sources on %s", (date) => {
    const h = sample(date);
    const originals = new Set(events.map((e) => e.description));
    for (const { text } of Object.values(h.sources)) expect(originals.has(text) || proseText.includes(text)).toBe(true);
    for (const item of h.items) expect(item.refs.every((ref) => h.sources[ref])).toBe(true);
    expect(sample(date)).toEqual(h);
  });
});

describe("shift window and reconciliation", () => {
  it("includes 07:00 exactly and excludes one second later", () => {
    const h = build("2026-05-30", [ev("a", "2026-05-30T07:00:00+08:00"), ev("b", "2026-05-30T07:00:01+08:00", { room: "102" })]);
    expect(Object.keys(h.sources)).toEqual(["a"]);
  });

  it("uses the hotel timezone, not the timestamp's offset", () => {
    const h = build("2026-05-30", [ev("a", "2026-05-29T23:30:00Z")], "", "-05:00");
    expect(find(h, "a").state).toBe("new_tonight");
    expect(build("2026-05-30", [ev("a", "2026-05-29T23:30:00Z")]).items).toEqual([]);
  });

  it("follows open, resolved and reopened regardless of input order", () => {
    const evs = [
      ev("c", "2026-05-29T02:00:00+08:00", { description: "Aircon not cooling again." }),
      ev("a", "2026-05-27T02:00:00+08:00"),
      ev("b", "2026-05-28T02:00:00+08:00", { description: "Aircon fixed.", status: "resolved" }),
    ];
    expect(["2026-05-27", "2026-05-28", "2026-05-29", "2026-05-30"].map((d) => build(d, evs).items.map((i) => i.state)))
      .toEqual([["new_tonight"], ["newly_resolved"], ["new_tonight"], ["still_open"]]);
  });

  it("does not merge different matters or guests in one room", () => {
    const h = build("2026-05-30", [
      ev("a", "2026-05-29T02:00:00+08:00", { type: "deposit_issue", guest: "A", description: "No deposit." }),
      ev("b", "2026-05-30T02:00:00+08:00", { type: "deposit_issue", guest: "B", description: "Deposit taken.", status: "resolved" }),
      ev("c", "2026-05-30T03:00:00+08:00"),
    ]);
    expect(h.items).toHaveLength(3);
    expect(find(h, "a").state).toBe("still_open");
  });

  it("warns when the latest shift or an earlier night is missing", () => {
    expect(build("2026-05-30", [ev("a", "2026-05-27T02:00:00+08:00")]).warnings.join()).toMatch(/Thu 28 May, Fri 29 May.*most recent shift/s);
    expect(build("2026-05-01", [ev("a", "2026-05-27T02:00:00+08:00")]).warnings.join()).toMatch(/No entries found/);
  });
});

describe("unseen prose", () => {
  const night = "## Night of Tue 9 June → morning Wed 10 June\n\n";

  it("separates rooms written in one paragraph", () => {
    const h = build("2026-06-10", [], `${night}Room 402 aircon stopped working, needs a technician. 510 wifi was down but it is fixed now.`);
    expect(byTitle(h)).toEqual({ "Room 402 · Air conditioning": "pending/new_tonight", "Room 510 · Wi-Fi": "fyi/new_tonight" });
  });

  it("links prose in another language to an earlier event", () => {
    const h = build("2026-06-10", [ev("a", "2026-06-09T02:00:00+08:00", { room: "402" })], `${night}- Kamar 402 AC sudah diperbaiki, tamu senang dan tidur.`);
    expect(find(h, "a").state).toBe("newly_resolved");
  });

  it("surfaces notes it cannot interpret instead of dropping them", () => {
    const h = build("2026-06-10", [], `${night}- Zimmer 402: der Gast wartet auf Rückruf\n- お客様が荷物を探しています`);
    expect(h.items).toHaveLength(2);
    for (const item of h.items) {
      expect(item.priority).toBe("pending");
      expect(item.flags.join()).toMatch(/Incomplete/);
    }
  });

  it("marks undated notes and excludes later nights", () => {
    expect(build("2026-06-10", [], "Room 402 leak, not fixed.").items[0]!.flags.join()).toMatch(/Undated/);
    expect(build("2026-06-09", [ev("a", "2026-06-09T02:00:00+08:00")], `${night}- Room 402 leak, not fixed.`).items).toHaveLength(1);
  });
});

describe("translations", () => {
  const translations = readTranslations();
  const translated = (morningDate: string, prose = proseText) =>
    buildHandover({ hotel, events, proseText: prose, morningDate }, translations);

  it("shows the English text and keeps the original as the source", () => {
    const safe = translated("2026-05-30").items.find((i) => i.title === "Room 208 · Room safe")!;
    expect(safe.text).toMatch(/\[Translated\].*passport and some cash.*flight/);
    expect(safe.text).not.toMatch(/\p{Script=Han}/u);
    expect(safe.flags.join()).toMatch(/Ambiguous departure date.*Translated from the original/s);
    const h = translated("2026-05-28");
    const noShow = h.items.find((i) => i.title === "Room 312 · No-show charge")!;
    expect(noShow.text).toMatch(/already charged him for one night/);
    for (const ref of [...safe.refs, ...noShow.refs]) expect(events.some((e) => e.id === ref) || proseText.includes(h.sources[ref]!.text)).toBe(true);
  });

  it("changes neither priority nor state", () => {
    for (const date of ["2026-05-28", "2026-05-29", "2026-05-30"]) expect(byTitle(translated(date))).toEqual(byTitle(sample(date)));
  });

  it("does not reuse a translation once the note differs", () => {
    const safe = translated("2026-05-30", proseText.replace("208 房", "209 房")).items.find((i) => i.title === "Room 209 · Room safe")!;
    expect(safe.text).toMatch(/Keywords/);
    expect(safe.flags.join()).toMatch(/has not been translated/);
  });
});

describe("danger", () => {
  const night = "## Night of Tue 9 June → morning Wed 10 June\n\n";
  const one = (note: string) => {
    const h = build("2026-06-10", [], `${night}- ${note}`);
    expect(h.items).toHaveLength(1);
    return h.items[0]!;
  };

  it.each([
    "Fire in the kitchen.", "Smell of gas near the kitchen.", "Strong smell of gas in the basement, all ok now.",
    "Guest in 305 had chest pain, taken to hospital.", "Guest collapsed in the lobby.", "Guest in 502 stopped breathing.",
    "Carbon monoxide alarm went off.", "Man with a knife in the lobby.", "Child missing since 2am.", "Sparks from the socket in 401.",
    "Coffee machine is sparking.", "Guest in 303 threatening to hurt herself.",
    "Guest slipped in the bathroom and cut her head, lots of blood.", "Elderly guest fell down the stairs.",
    "Drunk man punched the receptionist.", "Someone is locked in the lift.", "Guest in 220 is not responding to knocks.",
    "Water is pouring through the ceiling.", "No smoke seen but strong gas smell in 201.",
    "厨房有煤气味", "302 客人胸口痛，送医院了", "Bau gas di dapur.", "Tamu 303 sakit dada, dibawa ke rumah sakit.",
  ])("puts %s in the first group", (note) => {
    expect(one(note).priority).toBe("act");
  });

  it("lists danger above other urgent items", () => {
    const h = build("2026-06-10", [], `${night}- Room 402 leak, not fixed.\n- Room 410 guest asked for an invoice.\n- Good evening!\n- Smell of gas near the kitchen.`);
    expect(h.items.map((i) => i.priority)).toEqual(["act", "act", "pending", "fyi"]);
    expect(h.items[0]!.text).toMatch(/gas/);
  });

  it("asks for a check when a danger is reported as over, but not for a false alarm", () => {
    const over = one("Guest collapsed in the lobby, ambulance came, taxi paid.");
    expect(over.priority).toBe("pending");
    expect(over.flags.join()).toMatch(/Confirm it is safe/);
    expect(one("Smoke alarm in 504, just steam, all fine.").priority).toBe("fyi");
  });

  it("does not treat a mild illness or declined help as an emergency", () => {
    expect(one("Guest in 301 felt unwell, declined ambulance.").priority).toBe("pending");
  });

  it.each(["Minta API key wifi untuk kamar 305.", "Fire drill planned for Thursday.", "No fire or gas issues tonight.", "Guest asked for a non-smoking room."])(
    "does not raise %s to the first group", (note) => expect(one(note).priority).not.toBe("act"),
  );

  it("flags every unrecognised note, and leaves only plain greetings as FYI", () => {
    const unknown = one("Strange humming behind the boiler wall.");
    expect(unknown.priority).toBe("pending");
    expect(unknown.flags.join()).toMatch(/Not recognised/);
    for (const text of ["Good evening, all quiet.", "Hello morning team!"]) expect(one(text)).toMatchObject({ priority: "fyi", flags: [] });
    expect(one("Hello team, strange humming in the basement.").priority).toBe("pending");
  });
});

/** A different hotel night, written after the engine, to check it is not tuned to the supplied sample. */
it("handles an unseen feed", () => {
  const events=[
    {id:"a",timestamp:"2026-06-08T23:50:00+08:00",type:"maintenance",room:"501",guest:null,description:"Toilet blocked, guest unhappy.",status:"unresolved"},
    {id:"b",timestamp:"2026-06-09T01:00:00+08:00",type:"deposit_issue",room:"502",guest:"Ana Lee",description:"No deposit collected, card declined.",status:"unresolved"},
    {id:"c",timestamp:"2026-06-09T02:00:00+08:00",type:"facilities",room:null,guest:null,description:"Lift 2 stuck on level 3, technician called.",status:"unresolved"},
    {id:"d",timestamp:"2026-06-09T03:00:00+08:00",type:"complaint",room:"509",guest:null,description:"Fridge is warm.",status:"unresolved"}];
  const proseText=`## Night of Tue 9 June → morning Wed 10 June

- 501 toilet is sorted now, plumber came at 1am.
- Ms Lee in 502 paid her deposit in cash, SGD 100.
- Lift 2 is working again.
- 509 minibar thing all sorted.
- 503 guest locked out, let her back in after checking ID.
- 504 smoke alarm went off, it was just steam from the shower, all fine.
- 505 房客人说热水没有了，已经通知维修，还没来。
- Tamu 506 komplain kamar sebelah berisik, sudah ditegur dan sudah selesai.
- 507 wants a 6am taxi to the airport, not booked yet.
- 508 TV not working. Guest does not need it fixed until Thursday.
`;
  const h = build("2026-06-10", events, proseText);
  expect(find(h, "a").state).toBe("newly_resolved");
  expect(find(h, "b").state).toBe("newly_resolved");
  expect(find(h, "c").state).toBe("newly_resolved");
  expect(build("2026-06-09", events).items.find((i) => i.refs.includes("c"))!.priority).toBe("pending");
  // No rule links "minibar" to "fridge", so it stays open but points to the later note.
  expect(find(h, "d").state).toBe("still_open");
  expect(find(h, "d").flags.join()).toMatch(/later note for the same room/);
  const open = h.items.filter((i) => i.priority !== "fyi").map((i) => i.title).sort();
  expect(open).toEqual(["Room 503 · Note", "Room 505 · Plumbing", "Room 507 · Transport", "Room 508 · TV", "Room 509 · Note"]);
});
