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
