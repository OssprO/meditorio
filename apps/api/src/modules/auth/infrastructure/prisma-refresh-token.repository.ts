import { Inject, Injectable } from '@nestjs/common';
import type { RefreshToken as TokenRow } from '../../../platform/prisma/generated/client.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import type { RefreshTokenRepository } from '../domain/ports.js';
import { RefreshToken } from '../domain/refresh-token.js';

@Injectable()
export class PrismaRefreshTokenRepository implements RefreshTokenRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async findByHash(tokenHash: string): Promise<RefreshToken | null> {
    const row = await this.prisma.refreshToken.findUnique({ where: { tokenHash } });
    return row && toDomain(row);
  }

  async findById(id: string): Promise<RefreshToken | null> {
    const row = await this.prisma.refreshToken.findUnique({ where: { id } });
    return row && toDomain(row);
  }

  async add(token: RefreshToken): Promise<void> {
    await this.prisma.refreshToken.create({ data: toRow(token) });
  }

  /**
   * A compare-and-set: the UPDATE only matches while the token is still unused, and Postgres
   * row locks make a concurrent second UPDATE wait and then match nothing.
   */
  rotate(rotated: RefreshToken, next: RefreshToken): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.refreshToken.updateMany({
        where: { id: rotated.id, rotatedAt: null, revokedAt: null },
        data: { rotatedAt: rotated.rotatedAt, replacedById: rotated.replacedById },
      });
      if (count === 0) return false;
      await tx.refreshToken.create({ data: toRow(next) });
      return true;
    });
  }

  async revokeFamily(familyId: string, at: Date): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: at },
    });
  }

  async deleteExpired(now: Date): Promise<number> {
    const { count } = await this.prisma.refreshToken.deleteMany({
      where: { expiresAt: { lt: now } },
    });
    return count;
  }
}

function toRow(token: RefreshToken) {
  return {
    id: token.id,
    familyId: token.familyId,
    userId: token.userId,
    tokenHash: token.tokenHash,
    expiresAt: token.expiresAt,
  };
}

function toDomain(row: TokenRow): RefreshToken {
  return RefreshToken.restore({
    id: row.id,
    familyId: row.familyId,
    userId: row.userId,
    tokenHash: row.tokenHash,
    expiresAt: row.expiresAt,
    rotatedAt: row.rotatedAt,
    replacedById: row.replacedById,
    revokedAt: row.revokedAt,
  });
}
