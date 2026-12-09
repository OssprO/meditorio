import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '../../../platform/prisma/generated/client.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import type { NewUser, ProfileChanges, User, UserRepository } from '../domain/user.js';

const COLUMNS = {
  id: true,
  email: true,
  name: true,
  timezone: true,
  passwordHash: true,
  createdAt: true,
} as const;

@Injectable()
export class PrismaUserRepository implements UserRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  findById(id: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { id }, select: COLUMNS });
  }

  findByEmail(email: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { email }, select: COLUMNS });
  }

  async create(user: NewUser): Promise<User | null> {
    try {
      return await this.prisma.user.create({ data: user, select: COLUMNS });
    } catch (error) {
      if (isUniqueViolation(error)) return null;
      throw error;
    }
  }

  async update(id: string, changes: ProfileChanges): Promise<User | null> {
    try {
      const data = {
        ...(changes.name !== undefined && { name: changes.name }),
        ...(changes.timezone !== undefined && { timezone: changes.timezone }),
      };
      return await this.prisma.user.update({ where: { id }, data, select: COLUMNS });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        return null;
      }
      throw error;
    }
  }

  async delete(id: string): Promise<void> {
    // Sessions, devices, treatments, medications and doses go with it (onDelete: Cascade).
    await this.prisma.user.deleteMany({ where: { id } });
  }
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}
