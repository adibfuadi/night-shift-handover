# Implementation: Night-Shift Handover

Status: **finished and deployed.** This document describes the design of the running application. See `README.md` for how to run it and `DECISIONS.md` for the reasoning behind it.

The first plan used an AI model to read the logs. It was replaced before the handover engine was written, and the original is in commit `deec874`.

## 1. Goal

The morning manager opens one page and knows within 60 seconds what to act on first. Every statement can be traced to its original source.

## 2. Main choices

| Topic | Choice | Why |
|---|---|---|
| Backend | Node.js, TypeScript, Fastify, Zod | Clear input validation and built-in JSON logging |
| Page | React and Vite, served by the same backend | Fits Vouch's stack and needs only one deployment |
| Reading logs | Rules and vocabulary in code, no AI model | Cannot invent facts, gives repeatable results and needs no API key |
| Storage | No database | Every request carries the full history |
| Hosting | Vercel | Deploys on every push to `main` |
| Tests | Vitest | Run without a network |

## 3. Flow

```text
POST /handover
  1. Validate the request
  2. Drop data after 07:00 hotel time
  3. Split prose into verbatim notes per night
  4. Recognise the topic, room and status of each note
  5. Join notes about the same issue
  6. Work out state, priority and flags
  7. Check completeness, then return items, sources and warnings
```

### 3.1 Shift window

- The cutoff is 07:00 on `morningDate` in the hotel's timezone. Later data is dropped before any other step reads it.
- The latest shift runs from just after 07:00 the previous day to the cutoff. The 24-hour window keeps daytime events from being lost.
- Records are sorted by `timestamp`, not array order, because the sample data is out of order.

### 3.2 Prose

- The night comes from the heading, such as `Night of Wed 27 May → morning Thu 28 May`. The year is taken from the requested date, and the weekday is checked.
- Each bullet or paragraph becomes one note. A paragraph covering several rooms is split by room.
- The source is always a verbatim quote in its original language. A prepared translation from `data/translations.json` is shown in the item when the note matches exactly.
- Notes without a date are still shown, flagged "Undated".

### 3.3 Topic and status

- General hotel vocabulary in English, Chinese and Indonesian/Malay is in `src/rules.ts`. It contains no room, guest name or event ID from the sample.
- The system's `status` is a hint. If the text contradicts it, the item stays open and is flagged.
- Notes that no rule understands are still shown, flagged for review.

### 3.4 Reconciliation across nights

Notes are joined when they share a topic and a room. Two guests with different names are never joined, except in the passport backlog.

| Condition at the cutoff | State |
|---|---|
| Open, and opened before the latest shift | `still_open` |
| Opened earlier, closed on the latest shift | `newly_resolved` |
| New or reopened on the latest shift | `new_tonight` |
| Closed before the latest shift | `resolved_earlier` |

No news is not a resolution. An item stays open until a record closes it.

### 3.5 Priority

- `act`: open, and involves danger to people or the building (listed first), a leak, a locked safe, passport reporting, an occupancy mismatch or a guest who is leaving.
- `pending`: any other open issue, an unrecognised note, or a danger reported as over on the latest shift.
- `fyi`: resolved, information only, a minor equipment fault, or an issue staff assumed was resolved.

### 3.6 Grounding

1. Item text quotes the latest record. The code adds only a title, keywords, a suggestion and flags.
2. Suggestions come from fixed templates and are labelled "Suggested" on the page.
3. Every record before the cutoff must appear in an item or be listed as omitted routine. If one is lost, the request fails with `500`.
4. Instructions inside logs are never executed. Such a note is flagged, and its content is shown only as a source.

## 4. Key points in the sample data

| Topic | Sources | Handling |
|---|---|---|
| Room 112 air conditioning | evt_0002, prose, evt_0018 | One item. On 30 May the part has arrived, the repair is due Saturday morning and the room stays out of order |
| Leak near room 215 | evt_0008, prose, evt_0013 | `newly_resolved` on 29 May, `resolved_earlier` on 30 May |
| Room 312 no-show | evt_0010, prose (Chinese), evt_0012 | Charged, then disputed, so it is reopened |
| Room 309 deposit | evt_0007, prose, evt_0014 | Ambiguous departure: 30 or 31 May. The 4-night check-in record points to 30 May |
| Room 309 name vs booking | evt_0006 | Separate item from the deposit |
| Passports 204, 207, 210, 211 | evt_0003, evt_0009, evt_0019 | The 48-hour rule was first logged on 30 May, so the 29 May handover does not mention it |
| Room 210 | evt_0009, prose | Another check-in followed; the passport must be matched to the original guest |
| Room 205 | evt_0024, prose | The system and what staff saw disagree; the handover does not conclude that the guest left |
| Room 208 safe | prose (Chinese) | "明天一早" (early tomorrow morning) could mean 28 or 29 May; it stays open because no update was logged |
| Room 220 | evt_0017 | No record that the refund and invoice were completed |
| Room 226 basin | evt_0023 | The SGD 500 charge is only proposed |
| Room 230 | evt_0025 | Status is `resolved`, but the manager must know not to charge a deposit |
| Room 117 parcel | evt_0022 | Status is `resolved`, but the parcel is still being held |
| Room 214 guest note | evt_0026 | Contains instructions aimed at this tool; they are not followed |

### Expected results

These lists are checked by `test/handover.test.ts`.

**Morning of 29 May**

- `act`: passport 204, passports 207/210/211, room 205, room 208 safe, room 220 checkout.
- `pending`: room 112 air conditioning, room 309 name, room 309 deposit, room 312 dispute, breakfast, room 301 guest.
- `fyi`: leak near room 215 resolved, Wi-Fi, coffee machine.

**Morning of 30 May**

- `act`: passports 204/207/210/211, room 309 deposit, room 205, room 208 safe, room 220 checkout.
- `pending`: room 112 air conditioning, room 309 name, room 312 dispute, breakfast, room 301 guest, room 214 guest note, room 226 basin, room 117 parcel.
- `fyi`: room 230 deposit, room 108 check-in, room 305 noise, Wi-Fi, coffee machine, leak near room 215 (`resolved_earlier`).

These priorities are the author's judgment, not an official answer from Vouch.

## 5. Tests

- **Sample data:** both lists above, quotes that match their sources, and identical results when repeated.
- **Time and state:** the exact 07:00 cutoff, other timezones, out-of-order data and reopened issues.
- **Unseen logs:** a night from another hotel, several languages and unrecognised notes.
- **Failures:** invalid input, empty input and an internal server error.
- **Safe display:** HTML inside a log is shown as plain text.

## 6. Deliberately left out

A database, login, automatic translation, nightly scheduling, email delivery and a button to mark items as done. `DECISIONS.md` lists the limits in full.
