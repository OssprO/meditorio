import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
} from '@nestjs/common';
import {
  deletePushSubscriptionRequestSchema,
  type PushDeviceDto,
  pushSubscriptionRequestSchema,
  type PushSubscriptionResponse,
  type TestNotificationResponse,
  type VapidPublicKeyResponse,
} from '@meditorio/contracts';
import { z } from 'zod';
import { type AuthUser, CurrentUser, Public } from '../../../platform/http/auth.js';
import { ZodValidationPipe } from '../../../platform/http/zod-validation.pipe.js';
import { Subscriptions } from '../application/subscriptions.js';

@Controller('notifications')
export class NotificationsController {
  constructor(@Inject(Subscriptions) private readonly subscriptions: Subscriptions) {}

  /** Not a secret: the browser needs it to subscribe. */
  @Public()
  @Get('vapid-public-key')
  publicKey(): VapidPublicKeyResponse {
    return { publicKey: this.subscriptions.publicKey() };
  }

  /** Registers this device, or updates it. The PWA does it on every start. */
  @Post('subscriptions')
  @HttpCode(200)
  async subscribe(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(pushSubscriptionRequestSchema))
    body: z.output<typeof pushSubscriptionRequestSchema>,
    @Headers('user-agent') userAgent: string | undefined,
  ): Promise<PushSubscriptionResponse> {
    const id = await this.subscriptions.subscribe(user.id, {
      endpoint: body.endpoint,
      p256dh: body.keys.p256dh,
      auth: body.keys.auth,
      userAgent: userAgent?.slice(0, 300) ?? null,
    });
    return { id };
  }

  @Get('subscriptions')
  async devices(@CurrentUser() user: AuthUser): Promise<PushDeviceDto[]> {
    const devices = await this.subscriptions.devices(user.id);
    return devices.map((device) => ({
      id: device.id,
      userAgent: device.userAgent,
      createdAt: device.createdAt.toISOString(),
      updatedAt: device.updatedAt.toISOString(),
    }));
  }

  /** From the profile: turns notifications off on another device. */
  @Delete('subscriptions/:id')
  @HttpCode(204)
  async removeDevice(
    @CurrentUser() user: AuthUser,
    @Param('id', new ZodValidationPipe(z.uuid())) id: string,
  ): Promise<void> {
    await this.subscriptions.removeDevice(user.id, id);
  }

  /** On logout, or when the user turns notifications off. */
  @Delete('subscriptions')
  @HttpCode(204)
  async unsubscribe(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(deletePushSubscriptionRequestSchema))
    body: z.output<typeof deletePushSubscriptionRequestSchema>,
  ): Promise<void> {
    await this.subscriptions.unsubscribe(user.id, body.endpoint);
  }

  @Post('test')
  @HttpCode(200)
  async test(@CurrentUser() user: AuthUser): Promise<TestNotificationResponse> {
    return { sent: await this.subscriptions.sendTest(user.id) };
  }
}
