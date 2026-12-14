import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';

import { UserDelegationEntity } from '../auth/entities/user-delegation.entity';
import { DelegationScope } from '../auth/types/user-management-scope';
import { UserEntity } from './entities/user.entity';
import { AuditActor, logUserAudit } from './user-audit.log';
import { canHaveFederations } from './user-management.policy';

const toScope = (row: UserDelegationEntity): DelegationScope => ({
  fede: row.fede,
  depts: [...row.depts].sort(),
});

/**
 * Délégations d'un compte : lecture, remplacement par un super admin, et
 * nettoyage quand le compte perd une fédération ou change de rôle.
 *
 * L'autorisation (super admin uniquement) est portée par `UsersController`.
 */
@Injectable()
export class UserDelegationsService {
  private readonly logger = new Logger(UserDelegationsService.name);

  constructor(
    @InjectRepository(UserDelegationEntity)
    private readonly delegationRepo: Repository<UserDelegationEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
  ) {}

  async findForUser(userId: number): Promise<DelegationScope[]> {
    const rows = await this.delegationRepo.find({ where: { userId }, order: { fede: 'ASC' } });
    return rows.map(toScope);
  }

  /** Délégations de plusieurs comptes en une requête (liste paginée). */
  async findForUsers(userIds: number[]): Promise<Map<number, DelegationScope[]>> {
    const byUser = new Map<number, DelegationScope[]>();
    if (userIds.length === 0) return byUser;
    const rows = await this.delegationRepo.find({
      where: { userId: In(userIds) },
      order: { fede: 'ASC' },
    });
    for (const row of rows) {
      byUser.set(row.userId, [...(byUser.get(row.userId) ?? []), toScope(row)]);
    }
    return byUser;
  }

  /**
   * Remplace toutes les délégations du compte. Une fédération ne peut être
   * déléguée que si le compte la porte déjà dans `federations`.
   */
  async replace(
    userId: number,
    delegations: DelegationScope[],
    actor?: AuditActor,
  ): Promise<DelegationScope[]> {
    const user = await this.userRepo.findOne({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException(`User with ID ${userId} not found`);
    }

    if (delegations.length > 0) {
      if (user.firebaseUid || !canHaveFederations(user.getRolesArray())) {
        throw new BadRequestException(
          'Seul un compte Organisateur ou Admin du back-office peut recevoir une délégation',
        );
      }
      const fedes = delegations.map(d => d.fede);
      if (new Set(fedes).size !== fedes.length) {
        throw new BadRequestException('Une seule délégation par fédération');
      }
      const missing = fedes.filter(f => !(user.federations ?? []).includes(f));
      if (missing.length > 0) {
        throw new BadRequestException(
          `Fédération(s) absente(s) du compte : ${missing.join(', ')}. ` +
            `Ajoutez-la d'abord aux fédérations du compte.`,
        );
      }
    }

    await this.delegationRepo.manager.transaction(async manager => {
      await manager.delete(UserDelegationEntity, { userId });
      if (delegations.length > 0) {
        await manager.insert(
          UserDelegationEntity,
          delegations.map(d => ({ userId, fede: d.fede, depts: [...new Set(d.depts)] })),
        );
      }
    });

    const saved = await this.findForUser(userId);
    logUserAudit(this.logger, {
      action: 'user.delegations.set',
      actor,
      target: user,
      msg: `Délégations de l'utilisateur #${userId} mises à jour`,
      details: { delegations: saved.map(d => `${d.fede}:${d.depts.join('+') || '*'}`) },
    });
    return saved;
  }

  /**
   * À appeler après une modification du compte : retire les délégations qui ne
   * sont plus cohérentes (fédération retirée du compte, rôle hors périmètre).
   */
  async pruneForUser(user: UserEntity): Promise<void> {
    const rows = await this.delegationRepo.find({ where: { userId: user.id } });
    if (rows.length === 0) return;
    const allowed = canHaveFederations(user.getRolesArray()) ? (user.federations ?? []) : [];
    const stale = rows.filter(r => !allowed.includes(r.fede));
    if (stale.length === 0) return;
    await this.delegationRepo.delete({ userId: user.id, fede: In(stale.map(r => r.fede)) });
    this.logger.log({
      msg: `Délégations retirées de l'utilisateur #${user.id} (fédération ou rôle modifié)`,
      audit: 'user-management',
      action: 'user.delegations.set',
      targetUserId: user.id,
      targetEmail: user.email ?? null,
      removed: stale.map(r => r.fede),
    });
  }
}
