import { DateTime } from 'luxon';

// Dates as the user reads and types them: always in their profile's zone, which may differ
// from the phone's (PLAN.md §2.7). The API speaks ISO instants with an offset.

const LOCALE = 'es-MX';
const LOCAL_INPUT = "yyyy-LL-dd'T'HH:mm";

/** A `datetime-local` value (`2026-12-08T08:00`) in `zone`, as an ISO instant with offset. */
export function toInstant(local: string, zone: string): string | null {
  const at = DateTime.fromISO(local, { zone });
  return at.isValid ? at.toISO({ suppressMilliseconds: true }) : null;
}

/** An instant as a `datetime-local` value in `zone`. */
export function toLocalInput(instant: string | Date, zone: string): string {
  return at(instant, zone).toFormat(LOCAL_INPUT);
}

/** Now, to the minute, as a `datetime-local` value in `zone`. */
export function nowLocalInput(zone: string, now: Date = new Date()): string {
  return toLocalInput(now, zone);
}

/** `14:30`. */
export function formatTime(instant: string | Date, zone: string): string {
  return at(instant, zone).toFormat('HH:mm');
}

/** `martes 8 de diciembre`. */
export function formatDay(instant: string | Date, zone: string): string {
  return at(instant, zone).toFormat("cccc d 'de' LLLL");
}

/** `8 dic 2026`. */
export function formatDate(instant: string | Date, zone: string): string {
  return at(instant, zone).toFormat('d LLL yyyy');
}

/** `mar 8 dic, 14:30`. */
export function formatDateTime(instant: string | Date, zone: string): string {
  return at(instant, zone).toFormat('ccc d LLL, HH:mm');
}

/** The local date (`2026-12-08`) of an instant, to group by day. */
export function localDate(instant: string | Date, zone: string): string {
  return at(instant, zone).toISODate() ?? '';
}

/** Whole minute, like the API's scheduler: a snooze at 14:03:25 is due at 14:13:00. */
export function startOfMinute(at: Date): Date {
  return new Date(Math.floor(at.getTime() / 60_000) * 60_000);
}

function at(instant: string | Date, zone: string): DateTime {
  const value =
    typeof instant === 'string' ? DateTime.fromISO(instant) : DateTime.fromJSDate(instant);
  return value.setZone(zone).setLocale(LOCALE);
}
