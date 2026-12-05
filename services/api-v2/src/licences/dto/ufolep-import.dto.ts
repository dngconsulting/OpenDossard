import {
  ImportCreatedDetailDto,
  ImportSkippedDto,
  ImportUpdatedDetailDto,
  ImportWarningDto,
} from './import-result.dto';

export class UfolepClubLinkedDto {
  club: string;
  elicenceName: string;
}

export class UfolepImportResultDto {
  /** Saison en cours à la date du fichier : celle des licences « Active ». */
  saison: string;
  summary: {
    total: number;
    created: number;
    updated: number;
    unchanged: number;
    skipped: number;
    clubsLinked: number;
    clubsCreated: number;
  };
  details: {
    created: ImportCreatedDetailDto[];
    updated: ImportUpdatedDetailDto[];
    warnings: ImportWarningDto[];
    skipped: ImportSkippedDto[];
    clubsLinked: UfolepClubLinkedDto[];
    clubsCreated: UfolepClubLinkedDto[];
  };
}
