import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { LicenceEntity } from './entities/licence.entity';
import { ClubEntity } from '../clubs/entities/club.entity';
import { ImportResultDto } from './dto';
import { decodeCsvBuffer } from './csv-decoder';
import {
  computeCateaFromBirthYear,
  extractBirthYear,
  formatDepartement,
  parseElicenceCsv,
} from './fsgt-elicence.utils';
import {
  buildImportReportCsv,
  describeChange,
  IMPORT_RESULT,
  ImportReportRow,
  joinDetails,
  summarizeImportReport,
} from './import-report';
import { Federation } from '../common/enums';

type FsgtELicence = ReturnType<typeof parseElicenceCsv>[number];

@Injectable()
export class FsgtImportService {
  constructor(
    @InjectRepository(LicenceEntity)
    private readonly licenceRepository: Repository<LicenceEntity>,
    @InjectRepository(ClubEntity)
    private readonly clubRepository: Repository<ClubEntity>,
  ) {}

  /**
   * Importe les licences FSGT depuis un export CSV e-licence (Exalto)
   */
  async importFromCsv(fileContent: Buffer, author?: string): Promise<ImportResultDto> {
    let elicences: FsgtELicence[];
    try {
      elicences = parseElicenceCsv(decodeCsvBuffer(fileContent).text);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new BadRequestException(`Erreur de parsing CSV : ${message}`);
    }

    // Pre-load ALL clubs and build a Map by elicenceName
    const allClubs = await this.clubRepository.find();
    const clubByElicenceName = new Map<string, ClubEntity>();
    for (const club of allClubs) {
      if (club.elicenceName) {
        clubByElicenceName.set(club.elicenceName, club);
      }
    }

    // Pre-load existing licences by licence number (FSGT only)
    const licenceNumbers = elicences
      .map(elicence => elicence.licenceNumber)
      .filter((num): num is string => !!num);
    const uniqueNumbers = [...new Set(licenceNumbers)];

    const licenceByNumber = new Map<string, LicenceEntity>();
    if (uniqueNumbers.length > 0) {
      // Batch fetch in chunks to avoid query parameter limits
      const chunkSize = 500;
      for (let i = 0; i < uniqueNumbers.length; i += chunkSize) {
        const chunk = uniqueNumbers.slice(i, i + chunkSize);
        const licences = await this.licenceRepository.find({
          where: { licenceNumber: In(chunk), fede: Federation.FSGT },
        });
        for (const licence of licences) {
          if (licence.licenceNumber) {
            licenceByNumber.set(licence.licenceNumber, licence);
          }
        }
      }
    }

    // Une ligne de rapport par ligne du fichier (la ligne 1 est l'en-tête).
    const rows: ImportReportRow[] = [];
    for (const [index, elicence] of elicences.entries()) {
      const knownClub = clubByElicenceName.get(elicence.elicenceClubName ?? '');
      const row: ImportReportRow = {
        line: index + 2,
        result: IMPORT_RESULT.unchanged,
        licenceNumber: elicence.licenceNumber,
        name: elicence.name,
        firstName: elicence.firstName,
        // Le nom OD dès que le club est connu : le rapport est groupé par club.
        club: knownClub?.longName ?? elicence.elicenceClubName,
        // Club inconnu d'OD : le comité départemental du fichier.
        clubDept: knownClub?.dept || (elicence.dept && formatDepartement(elicence.dept)),
        warnings: [],
      };
      rows.push(row);

      if (
        !elicence.licenceNumber ||
        !elicence.firstName ||
        !elicence.name ||
        !elicence.gender ||
        !elicence.elicenceClubName ||
        !elicence.saison
      ) {
        row.result = IMPORT_RESULT.skipped;
        row.detail =
          'Champs obligatoires manquants (numéro, prénom, nom, genre, club elicence ou saison)';
        continue;
      }

      // 1. Search by licence number from pre-loaded Map
      let existing = licenceByNumber.get(elicence.licenceNumber) || null;

      // 2. Fallback: search by birthYear + name + firstName (rare case, still requires DB query)
      if (!existing && elicence.birthDay) {
        const birthYear = extractBirthYear(elicence.birthDay);
        existing = await this.licenceRepository
          .createQueryBuilder('l')
          .where(
            "REPLACE(LOWER(unaccent(l.firstName)), '-', ' ') = LOWER(:firstName) AND l.name = :name AND l.birthYear = :birthYear AND l.fede = 'FSGT'",
            {
              firstName: elicence.firstName
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
                .replace(/-/g, ' ')
                .toLowerCase(),
              name: elicence.name,
              birthYear,
            },
          )
          .getOne();
      }

      if (existing) {
        await this.updateExistingLicence(existing, elicence, row, author, clubByElicenceName);
        // Club du fichier inconnu d'OD : la licence garde son club, le rapport
        // porte le département de celui-ci (sauf clubs homonymes, indécidable).
        if (!knownClub) {
          const sameName = allClubs.filter(
            club => club.fede === Federation.FSGT && club.longName === row.club,
          );
          if (sameName.length === 1) row.clubDept = sameName[0].dept || row.clubDept;
        }
      } else {
        await this.createNewLicence(elicence, row, author, clubByElicenceName);
      }
    }

    return {
      summary: summarizeImportReport(rows),
      report: buildImportReportCsv(rows),
    };
  }

  private async updateExistingLicence(
    existing: LicenceEntity,
    elicence: FsgtELicence,
    row: ImportReportRow,
    author: string | undefined,
    clubByElicenceName: Map<string, ClubEntity>,
  ): Promise<void> {
    const changes: string[] = [];

    // Club
    if (elicence.elicenceClubName) {
      const club = clubByElicenceName.get(elicence.elicenceClubName) ?? null;
      if (club && club.longName && existing.club !== club.longName) {
        changes.push(describeChange('club', existing.club, club.longName));
        existing.club = club.longName;
      }
    }
    // Licence number
    if (elicence.licenceNumber && existing.licenceNumber !== elicence.licenceNumber) {
      changes.push(describeChange('licenceNumber', existing.licenceNumber, elicence.licenceNumber));
      existing.licenceNumber = elicence.licenceNumber;
    }
    // FirstName
    if (elicence.firstName && existing.firstName?.trim() !== elicence.firstName) {
      changes.push(describeChange('firstName', existing.firstName, elicence.firstName));
      existing.firstName = elicence.firstName;
    }
    // Name
    if (elicence.name && existing.name?.trim() !== elicence.name) {
      changes.push(describeChange('name', existing.name, elicence.name));
      existing.name = elicence.name;
    }
    // Saison
    if (elicence.saison && existing.saison?.trim() !== elicence.saison) {
      changes.push(describeChange('saison', existing.saison, elicence.saison));
      existing.saison = elicence.saison;
    }
    // Catev Route — warn if conflict, set if empty
    if (elicence.catev) {
      if (!existing.catev) {
        changes.push(describeChange('catev', existing.catev, elicence.catev));
        existing.catev = elicence.catev;
      } else if (existing.catev !== elicence.catev) {
        row.warnings.push(
          `Catégorie route OD « ${existing.catev} » ≠ e-licence « ${elicence.catev} »`,
        );
      }
    }
    // Catev CX
    if (elicence.catevCX) {
      if (!existing.catevCX) {
        changes.push(describeChange('catevCX', existing.catevCX, elicence.catevCX));
        existing.catevCX = elicence.catevCX;
      } else if (existing.catevCX !== elicence.catevCX) {
        row.warnings.push(
          `Catégorie cyclocross OD « ${existing.catevCX} » ≠ e-licence « ${elicence.catevCX} »`,
        );
      }
    }
    // Catea (from birthYear + gender)
    if (elicence.birthDay && elicence.gender) {
      const birthYear = extractBirthYear(elicence.birthDay);
      const catea = computeCateaFromBirthYear(birthYear, elicence.gender, elicence.saison);
      if (catea && catea !== existing.catea) {
        changes.push(describeChange('catea', existing.catea, catea));
        existing.catea = catea;
      }
    }
    // BirthYear
    if (elicence.birthDay) {
      const birthYear = extractBirthYear(elicence.birthDay);
      if (birthYear !== existing.birthYear) {
        changes.push(describeChange('birthYear', existing.birthYear, birthYear));
        existing.birthYear = birthYear;
      }
    }
    // Dept
    if (elicence.dept) {
      const formatted = formatDepartement(elicence.dept);
      if (formatted !== existing.dept) {
        changes.push(describeChange('dept', existing.dept, formatted));
        existing.dept = formatted;
      }
    }

    // Le rapport porte l'identité et le club de la licence telle qu'enregistrée.
    row.licenceNumber = existing.licenceNumber;
    row.name = existing.name;
    row.firstName = existing.firstName;
    row.club = existing.club;

    if (changes.length === 0) return;
    existing.lastChanged = new Date();
    existing.author = author ? `${author}/ImportCSV` : 'ImportCSV';
    await this.licenceRepository.save(existing);
    row.result = IMPORT_RESULT.updated;
    row.detail = joinDetails(changes);
  }

  private async createNewLicence(
    elicence: FsgtELicence,
    row: ImportReportRow,
    author: string | undefined,
    clubByElicenceName: Map<string, ClubEntity>,
  ): Promise<void> {
    const club =
      (elicence.elicenceClubName && clubByElicenceName.get(elicence.elicenceClubName)) || null;
    if (!club) {
      row.result = IMPORT_RESULT.skipped;
      row.detail = `Club "${elicence.elicenceClubName}" introuvable`;
      return;
    }

    const birthYear = elicence.birthDay ? extractBirthYear(elicence.birthDay) : undefined;
    const catea =
      birthYear && elicence.gender
        ? computeCateaFromBirthYear(birthYear, elicence.gender, elicence.saison) || 'NC'
        : 'NC';

    const newLicence = this.licenceRepository.create({
      licenceNumber: elicence.licenceNumber,
      firstName: elicence.firstName,
      name: elicence.name,
      gender: elicence.gender,
      club: club.longName,
      dept: elicence.dept ? formatDepartement(elicence.dept) : undefined,
      birthYear,
      catea,
      catev: elicence.catev || undefined,
      catevCX: elicence.catevCX || undefined,
      fede: Federation.FSGT,
      saison: elicence.saison,
      lastChanged: new Date(),
      author: author ? `${author}/ImportCSV` : 'ImportCSV',
    });

    await this.licenceRepository.save(newLicence);
    row.result = IMPORT_RESULT.created;
    row.club = newLicence.club;
  }
}
