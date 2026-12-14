import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { ClubEntity } from './entities/club.entity';
import { LicenceEntity } from '../licences/entities/licence.entity';
import { RaceEntity } from '../races/entities/race.entity';
import { CompetitionEntity } from '../competitions/entities/competition.entity';
import { HelloAssoDetailsEntity } from '../helloasso/entities/helloasso-details.entity';
import { UserClubEntity } from '../auth/entities/user-club.entity';
import { AuthenticatedUser } from '../auth/types/authenticated-user';
import { isDeptCode } from '../common/dept-code';
import { Federation, Role } from '../common/enums';
import { PaginatedResponseDto } from '../common/dto/pagination.dto';
import { FilterClubDto } from './dto/filter-club.dto';
import { ClubManagerDto } from './dto/club-manager.dto';
import { UpdateClubDto } from './dto/update-club.dto';
import {
  ClubListRawRow,
  addClubListComputedColumns,
  buildFilteredClubsQuery,
  fillClubListComputedFields,
  normalizedClubName,
} from './clubs-list.query';
import { findClubManagers } from './clubs-managers.query';
import {
  ClubReferenceRepositories,
  countClubReferences,
  propagateClubName,
} from './clubs-references';

@Injectable()
export class ClubsService {
  private readonly logger = new Logger(ClubsService.name);

  constructor(
    @InjectRepository(ClubEntity)
    private clubRepository: Repository<ClubEntity>,
    @InjectRepository(LicenceEntity)
    private licenceRepository: Repository<LicenceEntity>,
    @InjectRepository(RaceEntity)
    private raceRepository: Repository<RaceEntity>,
    @InjectRepository(CompetitionEntity)
    private competitionRepository: Repository<CompetitionEntity>,
    @InjectRepository(HelloAssoDetailsEntity)
    private helloAssoDetailsRepository: Repository<HelloAssoDetailsEntity>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
  ) {}

  private get referenceRepositories(): ClubReferenceRepositories {
    return {
      raceRepository: this.raceRepository,
      licenceRepository: this.licenceRepository,
      competitionRepository: this.competitionRepository,
    };
  }

  /**
   * Refuse toute édition/suppression d'un club qui possède une liaison HelloAsso.
   * Pour reprendre la main, l'admin doit d'abord délier (DELETE /helloasso/clubs/:id).
   * Évite notamment qu'un rename de `elicenceName` casse le slug HelloAsso et
   * laisse une ligne `helloasso_details` orpheline.
   */
  private async assertNotLinkedToHelloAsso(
    clubId: number,
    action: 'update' | 'remove',
  ): Promise<void> {
    const linked = await this.helloAssoDetailsRepository.findOne({ where: { clubId } });
    if (linked) {
      throw new ConflictException(
        `Ce club est lié à HelloAsso (${linked.organization.organizationSlug}). Délier d'abord pour ${action === 'update' ? 'modifier' : 'supprimer'}.`,
      );
    }
  }

  /**
   * Refuse un nom de club déjà pris dans la fédération (toutes fédérations si
   * `fede` est absente), à la normalisation près (voir `normalizedClubName`).
   * `excludeId` écarte le club lui-même lors d'un renommage.
   */
  private async assertNoDuplicateName(
    longName: string,
    fede: Federation | null | undefined,
    excludeId?: number,
  ): Promise<void> {
    const qb = this.clubRepository
      .createQueryBuilder('club')
      .where(`${normalizedClubName('club.long_name')} = ${normalizedClubName(':longName')}`, {
        longName,
      });
    if (fede) {
      qb.andWhere('club.fede = :fede', { fede });
    }
    if (excludeId !== undefined) {
      qb.andWhere('club.id <> :excludeId', { excludeId });
    }
    const existing = await qb.getOne();
    if (existing) {
      throw new ConflictException(
        `Le club « ${existing.longName} » existe déjà` + (fede ? ' pour cette fédération' : ''),
      );
    }
  }

  async findAll(fede?: Federation | Federation[], dept?: string | string[]): Promise<ClubEntity[]> {
    const queryBuilder = this.clubRepository.createQueryBuilder('club');

    if (fede !== undefined) {
      const fedes = (Array.isArray(fede) ? fede : [fede]).filter(f => f.length > 0);
      if (fedes.length > 0) {
        queryBuilder.andWhere('club.fede IN (:...fedes)', { fedes });
      }
    }
    if (dept !== undefined) {
      const depts = (Array.isArray(dept) ? dept : [dept]).filter(d => d.length > 0);
      if (depts.length > 0) {
        queryBuilder.andWhere('club.dept IN (:...depts)', { depts });
      }
    }

    return queryBuilder.orderBy('club.longName', 'ASC').getMany();
  }

  /**
   * Lookup batch par IDs. Retourne triés alphabétiquement sur `longName`.
   * Une liste vide renvoie `[]` sans toucher la DB.
   */
  async findByIds(ids: number[]): Promise<ClubEntity[]> {
    if (ids.length === 0) return [];
    return this.clubRepository
      .createQueryBuilder('club')
      .where('club.id IN (:...ids)', { ids })
      .orderBy('club.longName', 'ASC')
      .getMany();
  }

  async findAllPaginated(filterDto: FilterClubDto): Promise<PaginatedResponseDto<ClubEntity>> {
    const { offset = 0, limit = 20 } = filterDto;
    const qb = buildFilteredClubsQuery(this.clubRepository, filterDto);
    // La count query réécrit de toute façon le SELECT ; l'ordre ne compte que
    // pour la lisibilité.
    const total = await qb.getCount();

    addClubListComputedColumns(qb).skip(offset).take(limit);

    const { entities, raw } = await qb.getRawAndEntities<ClubListRawRow>();
    fillClubListComputedFields(entities, raw);

    return new PaginatedResponseDto(entities, total, offset, limit);
  }

  async findForExport(filterDto: FilterClubDto): Promise<ClubEntity[]> {
    const qb = buildFilteredClubsQuery(this.clubRepository, filterDto);
    return qb.take(1500).getMany();
  }

  async findOne(id: number): Promise<ClubEntity> {
    const club = await this.clubRepository.findOne({ where: { id } });
    if (!club) {
      throw new NotFoundException(`Club with ID ${id} not found`);
    }
    return club;
  }

  /**
   * Variante non-throwing de `findOne` : renvoie `null` si le club n'existe pas.
   * Utilisée par le callback HelloAsso pour distinguer "club absent" (cas
   * exceptionnel : la ligne a disparu entre `authorize` et le callback) du
   * cas "club présent mais slug HelloAsso non/mal renseigné".
   */
  async findById(id: number): Promise<ClubEntity | null> {
    return this.clubRepository.findOne({ where: { id } });
  }

  /**
   * Crée un club. Si le créateur est un ORGANISATEUR non-ADMIN, l'ajoute
   * automatiquement à `user_club` dans la même transaction : sans ça il ne
   * pourrait plus éditer le club qu'il vient de créer (PATCH/DELETE sont
   * scopés via `assertClubAccess`).
   *
   * Cette auto-liaison reflète le workflow réel : un ORGA crée un club à la
   * volée pendant la saisie d'une licence (nom + dept). L'ADMIN n'est jamais
   * lié explicitement (il bypass déjà via `Role.ADMIN`).
   *
   * Si l'insert `user_club` échoue, le `INSERT clubs` est rollback — on évite
   * un club orphelin qu'aucun ORGA ne pourrait éditer.
   */
  async create(
    clubData: Partial<ClubEntity>,
    currentUser?: AuthenticatedUser,
  ): Promise<ClubEntity> {
    const { id: _id, ...data } = clubData;
    void _id;

    // Le corps n'est pas un DTO validé : le format du département est contrôlé ici.
    if (data.dept != null) {
      this.assertDeptCode(data.dept);
    }

    if (data.longName) {
      await this.assertNoDuplicateName(data.longName, data.fede);
    }

    const shouldAutoLink =
      currentUser !== undefined &&
      currentUser.roles.includes(Role.ORGANISATEUR) &&
      !currentUser.roles.includes(Role.ADMIN);

    const saved = await this.dataSource.transaction(async manager => {
      const club = manager.create(ClubEntity, data);
      this.stampAudit(club, currentUser?.email);
      const persisted = await manager.save(ClubEntity, club);
      if (shouldAutoLink) {
        await manager.save(UserClubEntity, {
          userId: currentUser.id,
          clubId: persisted.id,
        });
      }
      return persisted;
    });

    this.logger.log(
      `Création du club #${saved.id} par ${currentUser?.email ?? 'inconnu'} | ` +
        `${saved.longName} (${saved.shortName ?? '-'}) | Dept: ${saved.dept ?? '-'} | ` +
        `Fédé: ${saved.fede ?? '-'} | eLicence: ${saved.elicenceName ?? '-'}` +
        (shouldAutoLink ? ` | auto-link user #${currentUser.id}` : ''),
    );
    return saved;
  }

  private assertDeptCode(dept: unknown): asserts dept is string {
    if (!isDeptCode(dept)) {
      throw new BadRequestException(
        'Code de département invalide : deux ou trois chiffres, ou 2A / 2B.',
      );
    }
  }

  /**
   * Gestionnaires du club : les comptes back-office qui y sont rattachés
   * (`user_club`) et les délégués dont le périmètre le couvre
   * (`user_delegation` : même fédération, tous départements ou le sien). Même
   * règle que `isClubInScope`, à garder alignée. Délégués d'abord, puis par nom.
   *
   * Ouvert à tout Admin ou Organisateur (`@Roles` du controller), sans contrôle
   * de périmètre : décision produit, les autorités d'un club sont joignables
   * par tout organisateur.
   */
  async findManagers(id: number): Promise<ClubManagerDto[]> {
    return findClubManagers(this.dataSource, await this.findOne(id));
  }

  async update(
    id: number,
    dto: UpdateClubDto,
    author?: string,
  ): Promise<ClubEntity & { racesUpdated?: number; licencesUpdated?: number }> {
    const club = await this.findOne(id);
    await this.assertNotLinkedToHelloAsso(id, 'update');

    // Seulement si le nom change : l'édition des autres champs d'un doublon
    // historique reste possible (le front renvoie toujours longName).
    if (dto.longName && dto.longName.trim() !== club.longName.trim()) {
      await this.assertNoDuplicateName(dto.longName, club.fede, id);
    }

    // Propagate longName change to races/licences BEFORE updating the club
    let racesUpdated: number | undefined;
    let licencesUpdated: number | undefined;
    if (dto.propagate && dto.longName && dto.longName.trim() !== club.longName.trim()) {
      const result = await propagateClubName(
        this.referenceRepositories,
        club.longName,
        dto.longName,
        author,
      );
      racesUpdated = result.racesUpdated;
      licencesUpdated = result.licencesUpdated;
    }

    if (dto.shortName !== undefined) club.shortName = dto.shortName;
    if (dto.longName !== undefined) club.longName = dto.longName;
    if (dto.elicenceName !== undefined) club.elicenceName = dto.elicenceName;
    // Contrôlé seulement s'il change : un club ancien au département hors
    // format reste modifiable sur ses autres champs.
    if (dto.dept !== undefined && dto.dept !== club.dept) {
      this.assertDeptCode(dto.dept);
      club.dept = dto.dept;
    }
    if (dto.helloAssoSlug !== undefined) {
      club.helloAssoSlug = dto.helloAssoSlug?.trim() ? dto.helloAssoSlug.trim() : null;
    }

    this.stampAudit(club, author);
    const saved = await this.clubRepository.save(club);
    const fields = Object.keys(dto)
      .filter(k => k !== 'propagate' && (dto as Record<string, unknown>)[k] !== undefined)
      .map(k => `${k}: ${String((dto as Record<string, unknown>)[k])}`)
      .join(' | ');
    this.logger.log(
      `Mise à jour du club #${id} par ${author ?? 'inconnu'} | ${saved.longName} | ${fields}`,
    );
    return { ...saved, racesUpdated, licencesUpdated };
  }

  async countReferences(
    id: number,
  ): Promise<{ raceCount: number; licenceCount: number; competitionCount: number }> {
    return countClubReferences(this.referenceRepositories, await this.findOne(id));
  }

  async remove(id: number): Promise<void> {
    const club = await this.findOne(id);
    await this.assertNotLinkedToHelloAsso(id, 'remove');
    const { raceCount, licenceCount, competitionCount } = await this.countReferences(id);

    const errors: string[] = [];
    if (raceCount > 0) errors.push(`${raceCount} participation(s)`);
    if (licenceCount > 0) errors.push(`${licenceCount} licence(s)`);
    if (competitionCount > 0) errors.push(`${competitionCount} compétition(s)`);

    if (errors.length > 0) {
      throw new ConflictException(
        `Impossible de supprimer le club "${club.longName}" : référencé dans ${errors.join(', ')}`,
      );
    }

    await this.clubRepository.remove(club);
  }

  /**
   * Écrase systématiquement `author` et `lastChanged` avant `.save()`. Ne fait
   * AUCUNE confiance aux valeurs entrantes : le body n'est jamais autoritatif
   * sur ces deux champs — la source de vérité est le JWT (ou `null` pour les
   * contextes sans utilisateur identifié).
   */
  private stampAudit<T extends { author?: string | null; lastChanged?: Date | null }>(
    entity: T,
    author: string | undefined,
  ): T {
    entity.author = author ?? null;
    entity.lastChanged = new Date();
    return entity;
  }
}
