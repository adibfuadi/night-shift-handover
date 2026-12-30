import { readFileSync } from "node:fs";
import { z } from "zod";

/** English text by exact source text. A changed note no longer matches, so it never shows a stale translation. */
export type Translations = ReadonlyMap<string, string>;

const schema = z.array(z.object({ source: z.string().trim().min(1), en: z.string().trim().min(1) }));

/** Reads the prepared translations. Nothing is translated at runtime. */
export function readTranslations(): Translations {
  const file = readFileSync(new URL("../data/translations.json", import.meta.url), "utf8");
  return new Map(schema.parse(JSON.parse(file)).map(({ source, en }) => [source, en]));
}
