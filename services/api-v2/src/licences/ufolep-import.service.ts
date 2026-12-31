import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { LicenceEntity } from './entities/licence.entity';
import { ClubEntity } from '../clubs/entities/club.entity';
import { Federation } from '../common/enums';
import { readUfolepRows, UfolepFileError } from './ufolep-file.reader';
import { ImportResultDto } from './dto';
import {
  buildImportReportCsv,
  describeChange,
  FIELD_LABEL,
  IMPORT_RESULT,
  ImportReportRow,
  joinDetails,
  summarizeImportReport,
} from './import-report';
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

/** Fin du champ `author` d'une licence ou d'un club écrit par cet import. */
const IMPORT_STAMP = 'ImportUFOLEP';

/** Champs d'une licence que l'import peut modifier (tous des chaînes). */
type ChangedField = keyof typeof FIELD_LABEL;

/** Avertissement quand le libellé de catégorie d'âge du fichier n'a pas de code OD. */
const NO_CATEA_MATCH = "Aucune correspondance de catégorie d'âge : NC";

const identityKey = (name: string, firstName: string, dept: string | undefined): string =>
  `${comparisonKey(name)}|${comparisonKey(firstName)}|${(dept ?? '').replace(/^0+/, '')}`;

const clubKey = (name: string, dept: string | undefined | null): string =>
  `${comparisonKey(name)}|${(dept ?? '').replace(/^0+/, '')}`;

/** Les licences UFOLEP et clubs UFOLEP de la base, indexés pour le rapprochement. */
type Context = {
  /** Saison en cours à la date du fichier. */
  fileSeason: number;
  /** Clubs créés ou liés, ajoutés au rapport. */
  clubRows: ImportReportRow[];
  stamp: string;
  clubsByElicenceName: Map<string, ClubEntity>;
  unlinkedClubsByName: Map<string, ClubEntity>;
  licencesByNumber: Map<string, LicenceEntity>;
  /**
   * Licences par nom + prénom + département. Le numéro est la seule clé de
   * rapprochement : cet index ne sert qu'à signaler les doublons possibles.
   */
  licencesByIdentity: Map<string, LicenceEntity[]>;
  /** Numéros portés par plusieurs licences de la base. */
  duplicateNumbers: Set<string>;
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
   * - Licences : retrouvées par leur numéro uniquement (à la normalisation
   *   près). Une licence existante prend toujours les valeurs du fichier quand
   *   elles diffèrent. Un même nom + prénom + département sous un autre numéro
   *   est signalé comme doublon possible, jamais fusionné.
   * - Saison : jamais demandée. Le fichier donne la saison en cours (sa
   *   `date_creation` la plus récente) et le statut de chaque ligne dicte la
   *   saison de la licence : « Active » → saison en cours, « Expirée » →
   *   saison précédente. Les autres statuts sont ignorés.
   * - Exception : la catégorie de valeur d'une licence existante n'est
   *   renseignée que si elle est vide, jamais écrasée (avertissement).
   */
  async importFromFile(buffer: Buffer, author?: string): Promise<ImportResultDto> {
    const { elicences, fileSeason } = this.readELicences(buffer);
    // Une ligne de rapport par ligne du fichier.
    const rows: ImportReportRow[] = [];
    const accepted = this.filterELicences(elicences, rows);
    let clubRows: ImportReportRow[] = [];

    // Une seule transaction : en cas d'erreur, rien n'est enregistré.
    await this.dataSource.transaction(async manager => {
      const context = await this.buildContext(manager, author, fileSeason);
      for (const elicence of accepted) {
        rows.push(this.importELicence(elicence, context));
      }
      this.nameSkippedClubs(rows, elicences, context);
      await manager.save([...context.clubsToSave], { chunk: SAVE_CHUNK });
      await manager.save(context.licencesToSave, { chunk: SAVE_CHUNK });
      clubRows = context.clubRows;
    });

    const report = [...rows, ...clubRows];
    return {
      saison: String(fileSeason),
      summary: summarizeImportReport(report),
      report: buildImportReportCsv(report),
    };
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

  /**
   * Écarte les licences non importables (une ligne « ignorée » au rapport) et
   * ne garde qu'une licence par numéro.
   */
  private filterELicences(elicences: UfolepELicence[], rows: ImportReportRow[]): UfolepELicence[] {
    const acceptedEtats = new Set([UFOLEP_ETAT_ACTIVE, UFOLEP_ETAT_EXPIREE]);

    const seen = new Set<string>();
    const accepted: UfolepELicence[] = [];
    const skip = (elicence: UfolepELicence, reason: string) => {
      rows.push({ ...this.reportRow(elicence), result: IMPORT_RESULT.skipped, detail: reason });
    };

    for (const elicence of elicences) {
      if (!acceptedEtats.has(elicence.etat)) {
        skip(elicence, `Licence au statut « ${elicence.etat} »`);
      } else if (!elicence.elicenceType) skip(elicence, 'Type de licence inconnu');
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

  /** Ligne de rapport d'une licence du fichier, avant de connaître son résultat. */
  private reportRow(elicence: UfolepELicence): ImportReportRow {
    return {
      line: elicence.line,
      result: IMPORT_RESULT.unchanged,
      licenceNumber: elicence.licenceNumber,
      name: elicence.name,
      firstName: elicence.firstName,
      club: elicence.clubName,
      clubDept: elicence.clubDept,
      warnings: [],
    };
  }

  private async buildContext(
    manager: EntityManager,
    author: string | undefined,
    fileSeason: number,
  ): Promise<Context> {
    const clubs = await manager.find(ClubEntity, { where: { fede: Federation.UFOLEP } });
    const clubsByElicenceName = new Map<string, ClubEntity>();
    const unlinkedClubsByName = new Map<string, ClubEntity>();
    for (const club of clubs) {
      if (club.elicenceName) clubsByElicenceName.set(club.elicenceName, club);
      else unlinkedClubsByName.set(clubKey(club.longName, club.dept), club);
    }

    const licences = await manager.find(LicenceEntity, { where: { fede: Federation.UFOLEP } });
    const licencesByNumber = new Map<string, LicenceEntity>();
    const licencesByIdentity = new Map<string, LicenceEntity[]>();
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
      licencesByIdentity.set(key, [...(licencesByIdentity.get(key) ?? []), licence]);
    }

    return {
      fileSeason,
      clubRows: [],
      stamp: author ? `${author}/${IMPORT_STAMP}` : IMPORT_STAMP,
      clubsByElicenceName,
      unlinkedClubsByName,
      licencesByNumber,
      licencesByIdentity,
      duplicateNumbers,
      clubsToSave: new Set(),
      licencesToSave: [],
    };
  }

  private resolveClub(elicence: UfolepELicence, context: Context): ClubEntity {
    const known = context.clubsByElicenceName.get(elicence.clubRaw);
    if (known) return known;

    const key = clubKey(elicence.clubName, elicence.clubDept);

    let club = context.unlinkedClubsByName.get(key);
    const linked = !!club;
    if (club) {
      context.unlinkedClubsByName.delete(key);
    } else {
      club = new ClubEntity();
      club.longName = elicence.clubName;
      club.dept = elicence.clubDept as string;
      club.fede = Federation.UFOLEP;
    }
    context.clubRows.push({
      result: linked ? IMPORT_RESULT.clubLinked : IMPORT_RESULT.clubCreated,
      club: club.longName,
      clubDept: club.dept,
      detail: elicence.clubRaw,
      warnings: [],
    });
    club.elicenceName = elicence.clubRaw;
    club.author = context.stamp;
    club.lastChanged = new Date();
    context.clubsByElicenceName.set(elicence.clubRaw, club);
    context.clubsToSave.add(club);
    return club;
  }

  /**
   * Les lignes ignorées portent le nom de club du fichier : on leur donne celui
   * d'OD quand le club existe, pour que le rapport garde un bloc par club.
   * Rien n'est lié ni créé.
   */
  private nameSkippedClubs(
    rows: ImportReportRow[],
    elicences: UfolepELicence[],
    context: Context,
  ): void {
    const elicenceByLine = new Map(elicences.map(elicence => [elicence.line, elicence]));
    for (const row of rows) {
      const elicence = row.line === undefined ? undefined : elicenceByLine.get(row.line);
      if (!elicence || row.result !== IMPORT_RESULT.skipped) continue;
      const club =
        context.clubsByElicenceName.get(elicence.clubRaw) ??
        context.unlinkedClubsByName.get(clubKey(elicence.clubName, elicence.clubDept));
      if (!club) continue;
      row.club = club.longName;
      row.clubDept = club.dept || row.clubDept;
    }
  }

  /** Le numéro de licence est la seule clé de rapprochement. */
  private findExisting(
    elicence: UfolepELicence,
    row: ImportReportRow,
    context: Context,
  ): LicenceEntity | undefined {
    const existing = context.licencesByNumber.get(elicence.licenceNumber);
    if (existing && context.duplicateNumbers.has(elicence.licenceNumber)) {
      row.warnings.push('Plusieurs licences OD portent ce numéro : doublon à fusionner');
    }
    return existing;
  }

  /**
   * Signale un doublon possible : une autre licence porte le même nom, le même
   * prénom et le même département sous un autre numéro. Rien n'est fusionné.
   */
  private flagDuplicate(
    licence: LicenceEntity,
    elicence: UfolepELicence,
    row: ImportReportRow,
    context: Context,
  ): void {
    const key = identityKey(elicence.name, elicence.firstName, elicence.dept);
    const sameIdentity = context.licencesByIdentity.get(key) ?? [];
    const others = sameIdentity.filter(other => other !== licence);
    if (others.length > 0) {
      const numbers = others.map(other => other.licenceNumber || 'sans numéro').join(', ');
      row.warnings.push(
        `Doublon possible : même nom, prénom et département que la licence ${numbers}`,
      );
    }
    if (others.length === sameIdentity.length) {
      context.licencesByIdentity.set(key, [...sameIdentity, licence]);
    }
  }

  private importELicence(elicence: UfolepELicence, context: Context): ImportReportRow {
    const row = this.reportRow(elicence);
    const club = this.resolveClub(elicence, context);
    row.club = club.longName;
    row.clubDept = club.dept || elicence.clubDept;
    const existing = this.findExisting(elicence, row, context);
    if (existing) this.updateLicence(existing, elicence, club, row, context);
    else this.createLicence(elicence, club, row, context);
    return row;
  }

  private updateLicence(
    existing: LicenceEntity,
    elicence: UfolepELicence,
    club: ClubEntity,
    row: ImportReportRow,
    context: Context,
  ): void {
    const changes: string[] = [];
    const set = (field: ChangedField, value: string | undefined) => {
      if (!value || (existing[field] ?? '') === value) return;
      changes.push(describeChange(field, existing[field], value));
      existing[field] = value;
    };

    // L'import prend toujours les valeurs du fichier dès qu'elles diffèrent
    // (une valeur vide dans le fichier n'efface rien). Seule exception : la
    // catégorie de valeur, plus bas.
    const sameIdentity =
      comparisonKey(existing.name) === comparisonKey(elicence.name) &&
      comparisonKey(existing.firstName) === comparisonKey(elicence.firstName);
    if (!sameIdentity) {
      row.warnings.push(
        `Identité OD « ${existing.name} ${existing.firstName} » remplacée par celle du fichier`,
      );
    }
    set('licenceNumber', elicence.licenceNumber);
    set('name', elicence.name);
    set('firstName', elicence.firstName);
    set('gender', elicence.gender);
    set('birthYear', elicence.birthYear);

    // Le statut dicte la saison, sans autre condition.
    set('saison', ufolepLicenceSeason(elicence.etat, context.fileSeason));
    set('club', club.longName);
    set('dept', elicence.dept);
    if (elicence.catea) {
      set('catea', elicence.catea);
    } else if (!UFOLEP_CATEA_CODES.has(existing.catea)) {
      set('catea', 'NC');
      row.warnings.push(NO_CATEA_MATCH);
    }

    // Catégorie de valeur : renseignée seulement si elle est vide, jamais écrasée.
    const catevField = elicence.elicenceType === 'CX' ? 'catevCX' : 'catev';
    if (elicence.catev) {
      if (!existing[catevField]) set(catevField, elicence.catev);
      else if (existing[catevField] !== elicence.catev) {
        row.warnings.push(
          `${FIELD_LABEL[catevField]} OD « ${existing[catevField]} » ≠ e-licence « ${elicence.catev} »`,
        );
      }
    }

    this.flagDuplicate(existing, elicence, row, context);

    if (changes.length === 0) return;
    existing.lastChanged = new Date();
    existing.author = context.stamp;
    context.licencesToSave.push(existing);
    row.result = IMPORT_RESULT.updated;
    row.detail = joinDetails(changes);
  }

  private createLicence(
    elicence: UfolepELicence,
    club: ClubEntity,
    row: ImportReportRow,
    context: Context,
  ): void {
    if (!elicence.gender) {
      row.result = IMPORT_RESULT.skipped;
      row.detail = 'Sexe manquant';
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
    if (elicence.catev) {
      licence[elicence.elicenceType === 'CX' ? 'catevCX' : 'catev'] = elicence.catev;
    }
    licence.fede = Federation.UFOLEP;
    licence.saison = ufolepLicenceSeason(elicence.etat, context.fileSeason);
    licence.lastChanged = new Date();
    licence.author = context.stamp;

    if (!elicence.catea) {
      row.warnings.push(NO_CATEA_MATCH);
    }
    this.flagDuplicate(licence, elicence, row, context);
    context.licencesToSave.push(licence);
    row.result = IMPORT_RESULT.created;
  }
}
