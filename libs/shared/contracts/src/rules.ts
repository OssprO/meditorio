// Product rules both sides must agree on (PLAN.md §0 and §2).

/** «Posponer 10 min». */
export const SNOOZE_MINUTES = 10;
/** Reminders after the first notification of an ignored dose. */
export const MAX_REMINDERS = 3;
/** Minutes between those reminders. */
export const REMINDER_INTERVAL_MINUTES = 10;
/** A dose nobody resolved becomes MISSED this long after it was due, at the latest. */
export const MISSED_AFTER_HOURS = 12;
/** After an outage, a notification this late is sent once as «atrasada» instead of a burst. */
export const LATE_NOTIFICATION_MINUTES = 15;
/** The time zone a new user gets when the browser does not report one. */
export const DEFAULT_TIME_ZONE = 'America/Mexico_City';

/** Lifetime of an access token. The PWA refreshes it with the refresh cookie. */
export const ACCESS_TOKEN_MINUTES = 15;
/** A refresh token unused this long expires; each refresh starts the count again. */
export const REFRESH_TOKEN_DAYS = 30;
/** NIST SP 800-63B: a minimum length and no composition rules. */
export const PASSWORD_MIN_LENGTH = 8;
/** Caps the work one request can make argon2 do. */
export const PASSWORD_MAX_LENGTH = 128;

/** Medications in one treatment. */
export const MAX_MEDICATIONS_PER_TREATMENT = 20;

/** Limits of one medication's schedule. */
export const MAX_DURATION_DAYS = 365;
export const MAX_INTERVAL_HOURS = 168;
export const MAX_FIXED_TIMES = 12;
/** The most doses one medication may generate (every 3 h for a year is 2920). */
export const MAX_DOSES_PER_MEDICATION = 3000;
