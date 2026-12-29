import { roomsIn, topicOf } from "./rules.ts";
import { addDays } from "./time.ts";

export interface ProseBlock {
  id: string;
  /** Morning that ends the shift; null when the log gives no readable date. */
  morning: string | null;
  /** Verbatim excerpt of the log. */
  text: string;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const MONTH = "(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*";
const DATE = new RegExp(
  `(?:\\b(sun|mon|tue|wed|thu|fri|sat)[a-z]*\\.?,?\\s+)?(?:(\\d{4})-(\\d{2})-(\\d{2})|(\\d{1,2})(?:st|nd|rd|th)?\\s+${MONTH}|${MONTH}\\s+(\\d{1,2})(?!\\d))(?:,?\\s+(\\d{4}))?`,
  "gi",
);

function headingMorning(line: string, near: string, warnings: string[]): string | null {
  const match = [...line.matchAll(DATE)].at(-1);
  if (!match) return null;
  const [, weekday, isoY, isoM, isoD, dayA, monthA, monthB, dayB, yearText] = match;
  const pad = (n: number | string) => String(n).padStart(2, "0");
  const month = isoM ?? pad(MONTHS.indexOf((monthA ?? monthB ?? "").slice(0, 3).toLowerCase()) + 1);
  const day = isoD ?? pad(dayA ?? dayB ?? "");
  const valid = (date: string) => {
    const ms = Date.parse(`${date}T00:00:00Z`);
    return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === date;
  };
  const distance = (date: string) => Math.abs(Date.parse(date) - Date.parse(near));
  const nearYear = Number(near.slice(0, 4));
  const statedYear = isoY ?? yearText;
  const candidates = (statedYear ? [Number(statedYear)] : [nearYear - 1, nearYear, nearYear + 1])
    .map((year) => `${year}-${month}-${day}`)
    .filter(valid)
    .sort((a, b) => distance(a) - distance(b));
  const date = candidates[0];
  if (!date) return null;
  if (weekday && new Date(`${date}T00:00:00Z`).getUTCDay() !== WEEKDAYS.indexOf(weekday.slice(0, 3).toLowerCase())) {
    warnings.push(`Night log heading "${line.trim()}": the weekday does not match ${date}. Verify the date.`);
  }
  const before = line.slice(0, match.index).toLowerCase();
  return /morning|→|->|\bto\b/.test(before) ? date : addDays(date, 1);
}

/**
 * Staff often report several rooms in one paragraph. Start a new block at a sentence that
 * raises a recognised subject for a room not mentioned so far; other sentences stay as context.
 */
function splitByRoom(text: string): string[] {
  const parts: string[] = [];
  let part = "";
  for (const sentence of text.split(/(?<=[.!?]\s)|(?<=[。！？])/)) {
    const rooms = roomsIn(sentence);
    const seen = roomsIn(part);
    const topic = topicOf("", sentence);
    if (seen.length && rooms.length && !rooms.some((r) => seen.includes(r)) && topic !== "other" && topic !== "noise") {
      parts.push(part.trim());
      part = "";
    }
    part += sentence;
  }
  return [...parts, part.trim()];
}

/** Splits a free-text log into verbatim blocks, each tied to the night its heading names. */
export function parseProse(prose: string, near: string): { blocks: ProseBlock[]; warnings: string[] } {
  const warnings: string[] = [];
  const blocks: ProseBlock[] = [];
  let morning: string | null = null;
  let current: string[] = [];

  const flush = () => {
    const text = current.join("\n").trim();
    current = [];
    // Skip lead-ins such as "Few things to pass on:", which carry no fact.
    if (!text || /[:：]$/.test(text)) return;
    for (const part of splitByRoom(text)) {
      blocks.push({ id: `prose-${morning ?? "undated"}-${blocks.length + 1}`, morning, text: part });
    }
  };

  for (const line of prose.split(/\r?\n/)) {
    const isHeading = /^\s*#{1,6}\s/.test(line) || /^\s*\**night of\b/i.test(line);
    if (isHeading) {
      flush();
      const date = headingMorning(line, near, warnings);
      if (date) morning = date;
      else if (/night|shift/i.test(line) && blocks.length + warnings.length > 0) {
        morning = null;
        warnings.push(`Night log heading "${line.trim()}" has no readable date.`);
      }
    } else if (/^\s*$/.test(line) || /^\s*([-*_])\1{2,}\s*$/.test(line)) {
      flush();
    } else if (morning === null && /^\s*>/.test(line)) {
      continue; // file-level description
    } else {
      const bullet = /^\s*(?:[-*•]|\d{1,2}[.)])\s+(.*)$/.exec(line);
      if (bullet) flush();
      current.push(bullet ? (bullet[1] ?? "") : line);
    }
  }
  flush();
  return { blocks, warnings };
}
