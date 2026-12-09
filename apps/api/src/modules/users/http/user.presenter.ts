import type { UserDto } from '@meditorio/contracts';
import type { User } from '../domain/user.js';

/** Everything but the password hash. */
export function toUserDto(user: User): UserDto {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    timezone: user.timezone,
    createdAt: user.createdAt.toISOString(),
  };
}
