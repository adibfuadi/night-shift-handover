import { randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { extname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import Fastify, { type FastifyInstance, type FastifyError, type FastifyServerOptions } from "fastify";
import { buildHandover } from "./handover.ts";
import { handoverRequestSchema, type HandoverResponse } from "./schema.ts";
import { readTranslations } from "./translations.ts";

const BODY_LIMIT_BYTES = 1024 * 1024;
const WEB_DIR = fileURLToPath(new URL("../public", import.meta.url));
// Literal paths, so a serverless bundler can see that these files are needed.
const readEvents = () => readFileSync(new URL("../data/events.json", import.meta.url), "utf8");
const readProse = () => readFileSync(new URL("../data/night-logs.md", import.meta.url), "utf8");

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
};

/**
 * Serves the built page from a fixed list of files, so no request path ever reaches the disk.
 * @fastify/static 11 is not used because it crashes on Vercel, and older versions have advisories.
 */
function serveWeb(app: FastifyInstance) {
  if (!existsSync(WEB_DIR)) return;
  for (const name of readdirSync(WEB_DIR, { recursive: true, encoding: "utf8" })) {
    const type = CONTENT_TYPES[extname(name)];
    if (!type) continue;
    const content = readFileSync(join(WEB_DIR, name));
    const url = name === "index.html" ? "/" : `/${name.split(sep).join("/")}`;
    app.get(url, (_request, reply) => reply.type(type).send(content));
  }
}

export function buildApp(logger: FastifyServerOptions["logger"] = true) {
  const translations = readTranslations();
  const app = Fastify({ logger, bodyLimit: BODY_LIMIT_BYTES, genReqId: () => randomUUID() });

  app.setErrorHandler((error: FastifyError, request, reply) => {
    const status = error.statusCode ?? 500;
    if (status >= 500) request.log.error({ err: error, stage: "request" }, "request failed");
    else request.log.warn({ stage: "request", code: error.code }, "request rejected");
    return reply.code(status).send({
      requestId: request.id,
      error: status >= 500 ? "internal_error" : (error.code ?? "bad_request"),
      message: status >= 500 ? "The handover could not be generated." : error.message,
    });
  });

  app.get("/health", async () => ({ status: "ok" }));

  // The supplied feed, so the browser view works without a hotel system behind it.
  app.get("/sample", async () => {
    const { hotel, events } = JSON.parse(readEvents());
    return { hotel, events, proseText: readProse() };
  });

  serveWeb(app);

  app.post("/handover", async (request, reply) => {
    const parsed = handoverRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      const issues = parsed.error.issues.map(({ path, message }) => ({
        path: path.join("."),
        message,
      }));
      // Paths only: messages and values could carry guest data.
      request.log.warn({ stage: "validate", paths: issues.map((i) => i.path) }, "invalid input");
      return reply
        .code(400)
        .send({ requestId: request.id, error: "invalid_request", message: "Invalid request body.", issues });
    }

    const { hotel, events, proseText, morningDate } = parsed.data;
    request.log.info(
      {
        stage: "validate",
        hotelId: hotel.id,
        morningDate,
        eventCount: events.length,
        proseLength: proseText.length,
      },
      "input accepted",
    );

    const { debug, ...handover } = buildHandover(parsed.data, translations);
    request.log.info(
      { stage: "handover", hotelId: hotel.id, morningDate, itemCount: handover.items.length, warnings: handover.warnings.length, ...debug },
      "handover generated",
    );
    const response: HandoverResponse = { requestId: request.id, morningDate, ...handover };
    return response;
  });

  return app;
}
