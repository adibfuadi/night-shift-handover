# Night-shift handover

Turns a hotel's night-shift records into an action-first handover for the morning manager. It reads structured events and free-text logs, follows each issue across nights, and links every item to its original source.

It is rule-based: there is no AI model and no API key at runtime. The assignment is in [BRIEF.md](BRIEF.md), and the reasoning and limits are in [DECISIONS.md](DECISIONS.md).

## Run it

Requires Node.js 26.

```bash
npm ci
npm run build
npm start
```

Open <http://localhost:3000>. Set `PORT` to use another port.

For development, run `npm run dev` (API) and `npm run dev:web` (page with reload) in two terminals.

```bash
npm test
npm run typecheck
```

## Deployed version

- **Browser:** <https://night-shift-handover-seven.vercel.app>
- **API:** `POST https://night-shift-handover-seven.vercel.app/handover`

Vercel deploys every push to `main`, using `vercel.json`. No environment variables are needed. Five details keep that build working:

- `src/server.ts` must import `fastify` directly, or Vercel does not recognise it as the entry point.
- `src/server.ts` calls `listen({ port })` without `await` or `host`. With both, the deployed server never answered.
- TypeScript stays on version 6. Vercel's build failed with version 7.1.2.
- `rewriteRelativeImportExtensions` must stay on, or the deployed server cannot load its own files.
- Vercel rejects CommonJS packages that `require()` an ES module. Before adding a server package, test with `node --no-experimental-require-module src/server.ts`.

## Generate a handover

Copy and run this as is:

```bash
curl -s https://night-shift-handover-seven.vercel.app/handover \
  -H 'content-type: application/json' \
  -d '{
    "hotel": { "id": "demo", "name": "Demo Hotel", "timezone": "+08:00" },
    "events": [],
    "proseText": "## Night of Tue 9 June → morning Wed 10 June\n\n- Room 402 aircon stopped working.",
    "morningDate": "2026-06-10"
  }'
```

For the supplied data, `GET /sample` returns the feed. This adds the date and requests the 30 May handover:

```bash
URL=https://night-shift-handover-seven.vercel.app   # or http://localhost:3000
curl -s $URL/sample > feed.json
node -e 'const f = require("./feed.json"); f.morningDate = "2026-05-30"; console.log(JSON.stringify(f))' > request.json
curl -s $URL/handover -H 'content-type: application/json' -d @request.json
```

## API

| Endpoint | Purpose |
|---|---|
| `POST /handover` | Generate a handover |
| `GET /sample` | The supplied feed, used by the browser view |
| `GET /health` | Liveness check |
| `GET /` | Browser view |

Each item has `text`, `priority`, `state` and `refs` as the brief specifies, plus:

- `title`: room and subject.
- `action`: a suggested next step from a fixed template, or `null`. It is a suggestion, not a logged fact.
- `flags`: gaps, contradictions and ambiguities.

| Status | Meaning |
|---|---|
| `200` | Handover generated. Check `warnings`; an empty feed is reported there |
| `400` | Malformed JSON or invalid fields, listed in `issues` |
| `413` | Body over 1 MB |
| `500` | Generation failed. No `items` are returned |

## Debug a bad handover

Logs are JSON lines. Every response has a `requestId`, which is `reqId` in the logs. Find the line with `"stage":"handover"`:

- `hotelId`, `morningDate`: which hotel and night.
- `decisions`: for each item, its sources, topic, state, priority and the reason for the priority.
- `excludedAfterCutoff`: records later than 07:00 on the requested morning.
- `omittedRoutine`: finished matters from earlier nights that were left out.

Guest names and log text are not logged. Use the source IDs to look them up in the feed.

## Code map

| File | Role |
|---|---|
| `src/schema.ts` | Request validation and response types |
| `src/time.ts` | 07:00 cutoff and shift dates in hotel time |
| `src/prose.ts` | Splits free text into nights and verbatim notes |
| `src/rules.ts` | Vocabulary for topics, status and rooms |
| `src/translations.ts` | Reads prepared translations from `data/translations.json` |
| `src/handover.ts` | Threads, state, priority and flags |
| `src/build-app.ts` | HTTP routes, errors and logging |
| `web/` | React page |
