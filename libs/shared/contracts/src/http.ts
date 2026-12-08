/** `GET /api/health`. */
export interface HealthResponse {
  status: 'ok';
  /** The release running (1.2.3), or `dev`. */
  version: string;
  uptimeSeconds: number;
  timestamp: string;
}

/** Every API error, as RFC 9457 Problem Details with a stable `code`. */
export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  code: string;
  detail?: string;
  /** Per-field problems of a request that failed validation. */
  errors?: { path: string; message: string }[];
}
