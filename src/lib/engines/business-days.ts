const DAY_MS = 86_400_000;

export type HolidaySet = ReadonlySet<string>;

export function parseISODate(iso: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) {
    throw new Error(`Invalid ISO date: ${iso}`);
  }
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
}

export function formatISODate(date: Date): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function calendarDate(date: Date, timeZone = "Africa/Johannesburg"): string {
  return todayISO(date, timeZone);
}

export function todayISO(now = new Date(), timeZone = "Africa/Johannesburg"): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;
  if (!year || !month || !day) {
    throw new Error("Could not resolve today's date");
  }
  return `${year}-${month}-${day}`;
}

export function addCalendarDays(iso: string, days: number): string {
  const date = parseISODate(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return formatISODate(date);
}

export function addCalendarMonths(iso: string, months: number): string {
  const date = parseISODate(iso);
  date.setUTCMonth(date.getUTCMonth() + months);
  return formatISODate(date);
}

export function diffCalendarDays(later: string, earlier: string): number {
  const ms = parseISODate(later).getTime() - parseISODate(earlier).getTime();
  return Math.round(ms / DAY_MS);
}

export function dayOfMonth(iso: string): number {
  return parseISODate(iso).getUTCDate();
}

export function isWeekend(iso: string): boolean {
  const day = parseISODate(iso).getUTCDay();
  return day === 0 || day === 6;
}

export function isBusinessDay(iso: string, holidays: HolidaySet = new Set()): boolean {
  return !isWeekend(iso) && !holidays.has(iso);
}

/** Move forward `days` business days. The start date itself is not counted. */
export function addBusinessDays(iso: string, days: number, holidays: HolidaySet = new Set()): string {
  if (!Number.isInteger(days) || days < 0) {
    throw new Error("addBusinessDays expects a non-negative integer");
  }
  if (days === 0) return iso;
  let cursor = iso;
  let remaining = days;
  while (remaining > 0) {
    cursor = addCalendarDays(cursor, 1);
    if (isBusinessDay(cursor, holidays)) remaining -= 1;
  }
  return cursor;
}

export function maxDate(a: string, b: string): string {
  return a >= b ? a : b;
}

export function toDate(iso: string): Date {
  return parseISODate(iso);
}

export function fromDate(value: Date): string {
  return formatISODate(value);
}
