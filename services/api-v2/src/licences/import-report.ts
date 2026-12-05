/**
 * Rapport d'un import de licences (FSGT ou UFOLEP) : une ligne par ligne du
 * fichier importé, puis une ligne par club créé ou lié. Il est renvoyé en CSV
 * plutôt qu'en listes JSON, pour ne pas faire afficher des milliers de lignes
 * au navigateur.
 */
export const IMPORT_RESULT = {
  created: 'créée',
  updated: 'mise à jour',
  unchanged: 'inchangée',
  skipped: 'ignorée',
  clubCreated: 'club créé',
  clubLinked: 'club lié',
} as const;

export type ImportResultLabel = (typeof IMPORT_RESULT)[keyof typeof IMPORT_RESULT];

export type ImportReportRow = {
  /** Numéro de la ligne dans le fichier importé (absent pour une ligne club). */
  line?: number;
  result: ImportResultLabel;
  licenceNumber?: string | null;
  name?: string | null;
  firstName?: string | null;
  club?: string | null;
  /** Changements appliqués, ou motif d'une ligne ignorée. */
  detail?: string;
  warnings: string[];
};

export type ImportSummary = {
  total: number;
  created: number;
  updated: number;
  unchanged: number;
  skipped: number;
  clubsLinked: number;
  clubsCreated: number;
};

const HEADER = [
  'ligne',
  'resultat',
  'numero_licence',
  'nom',
  'prenom',
  'club',
  'detail',
  'avertissements',
];

const SEPARATOR = ';';
const LIST_SEPARATOR = ' | ';

/**
 * Une cellule CSV, toujours entre guillemets. Une valeur qui commence par
 * `=`, `+`, `-` ou `@` est préfixée d'une apostrophe : les noms viennent d'un
 * fichier externe et un tableur les exécuterait comme des formules.
 */
function cell(value: string | number | null | undefined): string {
  let text = value === null || value === undefined ? '' : String(value);
  text = text.replace(/[\r\n]+/g, ' ');
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

/** Libellés des champs d'une licence dans la colonne `detail`. */
export const FIELD_LABEL = {
  licenceNumber: 'Numéro',
  name: 'Nom',
  firstName: 'Prénom',
  gender: 'Genre',
  birthYear: 'Année de naissance',
  saison: 'Saison',
  club: 'Club',
  dept: 'Département',
  catea: "Catégorie d'âge",
  catev: 'Catégorie route',
  catevCX: 'Catégorie cyclocross',
} as const;

/**
 * Un changement en clair : `Catégorie route : vide → 1`. Une ancienne valeur
 * absente s'écrit « vide ».
 */
export function describeChange(
  field: keyof typeof FIELD_LABEL,
  before: string | null | undefined,
  after: string,
): string {
  return `${FIELD_LABEL[field]} : ${before?.trim() || 'vide'} → ${after}`;
}

export function joinDetails(items: string[]): string {
  return items.join(LIST_SEPARATOR);
}

/** CSV du rapport : séparateur `;`, fins de ligne CRLF, sans BOM. */
export function buildImportReportCsv(rows: ImportReportRow[]): string {
  const lines = [HEADER.map(cell).join(SEPARATOR)];
  for (const row of rows) {
    lines.push(
      [
        row.line,
        row.result,
        row.licenceNumber,
        row.name,
        row.firstName,
        row.club,
        row.detail,
        joinDetails(row.warnings),
      ]
        .map(cell)
        .join(SEPARATOR),
    );
  }
  return lines.join('\r\n') + '\r\n';
}

/** Compteurs du rapport ; `total` = nombre de lignes du fichier importé. */
export function summarizeImportReport(rows: ImportReportRow[]): ImportSummary {
  const count = (label: ImportResultLabel) => rows.filter(row => row.result === label).length;
  const summary = {
    created: count(IMPORT_RESULT.created),
    updated: count(IMPORT_RESULT.updated),
    unchanged: count(IMPORT_RESULT.unchanged),
    skipped: count(IMPORT_RESULT.skipped),
    clubsLinked: count(IMPORT_RESULT.clubLinked),
    clubsCreated: count(IMPORT_RESULT.clubCreated),
  };
  return {
    total: summary.created + summary.updated + summary.unchanged + summary.skipped,
    ...summary,
  };
}
