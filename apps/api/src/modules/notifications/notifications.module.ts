import { Module } from '@nestjs/common';
import { PushNotifier } from './application/push-notifier.js';
import { Subscriptions } from './application/subscriptions.js';
import { PUSH_SENDER, PUSH_SUBSCRIPTION_REPOSITORY } from './domain/push.js';
import { NotificationsController } from './http/notifications.controller.js';
import { PrismaPushSubscriptionRepository } from './infrastructure/prisma-push-subscription.repository.js';
import { WebPushSender } from './infrastructure/web-push.sender.js';

@Module({
  controllers: [NotificationsController],
  providers: [
    PushNotifier,
    Subscriptions,
    { provide: PUSH_SUBSCRIPTION_REPOSITORY, useClass: PrismaPushSubscriptionRepository },
    { provide: PUSH_SENDER, useClass: WebPushSender },
  ],
  exports: [PushNotifier],
})
export class NotificationsModule {}
