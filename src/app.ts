import { randomUUID } from "node:crypto";
import Fastify, { type FastifyError, type FastifyServerOptions } from "fastify";
import { handoverRequestSchema, type HandoverResponse } from "./schema.ts";

const BODY_LIMIT_BYTES = 1024 * 1024;

export function buildApp(logger: FastifyServerOptions["logger"] = true) {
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

    if (events.length === 0 && proseText.trim() === "") {
      const empty: HandoverResponse = {
        requestId: request.id,
        morningDate,
        items: [],
        sources: {},
        warnings: ["No input received; verify the feed."],
      };
      return empty;
    }

    // Until the pipeline exists, fail loudly instead of returning an empty handover.
    return reply.code(501).send({
      requestId: request.id,
      error: "not_implemented",
      message: "Handover generation is not implemented yet.",
    });
  });

  return app;
}
