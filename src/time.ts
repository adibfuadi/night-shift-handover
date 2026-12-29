const DAY = 86_400_000;
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

export function formatDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** The requested morning ends at 07:00 in the hotel's timezone. */
export const cutoffMs = (morning: string, offset: string) => Date.parse(`${morning}T07:00:00${offset}`);

/** Wall-clock date and time at the hotel, whatever offset the timestamp used. */
export function hotelLocal(ms: number, offset: string): { date: string; time: string } {
  const sign = offset.startsWith("-") ? -1 : 1;
  const minutes = sign * (Number(offset.slice(1, 3)) * 60 + Number(offset.slice(4, 6)));
  const iso = new Date(ms + minutes * 60_000).toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
}

/** The morning whose handover first covers this moment: (previous 07:00, 07:00]. */
export function morningOf(ms: number, offset: string): string {
  const { date } = hotelLocal(ms, offset);
  return ms <= cutoffMs(date, offset) ? date : addDays(date, 1);
}
