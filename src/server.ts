// Vercel only accepts an entry file that imports "fastify" itself, so keep this import.
import type { FastifyInstance } from "fastify";
import { buildApp } from "./build-app.ts";

const app: FastifyInstance = buildApp();
await app.listen({ host: "0.0.0.0", port: Number(process.env.PORT ?? 3000) });
