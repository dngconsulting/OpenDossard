import { ForbiddenException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { ClubEntity } from '../clubs/entities/club.entity';
import { Federation, Role } from '../common/enums';
import { UserEntity } from '../users/entities/user.entity';
import { isClubInScope } from '../users/user-management.policy';
import { UserClubEntity } from './entities/user-club.entity';
import { UserDelegationEntity } from './entities/user-delegation.entity';
import { AuthenticatedUser } from './types/authenticated-user';
import { DelegationScope, UserManagementScope } from './types/user-management-scope';

/**
 * Helper d'autorisation scopé par club.
 *
 * Modèle : un user de rôle ORGANISATEUR n'a accès qu'aux ressources des clubs
 * pour lesquels il a une ligne dans `user_club`, ou qui entrent dans une de
 * ses délégations (`user_delegation`) : un délégué a autorité sur les clubs de
 * son périmètre, il en est donc organisateur. Un ADMIN bypasse le check
 * (super-user global). Un MOBILE n'est pas concerné (ses checks reposent sur
 * l'ownership des paiements, pas sur le scope club).
 *
 * Appelé **dans les services** (pas dans les controllers), après le lookup
 * de la ressource, pour rester proche du `clubId` réel et testable unitairement.
 *
 * Cf. design : `~/.claude/projects/-Users-sami-projets-OpenDossard/2026-05-19-opendossard-autorisations-design.md`.
 */
@Injectable()
export class AuthorizationService {
  constructor(
    @InjectRepository(UserClubEntity)
    private readonly userClubRepo: Repository<UserClubEntity>,
    @InjectRepository(ClubEntity)
    private readonly clubRepo: Repository<ClubEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    @InjectRepository(UserDelegationEntity)
    private readonly delegationRepo: Repository<UserDelegationEntity>,
  ) {}

  /**
   * Lance `ForbiddenException` si `user` n'a pas accès au club `clubId`.
   * Style fail-fast : pas de retour booléen pour éviter les `if (!ok) throw`
   * cassables.
   *
   * ADMIN passe sans aucune query (court-circuit).
   *
   * Message d'erreur : phrasé à la 2e personne (« Vous n'avez pas les droits
   * sur le club X ») avec résolution du `longName` du club pour que le toast
   * frontend soit immédiatement actionnable par l'utilisateur (qui ne sait
   * pas ce qu'est un clubId numérique). Le lookup est best-effort : si le
   * club n'existe pas (cas marginal), on retombe sur l'ID brut.
   */
  async assertClubAccess(user: AuthenticatedUser, clubId: number): Promise<void> {
    if (user.roles.includes(Role.ADMIN)) return;

    const link = await this.userClubRepo.findOne({
      where: { userId: user.id, clubId },
    });
    if (!link) {
      const club = await this.clubRepo.findOne({
        where: { id: clubId },
        select: { id: true, longName: true, fede: true, dept: true },
      });
      // Pas de lien direct : le club est peut-être dans le périmètre d'une
      // délégation du user.
      if (club && isClubInScope(club, await this.findDelegations(user.id))) return;
      const clubLabel = club ? `« ${club.longName} »` : `#${clubId}`;
      throw new ForbiddenException(
        `Vous n'avez pas les droits sur le club ${clubLabel}. Demandez à un administrateur de vous y rattacher.`,
      );
    }
  }

  /**
   * Lance `ForbiddenException` si `user` est rattaché à des fédérations dont
   * `fede` ne fait pas partie. Une liste de fédérations vide = aucune
   * restriction (c'est aussi le cas des super admins, qui n'en portent pas).
   *
   * Les fédérations ne sont pas dans le JWT : elles sont lues en base, pour
   * qu'un changement s'applique sans attendre le renouvellement du token.
   */
  async assertFederationAccess(user: AuthenticatedUser, fede: Federation): Promise<void> {
    const found = await this.userRepo.findOne({
      where: { id: user.id },
      select: { id: true, federations: true },
    });
    const federations = found?.federations ?? [];
    if (federations.length > 0 && !federations.includes(fede)) {
      throw new ForbiddenException(
        `Vous n'êtes pas rattaché à la fédération ${fede}. Demandez à un super administrateur de vous y rattacher.`,
      );
    }
  }

  /**
   * Retourne la liste des `clubId` accessibles par ce user (clubs liés + clubs
   * de ses délégations), ou la sentinelle
   * `'ALL'` pour un ADMIN. Les services qui font des listings traduisent
   * `'ALL'` en "pas de filtre" et `number[]` en `WHERE clubId IN (...)`.
   */
  async listAccessibleClubIds(user: AuthenticatedUser): Promise<number[] | 'ALL'> {
    if (user.roles.includes(Role.ADMIN)) return 'ALL';
    const links = await this.userClubRepo.find({ where: { userId: user.id } });
    const delegated = await this.listDelegatedClubIds(user.id);
    return [...new Set([...links.map(l => l.clubId), ...delegated])];
  }

  /**
   * Lance `ForbiddenException` si `user` n'a pas le droit de faire passer le
   * club dans le département `newDept`. À appeler après `assertClubAccess`.
   *
   * Le département d'un club décide de quel délégué gère ses comptes : le
   * changer déplace le club, ses épreuves et ses organisateurs d'un périmètre
   * à l'autre. Ne le peuvent donc que :
   * - un ADMIN ;
   * - un délégué dont le périmètre couvre l'ancien ET le nouveau département ;
   * - le seul compte rattaché au club (cas du club créé à la volée dont on
   *   corrige une erreur de saisie : il ne déplace que lui-même).
   */
  async assertCanChangeClubDept(
    user: AuthenticatedUser,
    club: { id: number; longName: string; fede?: string | null; dept?: string | null },
    newDept: string,
  ): Promise<void> {
    if (user.roles.includes(Role.ADMIN)) return;

    const delegations = await this.findDelegations(user.id);
    if (
      isClubInScope(club, delegations) &&
      isClubInScope({ ...club, dept: newDept }, delegations)
    ) {
      return;
    }

    const links = await this.userClubRepo.find({ where: { clubId: club.id } });
    if (links.length === 1 && links[0].userId === user.id) return;

    throw new ForbiddenException(
      `Vous ne pouvez pas changer le département du club « ${club.longName} » : ` +
        `d'autres comptes y sont rattachés ou il sort de votre périmètre. ` +
        `Adressez-vous à votre délégué ou à un administrateur.`,
    );
  }

  private async findDelegations(userId: number): Promise<DelegationScope[]> {
    const rows = await this.delegationRepo.find({ where: { userId } });
    return rows.map(r => ({ fede: r.fede, depts: r.depts }));
  }

  /** Clubs couverts par les délégations du user (liste vide s'il n'est pas délégué). */
  private async listDelegatedClubIds(userId: number): Promise<number[]> {
    const delegations = await this.findDelegations(userId);
    if (delegations.length === 0) return [];
    const qb = this.clubRepo.createQueryBuilder('club').select('club.id', 'id');
    delegations.forEach((d, i) => {
      const fede = `club.fede::text = :fede${i}`;
      qb.orWhere(d.depts.length === 0 ? fede : `(${fede} AND club.dept = ANY(:depts${i}))`, {
        [`fede${i}`]: d.fede,
        [`depts${i}`]: d.depts,
      });
    });
    const rows = await qb.getRawMany<{ id: number }>();
    return rows.map(r => r.id);
  }

  /**
   * Forme "API-friendly" de `listAccessibleClubIds` : un objet discriminé
   * exposable tel quel au frontend pour qu'il sache quels clubs il peut
   * éditer/supprimer côté UI. ADMIN renvoie `{ scope: 'ALL' }`, les autres
   * renvoient `{ scope: 'SCOPED', clubIds: [...] }` (potentiellement vide).
   */
  async getAccessibleClubsScope(
    user: AuthenticatedUser,
  ): Promise<{ scope: 'ALL' } | { scope: 'SCOPED'; clubIds: number[] }> {
    const ids = await this.listAccessibleClubIds(user);
    if (ids === 'ALL') return { scope: 'ALL' };
    return { scope: 'SCOPED', clubIds: ids };
  }

  /**
   * Vérifie qu'un user a le droit d'agir sur une compétition donnée.
   *
   * - ADMIN passe toujours.
   * - Si la compétition a un `clubId`, on délègue à `assertClubAccess`.
   * - Si elle n'a pas de club rattaché (`clubId == null`), seul ADMIN peut —
   *   on ne peut pas scoper un ORGANISATEUR à une compet sans club.
   *
   * Le caller fournit la compet déjà résolue (id + clubId) pour éviter qu'on
   * fasse une seconde query DB ici alors que le caller vient souvent de la
   * fetcher pour ses propres besoins.
   */
  async assertCompetitionAccess(
    user: AuthenticatedUser,
    competition: { id: number; clubId: number | null | undefined },
  ): Promise<void> {
    if (user.roles.includes(Role.ADMIN)) return;
    if (competition.clubId == null) {
      throw new ForbiddenException(
        `Compétition ${competition.id} sans club rattaché : action réservée aux ADMIN.`,
      );
    }
    await this.assertClubAccess(user, competition.clubId);
  }

  /**
   * Ce que `user` a le droit de gérer dans l'écran Utilisateurs : `'ALL'` pour
   * un super admin, ses délégations pour un délégué. Lance `ForbiddenException`
   * pour tout autre compte.
   *
   * Les délégations sont lues en base (pas dans le JWT) : en retirer une prend
   * effet dès la requête suivante.
   */
  async getUserManagementScope(user: AuthenticatedUser): Promise<UserManagementScope> {
    if (user.roles.includes(Role.SUPER_ADMIN)) return 'ALL';
    const delegations = await this.findDelegations(user.id);
    if (delegations.length === 0) {
      throw new ForbiddenException("Vous n'avez pas les droits pour gérer les utilisateurs");
    }
    return delegations;
  }
}
