import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { ClubsModule } from '../clubs/clubs.module';
import { UsersService } from './users.service';
import { UsersController } from './users.controller';
import { UserEntity } from './entities/user.entity';
import { UserDelegationEntity } from '../auth/entities/user-delegation.entity';
import { DelegatedUsersService } from './delegated-users.service';
import { UserDelegationsService } from './user-delegations.service';
import { UserManagementGuard } from './user-management.guard';

@Module({
  imports: [TypeOrmModule.forFeature([UserEntity, UserDelegationEntity]), AuthModule, ClubsModule],
  controllers: [UsersController],
  providers: [UsersService, UserDelegationsService, DelegatedUsersService, UserManagementGuard],
  exports: [UsersService],
})
export class UsersModule {}
