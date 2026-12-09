/**
 * The canonical IANA name of a time zone (`america/mexico_city` → `America/Mexico_City`), or
 * null when the runtime does not know it. Uses `Intl`, which both the browser and Node have, so
 * the API and the PWA accept exactly the same zones.
 */
export function canonicalTimeZone(timeZone: string): string | null {
  if (!timeZone) return null;
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}
