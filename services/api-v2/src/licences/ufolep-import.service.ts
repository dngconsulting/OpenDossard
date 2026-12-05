import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { LicenceEntity } from './entities/licence.entity';
import { ClubEntity } from '../clubs/entities/club.entity';
import { Federation } from '../common/enums';
import { readUfolepRows, UfolepFileError } from './ufolep-file.reader';
import { UfolepImportResultDto } from './dto';
import {
  comparisonKey,
  isUfolepLicenceNumber,
  normalizeUfolepLicenceNumber,
  parseUfolepELicence,
  ufolepFileSeason,
  ufolepLicenceSeason,
  UFOLEP_CATEA_CODES,
  UFOLEP_ETAT_ACTIVE,
  UFOLEP_ETAT_EXPIREE,
  UfolepELicence,
} from './ufolep-elicence.utils';

const SAVE_CHUNK = 500;

const identityKey = (name: string, firstName: string, dept: string | undefined): string =>
  `${comparisonKey(name)}|${comparisonKey(firstName)}|${(dept ?? '').replace(/^0+/, '')}`;

const clubKey = (name: string, dept: string | undefined | null): string =>
  `${comparisonKey(name)}|${(dept ?? '').replace(/^0+/, '')}`;

/** Les licences UFOLEP et clubs UFOLEP de la base, indexés pour le rapprochement. */
type Context = {
  /** Saison en cours à la date du fichier. */
  fileSeason: number;
  result: UfolepImportResultDto;
  stamp: string;
  clubsByElicenceName: Map<string, ClubEntity>;
  unlinkedClubsByName: Map<string, ClubEntity>;
  licencesByNumber: Map<string, LicenceEntity>;
  licencesByIdentity: Map<string, LicenceEntity[]>;
  /** Licences à numéro e-licence, par identité : sert à signaler les doublons possibles. */
  homonymsByIdentity: Map<string, LicenceEntity>;
  /** Numéros portés par plusieurs licences de la base. */
  duplicateNumbers: Set<string>;
  fileNumbers: Set<string>;
  clubsToSave: Set<ClubEntity>;
  licencesToSave: LicenceEntity[];
};

@Injectable()
export class UfolepImportService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /**
   * Importe une extraction e-licence UFOLEP (xlsx ou csv, une ligne par licence).
   *
   * - Clubs : retrouvés par `elicence_name`, sinon par nom + département (le
   *   club est alors lié), sinon créés.
   * - Licences : retrouvées par numéro (à la normalisation près), sinon par
   *   nom + prénom + département si le rapprochement est unique.
   * - Saison : jamais demandée. Le fichier donne la saison en cours (sa
   *   `date_creation` la plus récente) et le statut de chaque ligne dicte la
   *   saison de la licence : « Active » → saison en cours, « Expirée » →
   *   saison précédente. Les autres statuts sont ignorés.
   * - La catégorie de valeur d'une licence existante n'est jamais écrasée
   *   (avertissement).
   */
  async importFromFile(buffer: Buffer, author?: string): Promise<UfolepImportResultDto> {
    const { elicences, fileSeason } = this.readELicences(buffer);
    const result: UfolepImportResultDto = {
      saison: String(fileSeason),
      summary: {
        total: elicences.length,
        created: 0,
        updated: 0,
        unchanged: 0,
        skipped: 0,
        clubsLinked: 0,
        clubsCreated: 0,
      },
      details: {
        created: [],
        updated: [],
        warnings: [],
        skipped: [],
        clubsLinked: [],
        clubsCreated: [],
      },
    };
    const accepted = this.filterELicences(elicences, result);

    // Une seule transaction : en cas d'erreur, rien n'est enregistré.
    await this.dataSource.transaction(async manager => {
      const context = await this.buildContext(manager, accepted, author, fileSeason, result);
      for (const elicence of accepted) {
        this.importELicence(elicence, context);
      }
      await manager.save([...context.clubsToSave], { chunk: SAVE_CHUNK });
      await manager.save(context.licencesToSave, { chunk: SAVE_CHUNK });
    });
    return result;
  }

  private readELicences(buffer: Buffer): { elicences: UfolepELicence[]; fileSeason: number } {
    try {
      const rows = readUfolepRows(buffer);
      return { elicences: rows.map(parseUfolepELicence), fileSeason: ufolepFileSeason(rows) };
    } catch (error) {
      if (error instanceof UfolepFileError) throw new BadRequestException(error.message);
      throw error;
    }
  }

  /** Écarte les licences non importables et ne garde qu'une licence par numéro. */
  private filterELicences(
    elicences: UfolepELicence[],
    result: UfolepImportResultDto,
  ): UfolepELicence[] {
    const acceptedEtats = new Set([UFOLEP_ETAT_ACTIVE, UFOLEP_ETAT_EXPIREE]);

    const seen = new Set<string>();
    const accepted: UfolepELicence[] = [];
    const skip = (elicence: UfolepELicence, reason: string) => {
      result.summary.skipped++;
      result.details.skipped.push({
        rider: `${elicence.firstName || '?'} ${elicence.name || '?'} (${elicence.licenceNumber || '?'})`,
        reason,
      });
    };

    for (const elicence of elicences) {
      if (!acceptedEtats.has(elicence.etat))
        skip(elicence, `Licence au statut « ${elicence.etat} »`);
      else if (!elicence.elicenceType) skip(elicence, 'Type de licence inconnu');
      else if (!isUfolepLicenceNumber(elicence.licenceNumber)) skip(elicence, 'Numéro hors format');
      else if (!elicence.name || !elicence.firstName) skip(elicence, 'Nom ou prénom manquant');
      else if (!elicence.clubName) skip(elicence, 'Club manquant');
      else if (seen.has(elicence.licenceNumber)) skip(elicence, 'Numéro en double dans le fichier');
      else {
        seen.add(elicence.licenceNumber);
        accepted.push(elicence);
      }
    }
    return accepted;
  }

  private async buildContext(
    manager: EntityManager,
    elicences: UfolepELicence[],
    author: string | undefined,
    fileSeason: number,
    result: UfolepImportResultDto,
  ): Promise<Context> {
    const clubs = await manager.find(ClubEntity, { where: { fede: Federation.UFOLEP } });
    const clubsByElicenceName = new Map<string, ClubEntity>();
    const unlinkedClubsByName = new Map<string, ClubEntity>();
    for (const club of clubs) {
      if (club.elicenceName) clubsByElicenceName.set(club.elicenceName, club);
      else unlinkedClubsByName.set(clubKey(club.longName, club.dept), club);
    }

    const fileNumbers = new Set(elicences.map(elicence => elicence.licenceNumber));
    const licences = await manager.find(LicenceEntity, { where: { fede: Federation.UFOLEP } });
    const licencesByNumber = new Map<string, LicenceEntity>();
    const licencesByIdentity = new Map<string, LicenceEntity[]>();
    const homonymsByIdentity = new Map<string, LicenceEntity>();
    const duplicateNumbers = new Set<string>();
    for (const licence of licences) {
      const number =
        normalizeUfolepLicenceNumber(licence.licenceNumber) ?? licence.licenceNumber?.trim();
      if (number) {
        // Deux licences de la base au même numéro (à la normalisation près) :
        // celle qui porte déjà le numéro exact l'emporte, l'autre est signalée.
        const other = licencesByNumber.get(number);
        const winner = other && other.licenceNumber === number ? other : licence;
        if (other) duplicateNumbers.add(number);
        if (!other || licence.licenceNumber === number) licencesByNumber.set(number, winner);
      }
      const key = identityKey(licence.name ?? '', licence.firstName ?? '', licence.dept);
      if (isUfolepLicenceNumber(licence.licenceNumber ?? '')) {
        // Numéro déjà attribué par l'e-licence : le numéro fait foi, jamais de
        // rapprochement par identité (un même coureur peut avoir deux numéros).
        homonymsByIdentity.set(key, licence);
      } else if (!number || !fileNumbers.has(number)) {
        // Numéro saisi à la main et absent du fichier : candidat au
        // rapprochement par nom + prénom + département.
        licencesByIdentity.set(key, [...(licencesByIdentity.get(key) ?? []), licence]);
      }
    }

    return {
      fileSeason,
      result,
      stamp: author ? `${author}/ImportUFOLEP` : 'ImportUFOLEP',
      clubsByElicenceName,
      unlinkedClubsByName,
      licencesByNumber,
      licencesByIdentity,
      homonymsByIdentity,
      duplicateNumbers,
      fileNumbers,
      clubsToSave: new Set(),
      licencesToSave: [],
    };
  }

  private resolveClub(elicence: UfolepELicence, context: Context): ClubEntity {
    const known = context.clubsByElicenceName.get(elicence.clubRaw);
    if (known) return known;

    // Le code club commence par le département sur 3 chiffres.
    const codeDept = elicence.clubRaw.match(/^(\d{3})\d{6}\b/)?.[1];
    const dept = codeDept ? String(Number(codeDept)).padStart(2, '0') : elicence.dept;
    const key = clubKey(elicence.clubName, dept);

    let club = context.unlinkedClubsByName.get(key);
    const detail = { club: club?.longName ?? elicence.clubName, elicenceName: elicence.clubRaw };
    if (club) {
      context.unlinkedClubsByName.delete(key);
      context.result.summary.clubsLinked++;
      context.result.details.clubsLinked.push(detail);
    } else {
      club = new ClubEntity();
      club.longName = elicence.clubName;
      club.dept = dept as string;
      club.fede = Federation.UFOLEP;
      context.result.summary.clubsCreated++;
      context.result.details.clubsCreated.push(detail);
    }
    club.elicenceName = elicence.clubRaw;
    club.author = context.stamp;
    club.lastChanged = new Date();
    context.clubsByElicenceName.set(elicence.clubRaw, club);
    context.clubsToSave.add(club);
    return club;
  }

  private findExisting(elicence: UfolepELicence, context: Context): LicenceEntity | undefined {
    const byNumber = context.licencesByNumber.get(elicence.licenceNumber);
    if (byNumber) {
      if (context.duplicateNumbers.has(elicence.licenceNumber)) {
        this.warn(
          byNumber,
          'Plusieurs licences OD portent ce numéro : doublon à fusionner',
          context,
        );
      }
      return byNumber;
    }
    const key = identityKey(elicence.name, elicence.firstName, elicence.dept);
    const candidates = context.licencesByIdentity.get(key) ?? [];
    if (candidates.length !== 1) return undefined;
    // Une licence ne sert qu'une fois : on la retire des candidats.
    context.licencesByIdentity.delete(key);
    return candidates[0];
  }

  private importELicence(elicence: UfolepELicence, context: Context): void {
    const club = this.resolveClub(elicence, context);
    const existing = this.findExisting(elicence, context);
    if (existing) this.updateLicence(existing, elicence, club, context);
    else this.createLicence(elicence, club, context);
  }

  private warn(licence: LicenceEntity, message: string, context: Context): void {
    context.result.details.warnings.push({
      licenceNumber: licence.licenceNumber,
      name: licence.name,
      firstName: licence.firstName,
      message,
    });
  }

  private updateLicence(
    existing: LicenceEntity,
    elicence: UfolepELicence,
    club: ClubEntity,
    context: Context,
  ): void {
    const changes: string[] = [];
    const set = <K extends keyof LicenceEntity>(
      field: K,
      label: string,
      value: LicenceEntity[K] | undefined,
    ) => {
      if (value === undefined || value === null || value === '') return;
      if ((existing[field] ?? '') === value) return;
      changes.push(`${label}: ${String(existing[field] ?? '') || '∅'} → ${String(value)}`);
      existing[field] = value;
    };

    // Même numéro mais nom ET prénom différents : ce n'est pas le même coureur,
    // on ne touche à rien. Un seul des deux diffère : on garde l'identité d'OD
    // et on signale l'écart.
    const sameName = comparisonKey(existing.name) === comparisonKey(elicence.name);
    const sameFirstName = comparisonKey(existing.firstName) === comparisonKey(elicence.firstName);
    if (!sameName || !sameFirstName) {
      this.warn(
        existing,
        `Identité OD ≠ e-licence « ${elicence.name} ${elicence.firstName} » (${elicence.licenceNumber})` +
          (sameName || sameFirstName ? '' : ' : licence non mise à jour'),
        context,
      );
      if (!sameName && !sameFirstName) {
        context.result.summary.unchanged++;
        return;
      }
    }

    set('licenceNumber', 'n°', elicence.licenceNumber);
    if (!existing.gender) set('gender', 'genre', elicence.gender);
    else if (elicence.gender && existing.gender !== elicence.gender) {
      this.warn(
        existing,
        `Genre OD « ${existing.gender} » ≠ e-licence « ${elicence.gender} »`,
        context,
      );
    }
    if (!existing.birthYear) set('birthYear', 'année naiss.', elicence.birthYear);

    // Le statut dicte la saison, sans autre condition.
    set('saison', 'saison', ufolepLicenceSeason(elicence.etat, context.fileSeason));
    set('club', 'club', club.longName);
    set('dept', 'dept', elicence.dept);
    if (elicence.catea) {
      set('catea', 'catéA', elicence.catea);
    } else if (!UFOLEP_CATEA_CODES.has(existing.catea)) {
      set('catea', 'catéA', 'NC');
      this.warn(existing, `Catégorie d'âge « ${elicence.cateaLabel} » hors matrice : NC`, context);
    }

    // Catégorie de valeur : jamais écrasée sur une licence existante.
    const catevField = elicence.elicenceType === 'CX' ? 'catevCX' : 'catev';
    const catevLabel = elicence.elicenceType === 'CX' ? 'CX' : 'Route';
    if (elicence.catev) {
      if (!existing[catevField]) set(catevField, catevField, elicence.catev);
      else if (existing[catevField] !== elicence.catev) {
        this.warn(
          existing,
          `Catégorie ${catevLabel} OD « ${existing[catevField]} » ≠ e-licence « ${elicence.catev} »`,
          context,
        );
      }
    }

    if (changes.length === 0) {
      context.result.summary.unchanged++;
      return;
    }
    existing.lastChanged = new Date();
    existing.author = context.stamp;
    context.licencesToSave.push(existing);
    context.result.summary.updated++;
    context.result.details.updated.push({
      licenceNumber: existing.licenceNumber,
      name: existing.name,
      firstName: existing.firstName,
      changes,
    });
  }

  private createLicence(elicence: UfolepELicence, club: ClubEntity, context: Context): void {
    if (!elicence.gender) {
      context.result.summary.skipped++;
      context.result.details.skipped.push({
        rider: `${elicence.firstName} ${elicence.name} (${elicence.licenceNumber})`,
        reason: 'Sexe manquant',
      });
      return;
    }
    const licence = new LicenceEntity();
    licence.licenceNumber = elicence.licenceNumber;
    licence.name = elicence.name;
    licence.firstName = elicence.firstName;
    licence.gender = elicence.gender;
    licence.club = club.longName;
    if (elicence.dept) licence.dept = elicence.dept;
    if (elicence.birthYear) licence.birthYear = elicence.birthYear;
    licence.catea = elicence.catea ?? 'NC';
    if (elicence.catev)
      licence[elicence.elicenceType === 'CX' ? 'catevCX' : 'catev'] = elicence.catev;
    licence.fede = Federation.UFOLEP;
    licence.saison = ufolepLicenceSeason(elicence.etat, context.fileSeason);
    licence.lastChanged = new Date();
    licence.author = context.stamp;

    if (!elicence.catea) {
      this.warn(licence, `Catégorie d'âge « ${elicence.cateaLabel} » hors matrice : NC`, context);
    }
    const key = identityKey(elicence.name, elicence.firstName, elicence.dept);
    const homonym = context.homonymsByIdentity.get(key);
    if (homonym) {
      this.warn(
        licence,
        `Doublon possible : même nom, prénom et département que la licence ${homonym.licenceNumber}`,
        context,
      );
    } else {
      context.homonymsByIdentity.set(key, licence);
    }
    context.licencesToSave.push(licence);
    context.result.summary.created++;
    context.result.details.created.push({
      licenceNumber: licence.licenceNumber,
      name: licence.name,
      firstName: licence.firstName,
      club: licence.club,
    });
  }
}
