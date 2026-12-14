import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

import { UserClubService } from '../auth/user-club.service';
import { DelegationScope } from '../auth/types/user-management-scope';
import { ClubsService } from '../clubs/clubs.service';
import { ClubEntity } from '../clubs/entities/club.entity';
import { PaginatedResponseDto } from '../common/dto/pagination.dto';
import { Role } from '../common/enums';
import { FilterUserDto, UserSource } from './dto/filter-user.dto';
import { EmailStatus } from './dto/link-existing-user.dto';
import { UserEntity } from './entities/user.entity';
import { findClubsOfUsers, restrictUsersToScope } from './delegated-users-list.query';
import { AuditActor, logUserAudit } from './user-audit.log';
import { UserDelegationsService } from './user-delegations.service';
import {
  ManagementLevel,
  changedClubIds,
  isClubInScope,
  isDelegableAccount,
  managementLevel,
  visibleClubs,
} from './user-management.policy';
import { CreateUserDto, UpdateUserDto, UsersService } from './users.service';

const OUT_OF_SCOPE = "Ce compte n'est pas dans votre périmètre de délégation";
const CLUBS_ONLY =
  'Ce compte ne relève pas seulement de votre périmètre : vous ne pouvez modifier que ses rattachements à vos clubs';
const SUPER_ADMIN_ONLY = 'Les rôles et les fédérations sont réservés aux super administrateurs';

export interface ManagedUser {
  user: UserEntity;
  management: ManagementLevel;
}

export type DelegatedCreateUserDto = CreateUserDto & { clubIds?: unknown };

/**
 * Gestion des comptes par un délégué : mêmes opérations que le super admin,
 * mais limitées aux comptes Organisateur des clubs de son périmètre.
 *
 * Règles (cf. `user-management.policy.ts`) :
 * - compte visible = back-office, purement Organisateur, pas délégué d'une
 *   fédération du périmètre, avec au moins un club dans le périmètre ;
 * - tous ses clubs dans le périmètre → gestion complète (`full`) ;
 * - compte mixte, ou délégué d'une autre fédération → rattachements du
 *   périmètre seulement (`clubs`) ;
 * - le délégué ne voit que les clubs de ses fédérations : ceux des autres
 *   fédérations ne lui sont pas montrés et il ne peut pas y toucher ;
 * - rattacher un club ajoute sa fédération au compte s'il ne la porte pas.
 */
@Injectable()
export class DelegatedUsersService {
  private readonly logger = new Logger(DelegatedUsersService.name);

  constructor(
    private readonly usersService: UsersService,
    private readonly userClubService: UserClubService,
    private readonly clubsService: ClubsService,
    private readonly delegationsService: UserDelegationsService,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  async findAll(
    filterDto: FilterUserDto,
    actor: AuditActor,
    scope: DelegationScope[],
  ): Promise<PaginatedResponseDto<ManagedUser>> {
    const page = await this.usersService.findAll(
      { ...filterDto, source: UserSource.OPENDOSSARD },
      qb => restrictUsersToScope(qb, actor.id, scope),
    );
    const ids = page.data.map(u => u.id);
    const clubsByUser = await findClubsOfUsers(this.dataSource, ids);
    const delegationsByUser = await this.delegationsService.findForUsers(ids);
    // Le filtre SQL garantit au moins un club dans le périmètre.
    const data = page.data.map(user => ({
      user,
      management:
        managementLevel(clubsByUser.get(user.id) ?? [], scope, delegationsByUser.has(user.id)) ??
        'clubs',
    }));
    return { data, meta: page.meta };
  }

  /**
   * Charge un compte et vérifie qu'il est dans le périmètre du délégué.
   * `clubs` = tous ses clubs (usage interne), `visibleClubs` = ceux que le
   * délégué a le droit de voir.
   */
  async findManaged(
    id: number,
    actor: AuditActor,
    scope: DelegationScope[],
  ): Promise<ManagedUser & { clubs: ClubEntity[]; visibleClubs: ClubEntity[] }> {
    const user = await this.usersService.findOne(id);
    const clubs = await this.usersService.findClubsOf(user);
    const delegationFedes = await this.findDelegationFedes(id);
    const level = managementLevel(clubs, scope, delegationFedes.length > 0);
    if (!isDelegableAccount(user, delegationFedes, actor.id, scope) || level === null) {
      throw new ForbiddenException(OUT_OF_SCOPE);
    }
    return { user, clubs, visibleClubs: visibleClubs(clubs, scope), management: level };
  }

  private async findDelegationFedes(userId: number): Promise<string[]> {
    return (await this.delegationsService.findForUser(userId)).map(d => d.fede);
  }

  /**
   * Un délégué a autorité sur sa fédération : rattacher un de ses clubs à un
   * compte qui ne porte pas cette fédération la lui ajoute, sans passer par un
   * super admin. Un compte sans fédération (= toutes) reste tel quel.
   */
  private async addMissingFederations(
    user: UserEntity,
    clubs: ClubEntity[],
    actor: AuditActor,
  ): Promise<void> {
    const current = user.federations ?? [];
    if (current.length === 0) return;
    const missing = [...new Set(clubs.map(c => c.fede))].filter(f => !current.includes(f));
    if (missing.length === 0) return;
    await this.usersService.update(user.id, { federations: [...current, ...missing] }, actor);
  }

  private async findFullyManaged(
    id: number,
    actor: AuditActor,
    scope: DelegationScope[],
  ): Promise<UserEntity> {
    const { user, management } = await this.findManaged(id, actor, scope);
    if (management !== 'full') {
      throw new ForbiddenException(CLUBS_ONLY);
    }
    return user;
  }

  /**
   * Compte existant qu'un délégué peut rattacher à ses clubs, ou `null`. Un
   * compte sans aucun club est écarté : il passerait en gestion complète dès ce
   * premier rattachement, sans avoir jamais été dans le périmètre.
   */
  private async findLinkable(
    existing: UserEntity,
    actor: AuditActor,
    scope: DelegationScope[],
  ): Promise<{ delegationFedes: string[]; clubIds: number[] } | null> {
    const delegationFedes = await this.findDelegationFedes(existing.id);
    const clubIds = await this.userClubService.findClubIdsForUser(existing.id);
    return isDelegableAccount(existing, delegationFedes, actor.id, scope) && clubIds.length > 0
      ? { delegationFedes, clubIds }
      : null;
  }

  /** Ce que le délégué peut faire d'une adresse : créer, rattacher, ou rien. */
  async emailStatus(
    email: string,
    actor: AuditActor,
    scope: DelegationScope[],
  ): Promise<EmailStatus> {
    const existing = await this.usersService.findByEmail(email);
    if (!existing) return 'new';
    return (await this.findLinkable(existing, actor, scope)) ? 'linkable' : 'unavailable';
  }

  /**
   * Rattache un compte Organisateur existant à des clubs du périmètre, sans
   * toucher à son identité ni à son mot de passe. Même refus (409) que l'adresse
   * soit inconnue ou prise par un compte non rattachable : l'écran a déjà
   * distingué les cas avec `emailStatus`.
   */
  async linkExisting(
    email: string,
    clubIdsInput: number[],
    actor: AuditActor,
    scope: DelegationScope[],
  ): Promise<ManagedUser> {
    const newClubs = await this.parseScopedClubs(clubIdsInput, scope);
    const existing = await this.usersService.findByEmail(email);
    const linkable = existing && (await this.findLinkable(existing, actor, scope));
    if (!existing || !linkable) {
      throw new ConflictException('Ce compte ne peut pas être rattaché à vos clubs');
    }
    await this.addMissingFederations(existing, newClubs, actor);
    const target = [...new Set([...linkable.clubIds, ...newClubs.map(c => c.id)])];
    const { added } = await this.userClubService.setClubIdsForUser(existing.id, target);
    logUserAudit(this.logger, {
      action: 'user.link-existing',
      actor,
      target: existing,
      msg: `Compte existant #${existing.id} rattaché à des clubs du périmètre`,
      details: { clubsAdded: added },
    });
    const clubs = await this.clubsService.findByIds(target);
    return {
      user: await this.usersService.findOne(existing.id),
      management: managementLevel(clubs, scope, linkable.delegationFedes.length > 0) ?? 'clubs',
    };
  }

  /**
   * Crée un compte Organisateur rattaché à des clubs du périmètre. Une adresse
   * déjà prise est refusée (409), quel que soit le compte : le rattachement
   * d'un compte existant est une action à part (`linkExisting`).
   */
  async create(
    dto: DelegatedCreateUserDto,
    actor: AuditActor,
    scope: DelegationScope[],
  ): Promise<ManagedUser> {
    if (dto.roles !== undefined && dto.roles.join(',') !== (Role.ORGANISATEUR as string)) {
      throw new ForbiddenException(SUPER_ADMIN_ONLY);
    }
    const clubs = await this.parseScopedClubs(dto.clubIds, scope);
    const clubIds = clubs.map(c => c.id);
    // Le compte porte la fédération de ses clubs : une liste vide vaudrait « toutes ».
    const federations = [...new Set(clubs.map(c => c.fede))];
    if (await this.usersService.findByEmail(dto.email)) {
      throw new ConflictException('Email already exists');
    }

    const { clubIds: _ignored, ...userFields } = dto;
    const user = await this.usersService.create(
      { ...userFields, roles: [Role.ORGANISATEUR], federations },
      actor,
    );
    try {
      await this.userClubService.setClubIdsForUser(user.id, clubIds);
    } catch (err) {
      // Un compte sans club serait invisible pour son créateur : on annule.
      await this.usersService.remove(user.id);
      throw err;
    }
    logUserAudit(this.logger, {
      action: 'user.clubs.set',
      actor,
      target: user,
      msg: `Clubs de l'utilisateur #${user.id} définis à la création`,
      details: { clubsAdded: clubIds, clubsRemoved: [] },
    });
    return { user, management: 'full' };
  }

  /** Valide une liste de clubs fournie par un délégué : non vide, tous dans le périmètre. */
  private async parseScopedClubs(input: unknown, scope: DelegationScope[]): Promise<ClubEntity[]> {
    if (
      !Array.isArray(input) ||
      input.length === 0 ||
      !input.every(v => Number.isInteger(v) && (v as number) > 0)
    ) {
      throw new BadRequestException('Choisissez au moins un club de votre périmètre');
    }
    const ids = [...new Set(input as number[])];
    const clubs = await this.clubsService.findByIds(ids);
    if (clubs.length !== ids.length) {
      throw new BadRequestException('Un des clubs choisis est introuvable');
    }
    this.assertClubsInScope(clubs, scope);
    return clubs;
  }

  private assertClubsInScope(clubs: ClubEntity[], scope: DelegationScope[]): void {
    const outside = clubs.filter(c => !isClubInScope(c, scope));
    if (outside.length > 0) {
      throw new ForbiddenException(
        `Club(s) hors de votre périmètre : ${outside.map(c => `« ${c.longName} »`).join(', ')}`,
      );
    }
  }

  async update(
    id: number,
    dto: UpdateUserDto,
    actor: AuditActor,
    scope: DelegationScope[],
  ): Promise<ManagedUser> {
    if (dto.roles !== undefined || dto.federations !== undefined) {
      throw new ForbiddenException(SUPER_ADMIN_ONLY);
    }
    await this.findFullyManaged(id, actor, scope);
    return { user: await this.usersService.update(id, dto, actor), management: 'full' };
  }

  async resetPassword(
    id: number,
    newPassword: string,
    actor: AuditActor,
    scope: DelegationScope[],
  ): Promise<{ success: boolean }> {
    await this.findFullyManaged(id, actor, scope);
    return this.usersService.resetPassword(id, newPassword, actor);
  }

  async remove(id: number, actor: AuditActor, scope: DelegationScope[]): Promise<void> {
    await this.findFullyManaged(id, actor, scope);
    await this.usersService.remove(id, actor);
  }

  /**
   * Set des clubs d'un compte par un délégué. La liste envoyée ne porte que
   * sur ce qu'il voit (les clubs de ses fédérations) : les rattachements aux
   * autres fédérations sont conservés d'office. Seuls les clubs de son
   * périmètre peuvent être ajoutés ou retirés.
   */
  async setUserClubs(
    id: number,
    clubIds: number[],
    actor: AuditActor,
    scope: DelegationScope[],
  ): Promise<{ clubs: ClubEntity[]; added: number[]; removed: number[] }> {
    const {
      user,
      clubs: before,
      visibleClubs: seen,
      management,
    } = await this.findManaged(id, actor, scope);
    const seenIds = new Set(seen.map(c => c.id));
    const hiddenIds = before.filter(c => !seenIds.has(c.id)).map(c => c.id);
    const target = [...new Set([...hiddenIds, ...clubIds])];
    const changed = changedClubIds(
      before.map(c => c.id),
      target,
    );
    if (changed.length > 0) {
      const changedClubs = await this.clubsService.findByIds(changed);
      if (changedClubs.length !== changed.length) {
        throw new BadRequestException('Un des clubs choisis est introuvable');
      }
      this.assertClubsInScope(changedClubs, scope);
      await this.addMissingFederations(
        user,
        changedClubs.filter(c => target.includes(c.id)),
        actor,
      );
    }
    if (management === 'full' && target.length === 0) {
      throw new BadRequestException(
        'Un compte doit garder au moins un club. Pour retirer le dernier, supprimez le compte.',
      );
    }
    const result = await this.usersService.setUserClubs(id, target, actor);
    return { ...result, clubs: visibleClubs(result.clubs, scope) };
  }
}
