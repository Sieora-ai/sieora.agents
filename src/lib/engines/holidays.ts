import type { HolidaySet } from "@/lib/engines/business-days";

/**
 * South African public holidays used by the collections engines.
 * Sundays roll to Monday under the Public Holidays Act. The set is explicit
 * so tests stay deterministic. Pass a different set to the engines to override.
 */
const SOUTH_AFRICA_HOLIDAYS = [
  "2026-01-01",
  "2026-03-21",
  "2026-04-03",
  "2026-04-06",
  "2026-04-27",
  "2026-05-01",
  "2026-06-16",
  "2026-08-09",
  "2026-08-10",
  "2026-09-24",
  "2026-12-16",
  "2026-12-25",
  "2026-12-26",
  "2027-01-01",
  "2027-03-21",
  "2027-03-22",
  "2027-03-26",
  "2027-03-29",
  "2027-04-27",
  "2027-05-01",
  "2027-06-16",
  "2027-08-09",
  "2027-09-24",
  "2027-12-16",
  "2027-12-25",
  "2027-12-26",
  "2027-12-27",
] as const;

export const southAfricanHolidays: HolidaySet = new Set(SOUTH_AFRICA_HOLIDAYS);
