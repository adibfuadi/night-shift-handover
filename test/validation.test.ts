import { readFileSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/build-app.ts";
import { dedupeEvents, handoverRequestSchema } from "../src/schema.ts";

const app = buildApp(false);
afterAll(() => app.close());

const sample = JSON.parse(readFileSync(new URL("../data/events.json", import.meta.url), "utf8"));
const proseText = readFileSync(new URL("../data/night-logs.md", import.meta.url), "utf8");

const hotel = { id: "lumen-sg", name: "Lumen Boutique Hotel", timezone: "+08:00" };
const event = {
  id: "e1",
  timestamp: "2026-05-30T01:00:00+08:00",
  type: "note",
  room: null,
  guest: null,
  description: "A note.",
  status: "pending",
};
const base = { hotel, events: [] as unknown[], proseText: "", morningDate: "2026-05-30" };
const post = (payload: object) => app.inject({ method: "POST", url: "/handover", payload });

describe("POST /handover validation", () => {
  it("warns on an empty feed instead of claiming all clear", async () => {
    const res = await post(base);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      morningDate: "2026-05-30",
      items: [],
      sources: {},
      warnings: ["No input received; verify the feed."],
    });
  });

  it("accepts the supplied data", () => {
    const result = handoverRequestSchema.safeParse({
      hotel: sample.hotel,
      events: sample.events,
      proseText,
      morningDate: "2026-05-29",
    });
    expect(result.error).toBeUndefined();
  });

  it("rejects malformed JSON", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/handover",
      headers: { "content-type": "application/json" },
      payload: '{"hotel":',
    });
    expect(res.statusCode).toBe(400);
  });

  it.each([
    ["impossible date", { morningDate: "2026-02-30" }, "morningDate"],
    ["wrong date format", { morningDate: "30/05/2026" }, "morningDate"],
    ["non-string prose", { proseText: 5 }, "proseText"],
    ["null events", { events: null }, "events"],
    ["bad timezone", { hotel: { ...hotel, timezone: "Singapore" } }, "hotel.timezone"],
    ["numeric room", { events: [{ ...event, room: 204 }] }, "events.0.room"],
    ["timestamp without offset", { events: [{ ...event, timestamp: "2026-05-30T01:00:00" }] }, "events.0.timestamp"],
    ["impossible timestamp", { events: [{ ...event, timestamp: "2026-02-30T01:00:00+08:00" }] }, "events.0.timestamp"],
    ["conflicting ids", { events: [event, { ...event, description: "Other." }] }, "events.1.id"],
  ])("rejects %s and names the field", async (_name, override, path) => {
    const res = await post({ ...base, ...override });
    expect(res.statusCode).toBe(400);
    expect(res.json().issues.map((i: { path: string }) => i.path)).toContain(path);
  });

  it("rejects an oversized body", async () => {
    const res = await post({ ...base, proseText: "x".repeat(1024 * 1024 + 1) });
    expect(res.statusCode).toBe(413);
  });

  it("drops an exact repeat of an event", () => {
    const parsed = handoverRequestSchema.parse({ ...base, events: [event, { ...event }] });
    expect(dedupeEvents(parsed.events)).toHaveLength(1);
  });
});
