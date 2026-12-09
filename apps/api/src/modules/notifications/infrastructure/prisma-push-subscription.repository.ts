import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import type {
  NewSubscription,
  PushDevice,
  PushSubscriptionRepository,
  StoredSubscription,
} from '../domain/push.js';

@Injectable()
export class PrismaPushSubscriptionRepository implements PushSubscriptionRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async save(userId: string, subscription: NewSubscription): Promise<string> {
    const { id } = await this.prisma.pushSubscription.upsert({
      where: { endpoint: subscription.endpoint },
      create: { userId, ...subscription },
      update: { userId, ...subscription },
      select: { id: true },
    });
    return id;
  }

  async remove(userId: string, endpoint: string): Promise<void> {
    await this.prisma.pushSubscription.deleteMany({ where: { userId, endpoint } });
  }

  async removeById(userId: string, id: string): Promise<void> {
    await this.prisma.pushSubscription.deleteMany({ where: { userId, id } });
  }

  listDevices(userId: string): Promise<PushDevice[]> {
    return this.prisma.pushSubscription.findMany({
      where: { userId },
      select: { id: true, userAgent: true, createdAt: true, updatedAt: true },
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
    });
  }

  listForUser(userId: string): Promise<StoredSubscription[]> {
    return this.prisma.pushSubscription.findMany({
      where: { userId },
      select: { id: true, endpoint: true, p256dh: true, auth: true },
    });
  }

  async delete(id: string): Promise<void> {
    await this.prisma.pushSubscription.deleteMany({ where: { id } });
  }
}
