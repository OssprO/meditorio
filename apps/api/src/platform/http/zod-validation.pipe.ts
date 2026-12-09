import type { PipeTransform } from '@nestjs/common';
import type { z } from 'zod';
import { RequestValidationError } from '../../shared/errors.js';

/**
 * Validates and parses a request part (`@Body`, `@Param`, `@Query`) with a shared zod schema
 * from `@meditorio/contracts`, so the API and the PWA's forms apply the very same rules.
 * Usage: `@Body(new ZodValidationPipe(loginRequestSchema)) body: z.output<…>`.
 */
export class ZodValidationPipe<Schema extends z.ZodType> implements PipeTransform {
  constructor(private readonly schema: Schema) {}

  transform(value: unknown): z.output<Schema> {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      throw new RequestValidationError(
        result.error.issues.map((issue) => ({
          path: issue.path.map(String).join('.'),
          message: issue.message,
        })),
      );
    }
    return result.data;
  }
}
