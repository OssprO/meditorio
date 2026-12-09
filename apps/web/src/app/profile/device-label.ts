/** `Chrome en Android` from a User-Agent: enough to tell one's devices apart. */
export function deviceLabel(userAgent: string | null): string {
  if (!userAgent) return 'Dispositivo desconocido';
  const system = [
    ['Android', /Android/],
    ['iPhone', /iPhone|iPad/],
    ['Windows', /Windows/],
    ['Mac', /Macintosh|Mac OS X/],
    ['Linux', /Linux/],
  ] as const satisfies readonly (readonly [string, RegExp])[];
  const browser = [
    ['Edge', /Edg\//],
    ['Samsung Internet', /SamsungBrowser/],
    ['Firefox', /Firefox\//],
    ['Chrome', /Chrome\//],
    ['Safari', /Safari\//],
  ] as const satisfies readonly (readonly [string, RegExp])[];
  const os = system.find(([, pattern]) => pattern.test(userAgent))?.[0];
  const app = browser.find(([, pattern]) => pattern.test(userAgent))?.[0];
  if (app && os) return `${app} en ${os}`;
  return app ?? os ?? 'Dispositivo desconocido';
}
