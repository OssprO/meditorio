import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LoggerModule as PinoLoggerModule } from 'nestjs-pino';
import type { AppConfig } from '../config/config.module.js';

/**
 * What a request log line says about the request. Never the query string: the notification
 * buttons carry a signed token in `?t=`.
 */
export function requestLogFields(req: { method: string; url: string; id: unknown }) {
  return { id: req.id, method: req.method, url: req.url.split('?')[0] };
}

@Module({
  imports: [
    PinoLoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: AppConfig) => {
        const isDev = config.get('NODE_ENV', { infer: true }) === 'development';
        return {
          pinoHttp: {
            level: config.get('LOG_LEVEL', { infer: true }),
            // Health data and credentials stay out of the logs: no bodies, no tokens, and no
            // query strings (the notification actions carry a signed token in `?t=`).
            serializers: { req: requestLogFields },
            redact: [
              'req.headers.authorization',
              'req.headers.cookie',
              'res.headers["set-cookie"]',
            ],
            ...(isDev && { transport: { target: 'pino-pretty', options: { singleLine: true } } }),
          },
        };
      },
    }),
  ],
})
export class LoggerModule {}
