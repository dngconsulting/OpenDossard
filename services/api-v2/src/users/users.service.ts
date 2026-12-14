import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import type * as admin from 'firebase-admin';

import { UserClubService } from '../auth/user-club.service';
import { ClubsService } from '../clubs/clubs.service';
import { ClubEntity } from '../clubs/entities/club.entity';
import { PaginatedResponseDto } from '../common/dto/pagination.dto';
import { Federation, Role } from '../common/enums';
import { FIREBASE_ADMIN } from '../firebase/firebase.module';
import { FilterUserDto, UserSource } from './dto/filter-user.dto';
import { UserEntity } from './entities/user.entity';
import { applyUsersListFilters, enrichWithFirebaseMetadata } from './users-list.query';
import { AuditActor, logUserAudit } from './user-audit.log';
import { UserDelegationsService } from './user-delegations.service';
import { canHaveFederations } from './user-management.policy';
import { removeClubsOfLostFederations } from './user-lost-clubs';

/**
 * Fédérations auxquelles un user peut être rattaché. Sous-ensemble volontaire
 * de `Federation` : les autres valeurs de l'enum sont refusées.
 */
export const USER_FEDERATIONS: readonly Federation[] = [
  Federation.FSGT,
  Federation.UFOLEP,
  Federation.FFC,
];

export interface CreateUserDto {
  email: string;
  password: string;
  firstName?: string;
  lastName?: string;
  phone?: string;
  organisation?: string | null;
  roles?: string[];
  federations?: Federation[];
}

export interface UpdateUserDto {
  firstName?: string;
  lastName?: string;
  phone?: string;
  organisation?: string | null;
  roles?: string[];
  federations?: Federation[];
}

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    @InjectRepository(UserEntity)
    private userRepository: Repository<UserEntity>,
    private readonly userClubService: UserClubService,
    private readonly clubsService: ClubsService,
    private readonly delegationsService: UserDelegationsService,
    @Inject(FIREBASE_ADMIN) private readonly firebaseApp: admin.app.App,
  ) {}

  /**
   * `restrict` ajoute des conditions à la requête (périmètre d'un délégué) :
   * recherche, tri et pagination restent communs à tous les appelants.
   */
  async findAll(
    filterDto: FilterUserDto,
    restrict?: (qb: SelectQueryBuilder<UserEntity>) => void,
  ): Promise<PaginatedResponseDto<UserEntity>> {
    const { offset = 0, limit = 20, source } = filterDto;

    const queryBuilder = this.userRepository.createQueryBuilder('user');
    restrict?.(queryBuilder);
    applyUsersListFilters(queryBuilder, filterDto);

    const [data, total] = await queryBuilder.getManyAndCount();

    // Pour les users Dossardeur (Firebase Auth), enrichir la page avec les
    // métadonnées non persistées en base : date de création + dernier sign-in.
    if (source === UserSource.DOSSARDEUR && data.length > 0) {
      await enrichWithFirebaseMetadata(this.firebaseApp, data, this.logger);
    }

    return new PaginatedResponseDto(data, total, offset, limit);
  }

  async findOne(id: number): Promise<UserEntity> {
    const user = await this.userRepository.findOne({
      where: { id },
    });
    if (!user) {
      throw new NotFoundException(`User with ID ${id} not found`);
    }
    return user;
  }

  async findByEmail(email: string): Promise<UserEntity | null> {
    return this.userRepository.findOne({
      where: { email },
    });
  }

  /** Un super admin est toujours aussi admin. */
  private withImpliedRoles(roles: string[]): string[] {
    return roles.includes(Role.SUPER_ADMIN) && !roles.includes(Role.ADMIN)
      ? [...roles, Role.ADMIN]
      : roles;
  }

  /**
   * Valide la liste reçue (les DTO de ce service sont de simples interfaces,
   * le ValidationPipe ne les contrôle pas) et retire les doublons.
   */
  private parseFederations(input: unknown): Federation[] {
    if (!Array.isArray(input)) {
      throw new BadRequestException('federations doit être une liste');
    }
    const values = input as unknown[];
    const invalid = values.filter(v => !USER_FEDERATIONS.includes(v as Federation));
    if (invalid.length > 0) {
      throw new BadRequestException(
        `Fédération(s) non autorisée(s) : ${invalid.map(String).join(', ')}. ` +
          `Valeurs acceptées : ${USER_FEDERATIONS.join(', ')}`,
      );
    }
    return [...new Set(values as Federation[])];
  }

  async create(createUserDto: CreateUserDto, actor?: AuditActor): Promise<UserEntity> {
    const existingUser = await this.findByEmail(createUserDto.email);
    if (existingUser) {
      throw new ConflictException('Email already exists');
    }

    const hashedPassword = await bcrypt.hash(createUserDto.password, 12);
    const rolesArray = createUserDto.roles
      ? this.withImpliedRoles(createUserDto.roles)
      : [Role.ORGANISATEUR as string];
    const roles = rolesArray.join(',');
    const requestedFederations =
      createUserDto.federations === undefined
        ? []
        : this.parseFederations(createUserDto.federations);
    const federations = canHaveFederations(rolesArray) ? requestedFederations : [];

    const user = this.userRepository.create({
      email: createUserDto.email,
      password: hashedPassword,
      firstName: createUserDto.firstName,
      lastName: createUserDto.lastName,
      phone: createUserDto.phone,
      organisation: createUserDto.organisation,
      roles,
      federations,
    });

    const saved = await this.userRepository.save(user);
    logUserAudit(this.logger, {
      action: 'user.create',
      actor,
      target: saved,
      msg: `Création de l'utilisateur #${saved.id}`,
      details: {
        firstName: saved.firstName ?? null,
        lastName: saved.lastName ?? null,
        organisation: saved.organisation ?? null,
        roles: saved.roles,
        federations: saved.federations,
      },
    });
    return saved;
  }

  async update(id: number, updateUserDto: UpdateUserDto, actor?: AuditActor): Promise<UserEntity> {
    const user = await this.findOne(id);

    // Garde-fou : les users firebase sont read-only depuis le backoffice.
    // Leur édition doit passer par l'app mobile (ou Firebase Console).
    // Le mobile passe par le endpoint dédié `/auth/profile` qui ne traverse
    // pas ce service.
    if (user.firebaseUid) {
      throw new ForbiddenException(
        'Firebase users are read-only from the backoffice. Edit via the mobile app.',
      );
    }

    if (updateUserDto.firstName !== undefined) user.firstName = updateUserDto.firstName;
    if (updateUserDto.lastName !== undefined) user.lastName = updateUserDto.lastName;
    if (updateUserDto.phone !== undefined) user.phone = updateUserDto.phone;
    if (updateUserDto.organisation !== undefined) user.organisation = updateUserDto.organisation;
    if (updateUserDto.roles !== undefined) {
      user.roles = this.withImpliedRoles(updateUserDto.roles).join(',');
    }
    // Validée même si le rôle final l'écarte : une valeur invalide reste une
    // erreur de l'appelant. Hors périmètre (super admin, mobile), la liste est
    // vidée, y compris quand seul le rôle change.
    const previousFederations = [...(user.federations ?? [])];
    const requestedFederations =
      updateUserDto.federations === undefined
        ? undefined
        : this.parseFederations(updateUserDto.federations);
    if (!canHaveFederations(user.getRolesArray())) {
      user.federations = [];
    } else if (requestedFederations !== undefined) {
      user.federations = requestedFederations;
    }

    // Les nettoyages passent avant l'enregistrement du compte : si l'un échoue,
    // le compte a perdu des droits sans avoir changé (on réenregistre), jamais
    // l'inverse (une délégation qui survivrait à sa fédération).
    // Une délégation ne survit pas à la perte de sa fédération ou du rôle.
    await this.delegationsService.pruneForUser(user);
    // Les clubs d'une fédération que le compte ne porte plus le quittent aussi.
    await removeClubsOfLostFederations(
      {
        clubsService: this.clubsService,
        userClubService: this.userClubService,
        logger: this.logger,
      },
      user,
      previousFederations,
      actor,
    );
    const saved = await this.userRepository.save(user);
    const changes: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(updateUserDto)) {
      if (key !== 'phone' && value !== undefined) changes[key] = value;
    }
    logUserAudit(this.logger, {
      action: 'user.update',
      actor,
      target: saved,
      msg: `Mise à jour de l'utilisateur #${id}`,
      details: { changes },
    });
    return saved;
  }

  async resetPassword(
    id: number,
    newPassword: string,
    actor?: AuditActor,
  ): Promise<{ success: boolean }> {
    const user = await this.findOne(id);
    const hashedPassword = await bcrypt.hash(newPassword, 12);
    await this.userRepository.update(id, { password: hashedPassword });
    logUserAudit(this.logger, {
      action: 'user.reset-password',
      actor,
      target: user,
      msg: `Mot de passe de l'utilisateur #${id} réinitialisé`,
    });
    return { success: true };
  }

  async remove(id: number, actor?: AuditActor): Promise<void> {
    const user = await this.findOne(id);
    if (user.firebaseUid) {
      throw new ForbiddenException(
        'Firebase users cannot be deleted from the backoffice. Delete via Firebase Console.',
      );
    }
    const target = { id: user.id, email: user.email };
    await this.userRepository.remove(user);
    logUserAudit(this.logger, {
      action: 'user.delete',
      actor,
      target,
      msg: `Suppression de l'utilisateur #${id}`,
    });
  }

  /**
   * Liste des clubs liés au user, triés alphabétiquement sur `longName`.
   * 404 si le user n'existe pas.
   */
  async findUserClubs(userId: number): Promise<ClubEntity[]> {
    return this.findClubsOf(await this.findOne(userId));
  }

  /** Clubs d'un compte déjà chargé : évite de le relire pour vérifier qu'il existe. */
  async findClubsOf(user: UserEntity): Promise<ClubEntity[]> {
    const clubIds = await this.userClubService.findClubIdsForUser(user.id);
    return this.clubsService.findByIds(clubIds);
  }

  /**
   * Set complet des clubs liés au user. Valide que tous les `clubIds` existent
   * en DB avant d'appliquer (sinon NotFoundException listant les manquants).
   * Retourne l'état final + le diff appliqué (added/removed) pour log/UI.
   *
   * Un compte qui porte des fédérations ne reçoit que des clubs de ces
   * fédérations (sinon ConflictException) ; un compte sans fédération en
   * reçoit de toutes. Seuls les clubs ajoutés sont contrôlés : un rattachement
   * antérieur à la règle ne bloque ni un ajout ni un retrait.
   */
  async setUserClubs(
    userId: number,
    clubIds: number[],
    actor?: AuditActor,
  ): Promise<{ clubs: ClubEntity[]; added: number[]; removed: number[] }> {
    const user = await this.findOne(userId);

    const uniqueIds = [...new Set(clubIds)];
    if (uniqueIds.length > 0) {
      const found = await this.clubsService.findByIds(uniqueIds);
      if (found.length !== uniqueIds.length) {
        const foundIds = new Set(found.map(c => c.id));
        const missing = uniqueIds.filter(id => !foundIds.has(id));
        throw new NotFoundException(`Clubs introuvables : ${missing.join(', ')}`);
      }

      const federations = user.federations ?? [];
      if (federations.length > 0) {
        const linked = new Set(await this.userClubService.findClubIdsForUser(userId));
        const outside = found.filter(c => !linked.has(c.id) && !federations.includes(c.fede));
        if (outside.length > 0) {
          throw new ConflictException(
            `Ce compte est rattaché à ${federations.join(', ')} : il ne peut pas recevoir ` +
              `${outside.map(c => `« ${c.longName} » (${c.fede})`).join(', ')}.`,
          );
        }
      }
    }

    const { added, removed } = await this.userClubService.setClubIdsForUser(userId, uniqueIds);

    logUserAudit(this.logger, {
      action: 'user.clubs.set',
      actor,
      target: user,
      msg: `Mise à jour des clubs de l'utilisateur #${userId}`,
      details: { clubsAdded: added, clubsRemoved: removed },
    });

    const clubs = await this.clubsService.findByIds(uniqueIds);
    return { clubs, added, removed };
  }
}
