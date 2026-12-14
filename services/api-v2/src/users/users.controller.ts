import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  ParseIntPipe,
  HttpCode,
  HttpStatus,
  ForbiddenException,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';

import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AuthenticatedUser } from '../auth/types/authenticated-user';
import { DelegationScope } from '../auth/types/user-management-scope';
import { ClubEntity } from '../clubs/entities/club.entity';
import { PaginatedResponseDto } from '../common/dto/pagination.dto';
import { Role } from '../common/enums';
import { DelegatedUsersService } from './delegated-users.service';
import { CreateUserBodyDto } from './dto/create-user-body.dto';
import { FilterUserDto } from './dto/filter-user.dto';
import {
  EmailStatusDto,
  EmailStatusResponseDto,
  LinkExistingUserDto,
} from './dto/link-existing-user.dto';
import { SetUserClubsDto } from './dto/set-user-clubs.dto';
import { SetUserDelegationsDto } from './dto/set-user-delegations.dto';
import { UserResponseDto, toDelegateUserResponse, toUserResponse } from './dto/user-response.dto';
import { AuditActor } from './user-audit.log';
import { UserDelegationsService } from './user-delegations.service';
import { Management, ManagementAccess, UserManagementGuard } from './user-management.guard';
import { UsersService, UpdateUserDto } from './users.service';

/**
 * Gestion des comptes. Deux profils y ont accès :
 * - le super admin, sans limite ;
 * - le délégué (Organisateur ou Admin porteur d'une délégation), limité aux
 *   comptes Organisateur des clubs de son périmètre (`DelegatedUsersService`).
 *
 * `@Roles` laisse donc passer Admin et Organisateur ; c'est
 * `UserManagementGuard` qui tranche : un compte sans délégation reçoit un 403.
 */

/**
 * `SUPER_ADMIN` est listé explicitement : un super admin porte normalement
 * aussi `ADMIN`, mais un compte qui n'aurait que `SUPER_ADMIN` doit passer.
 */
const MANAGEMENT_ROLES = [Role.SUPER_ADMIN, Role.ADMIN, Role.ORGANISATEUR];
@ApiTags('Users')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('users')
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly delegatedUsersService: DelegatedUsersService,
    private readonly delegationsService: UserDelegationsService,
  ) {}

  @Get()
  @Roles(...MANAGEMENT_ROLES)
  @UseGuards(UserManagementGuard)
  @ApiOperation({ summary: 'Liste paginée des users (super admin, ou délégué sur son périmètre)' })
  @ApiResponse({ status: 200, description: 'Paginated list of users' })
  async findAll(
    @Query() filterDto: FilterUserDto,
    @Management() { actor, scope }: ManagementAccess,
  ): Promise<PaginatedResponseDto<UserResponseDto>> {
    if (scope !== 'ALL') {
      const page = await this.delegatedUsersService.findAll(filterDto, actor, scope);
      return {
        data: page.data.map(m =>
          toDelegateUserResponse(m.user, scope, { management: m.management }),
        ),
        meta: page.meta,
      };
    }
    const page = await this.usersService.findAll(filterDto);
    const delegations = await this.delegationsService.findForUsers(page.data.map(u => u.id));
    return {
      data: page.data.map(u => toUserResponse(u, { delegations: delegations.get(u.id) ?? [] })),
      meta: page.meta,
    };
  }

  @Get(':id')
  @Roles(...MANAGEMENT_ROLES)
  @UseGuards(UserManagementGuard)
  @ApiOperation({ summary: "Détail d'un user (super admin, ou délégué sur son périmètre)" })
  @ApiResponse({ status: 200, description: 'User details' })
  @ApiResponse({ status: 404, description: 'User not found' })
  async findOne(
    @Param('id', ParseIntPipe) id: number,
    @Management() { actor, scope }: ManagementAccess,
  ): Promise<UserResponseDto> {
    if (scope !== 'ALL') {
      const managed = await this.delegatedUsersService.findManaged(id, actor, scope);
      return toDelegateUserResponse(managed.user, scope, { management: managed.management });
    }
    return toUserResponse(await this.usersService.findOne(id), {
      delegations: await this.delegationsService.findForUser(id),
    });
  }

  @Post()
  @Roles(...MANAGEMENT_ROLES)
  @UseGuards(UserManagementGuard)
  @ApiOperation({
    summary: 'Créer un user (super admin), ou un Organisateur rattaché à ses clubs (délégué)',
  })
  @ApiResponse({ status: 201, description: 'User created' })
  @ApiResponse({ status: 409, description: 'Email already exists' })
  async create(
    @Body() createUserDto: CreateUserBodyDto,
    @Management() { actor, scope }: ManagementAccess,
  ): Promise<UserResponseDto> {
    if (scope !== 'ALL') {
      const created = await this.delegatedUsersService.create(createUserDto, actor, scope);
      return toDelegateUserResponse(created.user, scope, { management: created.management });
    }
    const { clubIds: _clubIds, ...dto } = createUserDto;
    return toUserResponse(await this.usersService.create(dto, actor), { delegations: [] });
  }

  @Post('email-status')
  @Roles(...MANAGEMENT_ROLES)
  @UseGuards(UserManagementGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      "Avant d'ajouter un compte : l'adresse est-elle libre, rattachable (délégué) ou indisponible ?",
  })
  async emailStatus(
    @Body() dto: EmailStatusDto,
    @Management() { actor, scope }: ManagementAccess,
  ): Promise<EmailStatusResponseDto> {
    if (scope !== 'ALL') {
      return { status: await this.delegatedUsersService.emailStatus(dto.email, actor, scope) };
    }
    return { status: (await this.usersService.findByEmail(dto.email)) ? 'unavailable' : 'new' };
  }

  @Post('link')
  @Roles(...MANAGEMENT_ROLES)
  @UseGuards(UserManagementGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Rattacher un Organisateur existant à des clubs de son périmètre (délégué), sans modifier son compte',
  })
  @ApiResponse({ status: 409, description: 'Compte inconnu ou non rattachable' })
  async linkExisting(
    @Body() dto: LinkExistingUserDto,
    @Management() { actor, scope }: ManagementAccess,
  ): Promise<UserResponseDto> {
    if (scope === 'ALL') {
      // Un super admin rattache des clubs depuis la fiche du compte.
      throw new ForbiddenException('Rattachement réservé aux délégués');
    }
    const linked = await this.delegatedUsersService.linkExisting(
      dto.email,
      dto.clubIds,
      actor,
      scope,
    );
    return toDelegateUserResponse(linked.user, scope, { management: linked.management });
  }

  @Patch(':id')
  @Roles(...MANAGEMENT_ROLES)
  @UseGuards(UserManagementGuard)
  @ApiOperation({ summary: 'Modifier un user (super admin, ou délégué sur son périmètre)' })
  @ApiResponse({ status: 200, description: 'User updated' })
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body() updateUserDto: UpdateUserDto,
    @Management() { actor, scope }: ManagementAccess,
  ): Promise<UserResponseDto> {
    if (scope !== 'ALL') {
      const updated = await this.delegatedUsersService.update(id, updateUserDto, actor, scope);
      return toDelegateUserResponse(updated.user, scope, { management: updated.management });
    }
    const updated = await this.usersService.update(id, updateUserDto, actor);
    return toUserResponse(updated, {
      delegations: await this.delegationsService.findForUser(id),
    });
  }

  @Post(':id/reset-password')
  @Roles(...MANAGEMENT_ROLES)
  @UseGuards(UserManagementGuard)
  @ApiOperation({ summary: 'Réinitialiser le mot de passe (super admin, ou délégué)' })
  @ApiResponse({ status: 200, description: 'Password reset' })
  async resetPassword(
    @Param('id', ParseIntPipe) id: number,
    @Body('newPassword') newPassword: string,
    @Management() { actor, scope }: ManagementAccess,
  ): Promise<{ success: boolean }> {
    if (scope !== 'ALL') {
      return this.delegatedUsersService.resetPassword(id, newPassword, actor, scope);
    }
    return this.usersService.resetPassword(id, newPassword, actor);
  }

  @Delete(':id')
  @Roles(...MANAGEMENT_ROLES)
  @UseGuards(UserManagementGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Supprimer un user (super admin, ou délégué sur son périmètre)' })
  @ApiResponse({ status: 200, description: 'User deleted' })
  async remove(
    @Param('id', ParseIntPipe) id: number,
    @Management() { actor, scope }: ManagementAccess,
  ): Promise<{ success: boolean }> {
    if (scope !== 'ALL') {
      await this.delegatedUsersService.remove(id, actor, scope);
    } else {
      await this.usersService.remove(id, actor);
    }
    return { success: true };
  }

  @Get(':id/clubs')
  @Roles(Role.ADMIN, Role.ORGANISATEUR, Role.MOBILE)
  @ApiOperation({
    summary: 'Lister les clubs liés à un user (super admin, délégué, ou le user lui-même)',
    description:
      "Un super admin consulte les clubs de n'importe quel user, un délégué ceux des comptes de son périmètre. Les autres ne consultent QUE leur propre profil (`:id == currentUser.id`), pour l'écran 'Mon compte'.",
  })
  @ApiResponse({ status: 200, description: 'Liste des clubs (triés alphabétiquement)' })
  @ApiResponse({ status: 403, description: 'Pas le droit de consulter les clubs de cet user' })
  @ApiResponse({ status: 404, description: 'User not found' })
  async findUserClubs(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ClubEntity[]> {
    if (user.roles.includes(Role.SUPER_ADMIN) || user.id === id) {
      return this.usersService.findUserClubs(id);
    }
    const scope = await this.delegationScopeOrNull(user);
    if (scope === null) {
      throw new ForbiddenException('Vous ne pouvez consulter que vos propres clubs');
    }
    const actor: AuditActor = { id: user.id, email: user.email, scope: 'delegate' };
    return (await this.delegatedUsersService.findManaged(id, actor, scope)).visibleClubs;
  }

  /** Périmètre du délégué, ou `null` si le user n'en est pas un. */
  private async delegationScopeOrNull(user: AuthenticatedUser): Promise<DelegationScope[] | null> {
    const scope = await this.delegationsService.findForUser(user.id);
    return scope.length > 0 ? scope : null;
  }

  @Put(':id/clubs')
  @Roles(...MANAGEMENT_ROLES)
  @UseGuards(UserManagementGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      "Définir l'ensemble complet des clubs liés à un user (set, idempotent). Un délégué ne peut ajouter ou retirer que des clubs de son périmètre.",
  })
  @ApiResponse({ status: 200, description: "Liens mis à jour, retourne l'état final + diff" })
  @ApiResponse({ status: 404, description: 'User ou clubs introuvables' })
  async setUserClubs(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: SetUserClubsDto,
    @Management() { actor, scope }: ManagementAccess,
  ): Promise<{ clubs: ClubEntity[]; added: number[]; removed: number[] }> {
    if (scope !== 'ALL') {
      return this.delegatedUsersService.setUserClubs(id, dto.clubIds, actor, scope);
    }
    return this.usersService.setUserClubs(id, dto.clubIds, actor);
  }

  @Get(':id/delegations')
  @Roles(Role.SUPER_ADMIN)
  @ApiOperation({ summary: "Délégations d'un user (super admin only)" })
  async findDelegations(@Param('id', ParseIntPipe) id: number): Promise<DelegationScope[]> {
    await this.usersService.findOne(id);
    return this.delegationsService.findForUser(id);
  }

  @Put(':id/delegations')
  @Roles(Role.SUPER_ADMIN)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      "Définir l'ensemble complet des délégations d'un user (super admin only). Liste vide = plus délégué.",
  })
  @ApiResponse({ status: 400, description: 'Fédération absente du compte, ou compte non éligible' })
  async setDelegations(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: SetUserDelegationsDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<DelegationScope[]> {
    const actor: AuditActor = { id: user.id, email: user.email, scope: 'super-admin' };
    return this.delegationsService.replace(id, dto.delegations, actor);
  }
}
