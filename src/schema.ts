import { z } from "zod";

const nonEmpty = z.string().trim().min(1);

/** Fixed UTC offset such as "+08:00", the format the brief specifies. */
const utcOffset = z
  .string()
  .regex(/^[+-](0\d|1[0-4]):[0-5]\d$/, 'must be a UTC offset such as "+08:00"');

export const eventSchema = z.object({
  id: nonEmpty,
  // The offset is mandatory: without it the 07:00 cutoff would be a guess.
  timestamp: z.iso.datetime({ offset: true }),
  // Unknown types and statuses are accepted; they are hints, not an enum.
  type: z.string(),
  room: z.string().nullish(),
  guest: z.string().nullish(),
  description: z.string(),
  status: z.string(),
});

export const handoverRequestSchema = z
  .object({
    hotel: z.object({ id: nonEmpty, name: nonEmpty, timezone: utcOffset }),
    events: z.array(eventSchema),
    proseText: z.string(),
    morningDate: z.iso.date(),
  })
  .superRefine(({ events }, ctx) => {
    // An ID is how a statement is traced to its source, so it must be unambiguous.
    // An exact repeat (a feed retry) is harmless and is dropped by dedupeEvents.
    const seen = new Map<string, string>();
    events.forEach((event, index) => {
      const content = JSON.stringify(event);
      const previous = seen.get(event.id);
      if (previous !== undefined && previous !== content) {
        ctx.addIssue({
          code: "custom",
          path: ["events", index, "id"],
          message: "duplicate event id with different content",
        });
      }
      seen.set(event.id, content);
    });
  });

export type HotelEvent = z.infer<typeof eventSchema>;
export type HandoverRequest = z.infer<typeof handoverRequestSchema>;

export type Priority = "act" | "pending" | "fyi";
export type State = "still_open" | "newly_resolved" | "new_tonight" | "resolved_earlier";

export interface HandoverItem {
  title: string;
  /** Title plus the latest source text, quoted verbatim or as its labelled translation. */
  text: string;
  /** Suggested next step; a suggestion, not a logged fact. */
  action: string | null;
  /** Gaps, contradictions and ambiguities the manager should know about. */
  flags: string[];
  priority: Priority;
  state: State;
  refs: string[];
}

export interface HandoverResponse {
  requestId: string;
  morningDate: string;
  items: HandoverItem[];
  /** `text` is always the original; `translation` is added when a prepared one exists. */
  sources: Record<string, { text: string; translation?: string }>;
  warnings: string[];
}

export function dedupeEvents(events: HotelEvent[]): HotelEvent[] {
  return [...new Map(events.map((event) => [event.id, event])).values()];
}
