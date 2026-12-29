import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { HandoverResponse } from "../src/schema.ts";
import { HandoverView } from "./HandoverView.tsx";
import "./style.css";

type Status = { kind: "loading" } | { kind: "error"; message: string } | { kind: "ready"; data: HandoverResponse };

async function readJson(response: Response) {
  const body = await response.json().catch(() => null);
  if (!response.ok || !body) throw new Error(body?.message ?? `The server responded with ${response.status}.`);
  return body;
}

async function load(morningDate: string, signal: AbortSignal): Promise<HandoverResponse> {
  const feed = await readJson(await fetch("/sample", { signal }));
  return readJson(await fetch("/handover", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...feed, morningDate }),
    signal,
  }));
}

function App() {
  const [date, setDate] = useState("2026-05-30");
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<Status>({ kind: "loading" });

  useEffect(() => {
    if (!date) return;
    // Aborting on date change stops a slow earlier response from replacing a newer one.
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(new Error("The request timed out.")), 30_000);
    let stale = false;
    setStatus({ kind: "loading" });
    load(date, controller.signal)
      .then((data) => !stale && setStatus({ kind: "ready", data }))
      .catch((error: Error) => !stale && setStatus({ kind: "error", message: error.message }))
      .finally(() => clearTimeout(timeout));
    return () => { stale = true; clearTimeout(timeout); controller.abort(); };
  }, [date, attempt]);

  return (
    <main>
      <header>
        <h1>Night-shift handover</h1>
        <label>Morning <input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
      </header>
      {!date ? <p>Choose a morning.</p>
        : status.kind === "loading" ? <p role="status">Loading handover…</p>
        : status.kind === "error" ? (
          <div className="error" role="alert">
            <p>Could not load the handover. {status.message}</p>
            <button onClick={() => setAttempt(attempt + 1)}>Try again</button>
          </div>
        ) : <HandoverView data={status.data} />}
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
