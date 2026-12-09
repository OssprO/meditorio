import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type {
  CreateTreatmentRequest,
  DoseAction,
  DoseDto,
  PushDeviceDto,
  PushSubscriptionRequest,
  PushSubscriptionResponse,
  TestNotificationResponse,
  TreatmentDto,
  UpdateMeRequest,
  UpdateTreatmentRequest,
  UserDto,
  VapidPublicKeyResponse,
} from '@meditorio/contracts';
import { firstValueFrom } from 'rxjs';

/**
 * The API's writes, typed with `@meditorio/contracts`. Reads go through `httpResource` in the
 * pages, which refetch on their own; both pass through the auth interceptor.
 */
@Injectable({ providedIn: 'root' })
export class Api {
  private readonly http = inject(HttpClient);

  getTreatment(id: string): Promise<TreatmentDto> {
    return firstValueFrom(this.http.get<TreatmentDto>(`/api/treatments/${id}`));
  }

  createTreatment(body: CreateTreatmentRequest): Promise<TreatmentDto> {
    return firstValueFrom(this.http.post<TreatmentDto>('/api/treatments', body));
  }

  updateTreatment(id: string, body: UpdateTreatmentRequest): Promise<TreatmentDto> {
    return firstValueFrom(this.http.patch<TreatmentDto>(`/api/treatments/${id}`, body));
  }

  cancelTreatment(id: string): Promise<TreatmentDto> {
    return firstValueFrom(this.http.patch<TreatmentDto>(`/api/treatments/${id}/cancel`, {}));
  }

  deleteTreatment(id: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`/api/treatments/${id}`));
  }

  actOnDose(id: string, action: DoseAction): Promise<DoseDto> {
    return firstValueFrom(this.http.post<DoseDto>(`/api/doses/${id}/${action}`, {}));
  }

  /** Erases the account and all its data; the password confirms it. */
  deleteAccount(password: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>('/api/users/me', { body: { password } }));
  }

  updateMe(body: UpdateMeRequest): Promise<UserDto> {
    return firstValueFrom(this.http.patch<UserDto>('/api/users/me', body));
  }

  vapidPublicKey(): Promise<string> {
    return firstValueFrom(
      this.http.get<VapidPublicKeyResponse>('/api/notifications/vapid-public-key'),
    ).then((response) => response.publicKey);
  }

  subscribe(body: PushSubscriptionRequest): Promise<PushSubscriptionResponse> {
    return firstValueFrom(
      this.http.post<PushSubscriptionResponse>('/api/notifications/subscriptions', body),
    );
  }

  unsubscribe(endpoint: string): Promise<void> {
    return firstValueFrom(
      this.http.delete<void>('/api/notifications/subscriptions', { body: { endpoint } }),
    );
  }

  devices(): Promise<PushDeviceDto[]> {
    return firstValueFrom(this.http.get<PushDeviceDto[]>('/api/notifications/subscriptions'));
  }

  removeDevice(id: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`/api/notifications/subscriptions/${id}`));
  }

  sendTestNotification(): Promise<number> {
    return firstValueFrom(
      this.http.post<TestNotificationResponse>('/api/notifications/test', {}),
    ).then((response) => response.sent);
  }
}
