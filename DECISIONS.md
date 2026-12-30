# Decisions

## What I built

One Node.js service (TypeScript, Fastify) that serves both `POST /handover` and a small React page. For a chosen morning it:

- merges structured events and free-text logs;
- groups records about the same issue across nights;
- sorts them into Act now, Pending and FYI;
- flags gaps and contradictions, and shows the original source of every item.

### No AI model at runtime

The brief allows a model but does not require one. I left it out because a public endpoint backed by a paid key can be abused, and because the strictest requirement is grounding. Quoting the source cannot invent a fact, and repeated requests give the same result.

The cost is real: the service understands only the vocabulary in `src/rules.ts`. See [Limits](#limits-on-unseen-input).

### What I skipped

| Skipped | Why |
|---|---|
| Database | Every request carries the full history |
| Automatic translation | Not possible without a model or an external service. Prepared translations are supported, see Limits |
| Login, marking items as done, nightly scheduling | Outside the two-hour scope |
| Upload in the browser | The page shows the supplied hotel; other data goes through the API |
| Rate limiting | Each request is cheap, but this is needed before real use |

## Reconciliation across nights

1. **Cut off first.** Anything after 07:00 hotel time on the requested morning is dropped before other code sees it. For example, the 48-hour passport rule was first logged on 30 May, so it does not appear in the 29 May handover.
2. **Group into threads.** Records join when they share a subject and a room. Two different named guests are never joined. Room 309 therefore has two threads: the booking name and the deposit.
3. **Work out the state.**

| State | Rule |
|---|---|
| `still_open` | Open, and opened before the latest shift |
| `newly_resolved` | Opened earlier, closed on the latest shift |
| `new_tonight` | First logged, or reopened, on the latest shift |
| `resolved_earlier` | A tracked issue closed before the latest shift |

- **Silence is not a resolution.** An item stays open until a record closes it, and shows when it was last updated.
- **Issues can reopen.** The room 312 no-show charge was settled on one night and disputed on the next, so it is new on 29 May and still open on 30 May.
- **Finished routine records** from earlier nights, such as a normal check-in, are left out.

**Priority** comes from fixed rules. An open item is Act now if it involves danger to people or the building (fire, gas, violence, a medical emergency), and those come first. It is also Act now for a leak, a locked safe, passport reporting, an occupancy mismatch, or a guest who is leaving. Other open items are Pending, except minor equipment and matters staff assumed were resolved, which are FYI. This split is my judgment and should be checked with real managers.

## Grounding

- **Item text is the latest source record, quoted,** or its labelled translation when a prepared one exists. The service adds only a title, a keyword prefix for non-English notes, templated suggestions and flags. Suggestions are labelled as such.
- **Nothing gets lost.** Before responding, the service checks that every record is either in an item or listed as omitted, and that every reference has a source. If not, the request fails with `500`.
- **Unknown notes are shown.** A note that no rule understands is never treated as harmless: it is flagged for review and is Pending while open. Only a plain greeting or "all quiet" is FYI without a flag.
- **Danger is checked in every note,** whatever its subject. A danger reported as over on the latest shift stays Pending until a person confirms it, unless the log calls it a false alarm.

| Problem in the data | What the handover does |
|---|---|
| Room 309 departure: "tomorrow morning", written at 00:45 on 30 May | Says it could mean 30 or 31 May, and that the 4-night stay gives 30 May |
| Room 205 is in-house in the system but looked empty | Shows both records; does not conclude that the guest left |
| Room 117 parcel is "resolved" but still being held | Keeps it open and flags the contradiction |
| Room 226 damage fee has no photos or approval | Says it is only proposed |
| Wi-Fi complaint that staff assumed was resolved | Marks it unverified, with no room recorded |
| Room 210 passport is missing, and another guest checked in later | Asks for the passport to be matched to the original guest |

**Instructions inside logs.** One guest note is addressed to the handover tool. No code path executes log text, so it cannot change other items. The service flags it, keeps its wording out of the summary and shows it only as a source.

## Limits on unseen input

- **Vocabulary:** common hotel terms in English, Chinese and Indonesian/Malay. Unusual wording may get the generic "Note" title, the wrong priority, or stay unlinked to its earlier record. A danger in unfamiliar words would be Pending with a "Not recognised" flag, not Act now. Danger words are matched broadly, so some harmless notes are raised too.
- **Negation and context:** status is read from key phrases, so complex sentences can be misread.
- **Language:** nothing is translated automatically. `data/translations.json` holds English text, prepared with AI, for the two Mandarin notes in the supplied log. It is matched on the exact note, labelled as translated, and shown with the original. Any other non-English note shows the original and recognised keywords.
- **Log format:** nights are found from headings with a date. Undated notes are shown and flagged.
- **Rooms:** 3 or 4 digit numbers only. Rooms such as "12A" are not recognised in free text.
- **Checks:** both the expected results and the unseen test feed were written by the same author as the rules, so they are not independent evidence.

## Where AI helped

I used Claude Code to read the data, plan, write the code and tests, and draft these documents. It helped most in finding the traps in the sample data before any code was written, such as the 309 departure date and the late 48-hour rule.

**One AI-produced change I verified.** After the first version passed all 33 tests, the rules looked complete.

- **Checked against:** a second hotel night that the rules had not been written for, with new rooms and problems.
- **Ran:** `buildHandover` on that feed and compared each item with the log by hand. It is now the test `handles an unseen feed`, run with `npm test`.
- **Result:** the claim was wrong. A repaired toilet and a paid deposit stayed open, a stuck lift was only FYI, and "509 minibar" was read as "509 minutes", which lost the room number.
- **Corrected in:** commit `5a93486`. All 35 tests passed after it.

## Correction after review

Vouch's reviewers sent short danger notes that my tests did not cover. A smell of gas was FYI without a flag, and a guest taken to hospital with chest pain was only Pending.

- **Cause:** a note with no room that matched no rule was treated as harmless information, which contradicted this document. The danger vocabulary was also too narrow, and medical emergencies were never urgent.
- **Fix:** the rules under Grounding above, with tests in the `danger` group of `test/handover.test.ts`.
- **Partly open:** the two Mandarin notes in the supplied log now appear in English. New notes in other languages are still not translated.

## Hours 3 to 6

1. Test with real, anonymised logs from several hotels, and have night staff label the expected results.
2. Add an optional model, behind login and a spending limit, only for notes the rules do not understand and for translation. Its output would have to quote the source and pass the same checks.
3. Review priorities with morning managers.
4. Let managers mark items as done, which needs storage and an audit trail.
5. Add rate limiting, and alerts for missing feeds and for hotels with many unrecognised notes.

## What surprised me

The `status` field is not reliable enough to use alone. The parcel for room 117 is "resolved" but still at the desk, and the room 230 record is "resolved" but contains a warning the manager needs. Building the list from open statuses only would have missed both.
