import { expect, it, vi } from "vitest";
import { buildApp } from "../src/build-app.ts";

vi.mock("../src/handover.ts", () => ({
  buildHandover: () => {
    throw new Error("handover incomplete: lost=[evt_1]");
  },
}));

it("reports a generation failure as an error, not an empty handover", async () => {
  const res = await buildApp(false).inject({
    method: "POST",
    url: "/handover",
    payload: { hotel: { id: "h", name: "H", timezone: "+08:00" }, events: [], proseText: "x", morningDate: "2026-05-30" },
  });
  expect(res.statusCode).toBe(500);
  expect(res.json()).toMatchObject({ error: "internal_error" });
  expect(res.json()).not.toHaveProperty("items");
});
