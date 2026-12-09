import { HttpErrorResponse } from '@angular/common/http';
import type { ProblemDetails } from '@meditorio/contracts';

/** What the user reads for each `code` of the API's Problem Details. */
const MESSAGES: Record<string, string> = {
  INVALID_CREDENTIALS: 'El correo o la contraseña no coinciden.',
  WRONG_PASSWORD: 'La contraseña no es correcta.',
  EMAIL_TAKEN: 'Ya existe una cuenta con ese correo. Entra con ella.',
  SESSION_INVALID: 'Tu sesión terminó. Entra de nuevo.',
  UNAUTHENTICATED: 'Tu sesión terminó. Entra de nuevo.',
  REFRESH_TOKEN_NOT_ACTIVE: 'Tu sesión terminó. Entra de nuevo.',
  REFRESH_TOKEN_REUSED: 'Por seguridad cerramos tu sesión. Entra de nuevo.',
  TOO_MANY_REQUESTS: 'Demasiados intentos. Espera un minuto y vuelve a probar.',
  VALIDATION_FAILED: 'Revisa los datos: hay alguno que no es válido.',
  TREATMENT_NOT_FOUND: 'Ese tratamiento no existe o ya no está disponible.',
  TREATMENT_NOT_ACTIVE: 'Ese tratamiento ya terminó o fue cancelado; no se puede cambiar.',
  DOSE_NOT_FOUND: 'Esa toma ya no existe.',
  DOSE_ALREADY_RESOLVED: 'Esa toma ya estaba registrada.',
  DOSE_NOT_DUE: 'Esa toma todavía no toca; solo se puede posponer cuando ya es hora.',
  DOSE_BUSY: 'Otra acción sobre esa toma está en curso. Vuelve a intentarlo.',
  PUSH_NOT_CONFIGURED: 'El servidor todavía no tiene los avisos configurados.',
};

/** The API's error code, if the failure was an answer from it. */
export function problemCode(error: unknown): string | null {
  if (!(error instanceof HttpErrorResponse)) return null;
  const problem = error.error as Partial<ProblemDetails> | null;
  return typeof problem?.code === 'string' ? problem.code : null;
}

/** A sentence in Spanish for any failure: an API problem, no connection or a bug. */
export function errorMessage(error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    if (error.status === 0) return 'Sin conexión. Revisa tu internet y vuelve a intentarlo.';
    const code = problemCode(error);
    if (code && MESSAGES[code]) return MESSAGES[code];
    if (error.status >= 500) return 'El servidor tuvo un problema. Inténtalo en un momento.';
    return `No se pudo completar (error ${error.status}).`;
  }
  if (error instanceof DOMException && error.name === 'NotAllowedError') {
    return 'El navegador no dio permiso. Revisa los permisos de notificaciones del sitio.';
  }
  return error instanceof Error && error.message ? error.message : 'Algo salió mal.';
}
