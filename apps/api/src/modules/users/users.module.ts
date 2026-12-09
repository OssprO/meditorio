import { Module } from '@nestjs/common';
import { Profiles } from './application/profiles.js';
import { USER_REPOSITORY } from './domain/user.js';
import { UsersController } from './http/users.controller.js';
import { PrismaUserRepository } from './infrastructure/prisma-user.repository.js';

@Module({
  controllers: [UsersController],
  providers: [Profiles, { provide: USER_REPOSITORY, useClass: PrismaUserRepository }],
  exports: [Profiles, USER_REPOSITORY],
})
export class UsersModule {}
