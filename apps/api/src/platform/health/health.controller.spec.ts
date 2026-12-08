import { ServiceUnavailableException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../config/config.module.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { HealthController } from './health.controller.js';

const config = { get: () => '1.2.3' } as unknown as AppConfig;

describe('HealthController', () => {
  it('reports the running version', () => {
    const controller = new HealthController(config, {} as PrismaService);
    expect(controller.check()).toMatchObject({ status: 'ok', version: '1.2.3' });
  });

  it('is ready when the database answers', async () => {
    const prisma = { $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]) };
    const controller = new HealthController(config, prisma as unknown as PrismaService);
    await expect(controller.ready()).resolves.toMatchObject({ status: 'ok' });
  });

  it('answers 503 when the database does not', async () => {
    const prisma = { $queryRaw: vi.fn().mockRejectedValue(new Error('ECONNREFUSED')) };
    const controller = new HealthController(config, prisma as unknown as PrismaService);
    await expect(controller.ready()).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
