// Vercel only accepts an entry file that imports "fastify" itself, so keep this import.
import type { FastifyInstance } from "fastify";
import { buildApp } from "./build-app.ts";

const app: FastifyInstance = buildApp();
// Same form as Vercel's Fastify guide: no top-level await and no host.
app.listen({ port: Number(process.env.PORT ?? 3000) });
