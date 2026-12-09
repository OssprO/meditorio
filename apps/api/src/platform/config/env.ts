import { z } from 'zod';

/** Unset and empty (`KEY=` in a compose file) are the same. */
const optionalText = z
  .string()
  .optional()
  .transform((value) => value?.trim() || undefined);

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    LOG_LEVEL: z
      .enum(['silent', 'fatal', 'error', 'warn', 'info', 'debug', 'trace'])
      .default('info'),
    /** The release running (1.2.3), set by the image build. */
    APP_VERSION: z.string().min(1).default('dev'),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    /** Signs access tokens. Generate one with `openssl rand -base64 48`. */
    JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
    /** Register and login attempts per minute, for each IP (and email, for login). */
    AUTH_ATTEMPTS_PER_MINUTE: z.coerce.number().int().min(1).default(10),
    /**
     * Signs the links of the notification buttons (Tomada, Posponer), which the service worker
     * opens without a session. A secret of its own, so those links and access tokens can never
     * stand in for each other.
     */
    ACTION_TOKEN_SECRET: z.string().min(32, 'ACTION_TOKEN_SECRET must be at least 32 characters'),
    /**
     * Web Push (`pnpm vapid:generate`). Without the pair the API still runs, but sends no
     * notifications: production's compose file requires them.
     */
    VAPID_PUBLIC_KEY: optionalText,
    VAPID_PRIVATE_KEY: optionalText,
    VAPID_SUBJECT: z
      .string()
      .regex(/^(mailto:|https:\/\/)/, 'VAPID_SUBJECT must be a mailto: or https:// URL')
      .default('mailto:admin@osspro.site'),
    /** Scheduled jobs (the dose notifications). Tests turn them off. */
    JOBS_ENABLED: z.stringbool().default(true),
    /**
     * The reverse proxies in front of the API, as Express' `trust proxy` list (addresses,
     * subnets or `loopback`, `linklocal`, `uniquelocal`), comma separated. The client's IP is
     * then the last address in X-Forwarded-For that none of them owns, which rate limits count.
     * Empty (the default) trusts nobody: the IP is the socket's.
     */
    TRUST_PROXY: z
      .string()
      .default('')
      .transform((value) =>
        value
          .split(',')
          .map((entry) => entry.trim())
          .filter(Boolean),
      ),
  })
  .refine((env) => !env.VAPID_PUBLIC_KEY === !env.VAPID_PRIVATE_KEY, {
    message: 'Set both VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY, or neither',
    path: ['VAPID_PRIVATE_KEY'],
  });

export type Env = z.infer<typeof envSchema>;

/**
 * Fails fast at boot with every invalid variable listed, instead of surfacing a
 * misconfiguration later as an obscure runtime error.
 */
export function validateEnv(raw: Record<string, unknown>): Env {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    throw new Error(`Invalid environment configuration:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
