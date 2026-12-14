import { Injectable, Logger, NotFoundException, ConflictException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, Repository, SelectQueryBuilder } from 'typeorm';
import { LicenceEntity } from './entities/licence.entity';
import { RaceEntity } from '../races/entities/race.entity';
import { ChallengeArchiveRiderEntity } from '../challenges/entities/challenge-archive-rider.entity';
import { HelloAssoPaymentEntity } from '../helloasso/entities/helloasso-payment.entity';
import {
  CreateLicenceDto,
  FilterLicenceDto,
  LicenceLookupResponseDto,
  UpdateLicenceDto,
} from './dto';
import { PaginatedResponseDto } from '../common/dto';
import { Federation } from '../common/enums';

@Injectable()
export class LicencesService {
  private readonly logger = new Logger(LicencesService.name);

  constructor(
    @InjectRepository(LicenceEntity)
    private licenceRepository: Repository<LicenceEntity>,
    @InjectRepository(RaceEntity)
    private raceRepository: Repository<RaceEntity>,
    @InjectRepository(ChallengeArchiveRiderEntity)
    private challengeArchiveRepository: Repository<ChallengeArchiveRiderEntity>,
    @InjectRepository(HelloAssoPaymentEntity)
    private helloAssoPaymentRepository: Repository<HelloAssoPaymentEntity>,
  ) {}

  private applyFilter(
    qb: SelectQueryBuilder<LicenceEntity>,
    field: string,
    value: string,
    options?: { multiValue?: boolean; cast?: string },
  ): void {
    const col = options?.cast ? `licence.${field}::${options.cast}` : `licence.${field}`;
    if (value === '__empty__') {
      const emptyCol = options?.cast ? `licence.${field}::${options.cast}` : `licence.${field}`;
      qb.andWhere(`(${emptyCol} IS NULL OR ${emptyCol} = '')`);
    } else if (options?.multiValue && value.includes(',')) {
      const values = value.split(',').map(v => v.trim());
      qb.andWhere(`${col} IN (:...${field}Array)`, { [`${field}Array`]: values });
    } else {
      qb.andWhere(`${col} ILIKE :${field}`, { [field]: `%${value}%` });
    }
  }

  private buildFilteredQuery(filterDto: FilterLicenceDto): SelectQueryBuilder<LicenceEntity> {
    const {
      search,
      orderBy = 'name',
      orderDirection = 'ASC',
      id,
      name,
      firstName,
      licenceNumber,
      club,
      dept,
      fede,
      gender,
      birthYear,
      catea,
      catev,
      catevCX,
      saison,
      withoutNumber,
    } = filterDto;

    const queryBuilder = this.licenceRepository.createQueryBuilder('licence');

    // Global search — split into tokens for multi-word queries
    if (search) {
      this.applySearchTokens(queryBuilder, search);
    }

    // Specific filters - all combined with AND
    if (id) {
      queryBuilder.andWhere('licence.id = :id', { id });
    }
    if (name) this.applyFilter(queryBuilder, 'name', name);
    if (firstName) this.applyFilter(queryBuilder, 'firstName', firstName);
    if (licenceNumber) this.applyFilter(queryBuilder, 'licenceNumber', licenceNumber);
    if (club) this.applyFilter(queryBuilder, 'club', club);
    if (dept) this.applyFilter(queryBuilder, 'dept', dept, { multiValue: true });
    if (fede) this.applyFilter(queryBuilder, 'fede', fede, { cast: 'text' });
    if (gender) this.applyFilter(queryBuilder, 'gender', gender);
    if (birthYear) this.applyFilter(queryBuilder, 'birthYear', birthYear);
    if (catea) this.applyFilter(queryBuilder, 'catea', catea);
    if (catev) this.applyFilter(queryBuilder, 'catev', catev);
    if (catevCX) this.applyFilter(queryBuilder, 'catevCX', catevCX);
    if (saison) this.applyFilter(queryBuilder, 'saison', saison);
    if (withoutNumber) {
      queryBuilder.andWhere('(licence.licenceNumber IS NULL OR licence.licenceNumber = :empty)', {
        empty: '',
      });
    }

    // Ordering
    const validOrderFields = [
      'id',
      'name',
      'firstName',
      'licenceNumber',
      'club',
      'dept',
      'fede',
      'gender',
      'birthYear',
      'catea',
      'catev',
      'catevCX',
      'saison',
    ];
    const orderField = validOrderFields.includes(orderBy) ? orderBy : 'name';
    if (orderBy === 'racesCount') {
      queryBuilder.orderBy(
        '(SELECT COUNT(*) FROM race WHERE race.licence_id = licence.id)',
        orderDirection as 'ASC' | 'DESC',
      );
    } else {
      queryBuilder.orderBy(`licence.${orderField}`, orderDirection as 'ASC' | 'DESC');
    }

    return queryBuilder;
  }

  async findAll(filterDto: FilterLicenceDto): Promise<PaginatedResponseDto<LicenceEntity>> {
    const { offset = 0, limit = 20, competitionId } = filterDto;

    const queryBuilder = this.buildFilteredQuery(filterDto);

    // Add races count as a correlated subquery
    queryBuilder.addSelect(
      '(SELECT COUNT(*) FROM race WHERE race.licence_id = licence.id)',
      'racesCount',
    );

    // Optionnel : paiement HelloAsso scopé à la compétition pour autocomplete
    // licence sur l'écran Engagement (affichage badge statut). Subquery corrélée
    // qui exploite l'index `helloasso_payment(competition_id, licence_id)` —
    // LIMIT 1 par ligne, coût négligeable.
    if (competitionId !== undefined) {
      queryBuilder.addSelect(
        `(
          SELECT json_build_object(
            'status', p.status::text,
            'tarifId', p.tarif_id,
            'amountCents', p.amount_cents
          )
          FROM helloasso_payment p
          WHERE p.competition_id = :paymentCompetitionId AND p.licence_id = licence.id
          ORDER BY p.paid_at DESC NULLS LAST, p.created_at DESC
          LIMIT 1
        )`,
        'helloAssoPayment',
      );
      queryBuilder.setParameter('paymentCompetitionId', competitionId);
    }

    // Pagination with offset/limit
    queryBuilder.skip(offset).take(limit);

    const { raw, entities } = await queryBuilder.getRawAndEntities();
    const total = await queryBuilder.getCount();

    interface RawRow {
      racesCount?: string | number;
      helloAssoPayment?: { status: string; tarifId: string; amountCents: number } | null;
    }
    const rawByIndex = new Map<number, RawRow>((raw as RawRow[]).map((r, i) => [i, r]));
    const data = entities.map((entity, i) => {
      const rawRow = rawByIndex.get(i);
      const enriched: LicenceEntity & {
        racesCount: number;
        helloAssoPayment?: { status: string; tarifId: string; amount: number } | null;
      } = {
        ...entity,
        racesCount: Number(rawRow?.racesCount ?? 0),
      };
      if (competitionId !== undefined) {
        const p = rawRow?.helloAssoPayment ?? null;
        enriched.helloAssoPayment = p
          ? { status: p.status, tarifId: p.tarifId, amount: p.amountCents / 100 }
          : null;
      }
      return enriched;
    });

    return new PaginatedResponseDto(data, total, offset, limit);
  }

  async findForExport(filterDto: FilterLicenceDto): Promise<LicenceEntity[]> {
    const queryBuilder = this.buildFilteredQuery(filterDto);
    return queryBuilder.take(1500).getMany();
  }

  async findOne(id: number): Promise<LicenceEntity> {
    const licence = await this.licenceRepository.findOne({ where: { id } });
    if (!licence) {
      throw new NotFoundException(`Licence with ID ${id} not found`);
    }
    return licence;
  }

  /**
   * Recherche tolérante à la ponctuation : `06496287404` retrouve
   * `064_96287404` (les numéros UFOLEP ont été normalisés au format e-licence,
   * les coureurs saisissent encore l'ancienne forme). Ne répond que si une
   * seule licence correspond.
   */
  private async findByCompactLicenceNumber(licenceNumber: string): Promise<LicenceEntity | null> {
    const compact = licenceNumber.replace(/[^A-Za-z0-9]/g, '');
    if (!compact) return null;
    const matches = await this.licenceRepository
      .createQueryBuilder('licence')
      .where("UPPER(REGEXP_REPLACE(licence.licenceNumber, '[^A-Za-z0-9]', '', 'g')) = :compact", {
        compact: compact.toUpperCase(),
      })
      .take(2)
      .getMany();
    return matches.length === 1 ? matches[0] : null;
  }

  /**
   * Lookup d'une licence par son numéro (clé business). Utilisé par le flux
   * de paiement HelloAsso pour confirmer l'identité du coureur avant engagement.
   * Retourne un DTO restreint (pas l'entité complète) — exclut les champs
   * internes (author, comment, lastChanged) qui n'ont rien à faire côté payeur.
   */
  async findByLicenceNumber(licenceNumber: string): Promise<LicenceLookupResponseDto> {
    const licence =
      (await this.licenceRepository.findOne({ where: { licenceNumber } })) ??
      (await this.findByCompactLicenceNumber(licenceNumber));
    if (!licence) {
      throw new NotFoundException(`Licence avec numéro "${licenceNumber}" introuvable`);
    }
    return {
      id: licence.id,
      licenceNumber: licence.licenceNumber,
      firstName: licence.firstName,
      lastName: licence.name,
      gender: licence.gender,
      club: licence.club,
      dept: licence.dept,
      birthYear: licence.birthYear,
      catea: licence.catea,
      catev: licence.catev,
      fede: licence.fede,
    };
  }

  async search(query: string, _competitionType?: string): Promise<LicenceEntity[]> {
    const qb = this.licenceRepository.createQueryBuilder('licence');

    this.applySearchTokens(qb, query);

    return qb.orderBy('licence.name', 'ASC').take(20).getMany();
  }

  /**
   * Apply accent-insensitive search tokens to a query builder.
   * Single token: prefix match on name/firstName + substring on licenceNumber/club.
   * Multiple tokens: each must match start of name OR firstName (AND between tokens).
   */
  private applySearchTokens(qb: SelectQueryBuilder<LicenceEntity>, searchTerm: string): void {
    const tokens = searchTerm.trim().split(/\s+/).filter(Boolean);

    // Compact form: search term without spaces (e.g. "DEMARCHI" for "DE MARCHI")
    const compactTerm = tokens.join('');

    if (tokens.length === 1) {
      qb.andWhere(
        `(unaccent(licence.name) ILIKE unaccent(:sToken) OR unaccent(licence.firstName) ILIKE unaccent(:sToken) OR licence.licenceNumber ILIKE :sSubstr OR licence.club ILIKE :sSubstr OR REPLACE(unaccent(licence.name), ' ', '') ILIKE unaccent(:sCompact) OR REPLACE(unaccent(licence.firstName), ' ', '') ILIKE unaccent(:sCompact))`,
        { sToken: `${tokens[0]}%`, sSubstr: `%${tokens[0]}%`, sCompact: `${compactTerm}%` },
      );
    } else {
      qb.andWhere(
        new Brackets(sub => {
          // Branch 1: each token must be found as substring in name or firstName
          sub.where(
            new Brackets(tokenSub => {
              tokens.forEach((token, i) => {
                tokenSub.andWhere(
                  `(unaccent(licence.name) ILIKE unaccent(:sToken${i}) OR unaccent(licence.firstName) ILIKE unaccent(:sToken${i}) OR REPLACE(unaccent(licence.name), ' ', '') ILIKE unaccent(:sToken${i}) OR REPLACE(unaccent(licence.firstName), ' ', '') ILIKE unaccent(:sToken${i}))`,
                  { [`sToken${i}`]: `%${token}%` },
                );
              });
            }),
          );
          // Branch 2: compact form against space-stripped name or firstName
          sub.orWhere(
            `(REPLACE(unaccent(licence.name), ' ', '') ILIKE unaccent(:sCompact) OR REPLACE(unaccent(licence.firstName), ' ', '') ILIKE unaccent(:sCompact))`,
            { sCompact: `${compactTerm}%` },
          );
        }),
      );
    }
  }

  /**
   * Recherche une licence existante ayant les mêmes critères d'identité :
   * nom, prénom, fédération et département.
   * - Nom et prénom : comparaison insensible à la casse et aux accents.
   * - Fédération et département : égalité NULL-safe (NULL = NULL = match).
   *
   * Note: cette vérification est **consultative**, pas un verrou. Deux POSTs
   * simultanés avec les mêmes critères peuvent tous les deux passer la
   * vérification et créer un doublon — l'utilisateur peut toujours corriger
   * manuellement a posteriori. Le flag `force=true` court-circuite ce contrôle.
   *
   * Retourne uniquement les champs affichés dans la modale côté front —
   * les champs internes (author, lastChanged, comment) ne sont pas exposés.
   */
  private async findDuplicate(dto: CreateLicenceDto): Promise<Partial<LicenceEntity> | null> {
    return this.licenceRepository
      .createQueryBuilder('licence')
      .select([
        'licence.id',
        'licence.licenceNumber',
        'licence.name',
        'licence.firstName',
        'licence.gender',
        'licence.club',
        'licence.dept',
        'licence.birthYear',
        'licence.catea',
        'licence.catev',
        'licence.catevCX',
        'licence.fede',
        'licence.saison',
      ])
      .where('unaccent(lower(licence.name)) = unaccent(lower(:name))', { name: dto.name })
      .andWhere('unaccent(lower(licence.firstName)) = unaccent(lower(:firstName))', {
        firstName: dto.firstName,
      })
      .andWhere('licence.fede IS NOT DISTINCT FROM :fede', { fede: dto.fede ?? null })
      .andWhere('licence.dept IS NOT DISTINCT FROM :dept', { dept: dto.dept ?? null })
      .getOne();
  }

  async create(
    createLicenceDto: CreateLicenceDto,
    author?: string,
    force?: boolean,
  ): Promise<LicenceEntity> {
    if (!force) {
      const duplicate = await this.findDuplicate(createLicenceDto);
      if (duplicate) {
        throw new ConflictException({
          code: 'LICENCE_DUPLICATE',
          message: 'Une licence identique existe déjà',
          existing: duplicate,
        });
      }
    } else {
      this.logger.warn(
        `Création de licence avec force=true (bypass vérification doublon) par ${author ?? 'inconnu'} | ` +
          `${createLicenceDto.name} ${createLicenceDto.firstName} | Fédé: ${createLicenceDto.fede ?? '-'} | Dept: ${createLicenceDto.dept ?? '-'}`,
      );
    }

    const licence = this.licenceRepository.create({
      ...createLicenceDto,
      author,
      lastChanged: new Date(),
    });
    this.applyNonLicencieRule(licence);
    const saved = await this.licenceRepository.save(licence);
    this.logger.log(
      `Création de la licence #${saved.id} par ${author ?? 'inconnu'} | ` +
        `${saved.name} ${saved.firstName} | N°${saved.licenceNumber ?? '-'} | ` +
        `Club: ${saved.club ?? '-'} | Dept: ${saved.dept ?? '-'} | Fédé: ${saved.fede} | ` +
        `Genre: ${saved.gender ?? '-'} | Année: ${saved.birthYear ?? '-'} | ` +
        `CatéA: ${saved.catea ?? '-'} | CatéV: ${saved.catev ?? '-'} | CatéVCX: ${saved.catevCX ?? '-'} | ` +
        `Saison: ${saved.saison ?? '-'}`,
    );
    return saved;
  }

  async update(
    id: number,
    updateLicenceDto: UpdateLicenceDto,
    author?: string,
  ): Promise<LicenceEntity> {
    const licence = await this.findOne(id);

    Object.assign(licence, {
      ...updateLicenceDto,
      author,
      lastChanged: new Date(),
    });
    this.applyNonLicencieRule(licence);

    const saved = await this.licenceRepository.save(licence);
    const fields = Object.keys(updateLicenceDto)
      .filter(k => (updateLicenceDto as Record<string, unknown>)[k] !== undefined)
      .map(k => `${k}: ${String((updateLicenceDto as Record<string, unknown>)[k])}`)
      .join(' | ');
    this.logger.log(
      `Mise à jour de la licence #${id} par ${author ?? 'inconnu'} | ` +
        `${saved.name} ${saved.firstName} | ${fields}`,
    );
    return saved;
  }

  /**
   * Un non-licencié (NL) ne porte ni numéro de licence ni club — le département,
   * lui, reste obligatoire. Ni catégorie de valeur (route / CX) : elles sont
   * réglementées par une fédé ; la catégorie d'âge, elle, est conservée. Appliqué à l'entité après fusion des données
   * entrantes, donc sur la fédé EFFECTIVE : couvre la bascule FSGT → NL (qui
   * laissait sinon le numéro et le club de la fédé précédente en base, le
   * formulaire ne renvoyant pas de club et le PATCH le laissant intact), une
   * licence déjà NL qu'un PATCH tenterait de re-cluber, et la création directe.
   */
  private applyNonLicencieRule(licence: LicenceEntity): void {
    if (licence.fede !== Federation.NL) return;
    // Colonnes nullable en base mais typées `string` sur l'entité (comme leurs
    // consommateurs dans les imports) : on écrit NULL explicitement via
    // Object.assign plutôt que d'élargir le type de l'entité dans ce fix.
    Object.assign(licence, { licenceNumber: null, club: null, catev: null, catevCX: null });
  }

  async remove(id: number): Promise<void> {
    const licence = await this.findOne(id);
    const raceCount = await this.raceRepository.count({ where: { licenceId: id } });
    if (raceCount > 0) {
      throw new ConflictException(
        'Ce licencié a déjà participé à une épreuve, il ne peut être supprimé',
      );
    }
    // Les résultats peuvent être supprimés après la clôture d'un challenge :
    // l'archive, elle, reste (FK RESTRICT) et doit aussi bloquer la suppression.
    const archivedCount = await this.challengeArchiveRepository.count({ where: { licenceId: id } });
    if (archivedCount > 0) {
      throw new ConflictException(
        'Ce licencié figure dans le classement archivé d’un challenge, il ne peut être supprimé',
      );
    }
    // Un paiement HelloAsso survit à la suppression de l'engagement (historique
    // comptable, FK RESTRICT) : quel que soit son statut, il bloque la suppression.
    const paymentCount = await this.helloAssoPaymentRepository.count({ where: { licenceId: id } });
    if (paymentCount > 0) {
      throw new ConflictException(
        'Ce licencié a un paiement HelloAsso enregistré, il ne peut être supprimé',
      );
    }
    await this.licenceRepository.remove(licence);
  }
}
