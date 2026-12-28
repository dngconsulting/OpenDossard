import { parse } from 'csv-parse/sync';

type ElicenceCsvRow = {
  licenceNumber: string | undefined;
  name: string | undefined;
  firstName: string | undefined;
  saison: string | undefined;
  elicenceClubName: string | undefined;
  catea: string | undefined;
  active: string | undefined;
  birthDay: string | undefined;
  catev: string | undefined;
  catevCX: string | undefined;
  dept: string | undefined;
  gender: string | undefined;
};

/**
 * En-têtes sans lesquels aucune ligne n'est importable, avec leurs variantes
 * selon la version de l'export.
 */
const REQUIRED_COLUMNS = [
  ['Code adhérent', 'Numéro adhérent'],
  ['Nom'],
  ['Prénom'],
  ['Genre', 'Civilité'],
  ['Nom Club', 'Nom club'],
  ['Saison'],
];

function assertRequiredColumns(header: string[]): void {
  const missing = REQUIRED_COLUMNS.filter(names => !names.some(name => header.includes(name)));
  if (missing.length > 0) {
    throw new Error(
      `ce n'est pas un export e-licence FSGT ou son encodage n'est pas reconnu (UTF-16, Macintosh…), colonnes manquantes : ${missing
        .map(([name]) => name)
        .join(', ')}. Enregistrez-le en « CSV UTF-8 » ou fournissez l'export e-licence d'origine.`,
    );
  }
}

function stripBOM(content: string): string {
  return content.charCodeAt(0) === 0xfeff ? content.slice(1) : content;
}

function normalizeGender(genre: string | undefined): string | undefined {
  if (!genre) return undefined;
  if (genre === 'M') return 'H';
  if (genre === 'F') return 'F';
  if (genre === 'Mme') return 'F';
  return undefined;
}

export function formatDepartement(dept: string): string {
  return String(Number(dept)).padStart(2, '0');
}

/**
 * Ramène la saison e-licence à une année simple : le fichier fournit soit
 * l'année seule (« 2026 »), soit l'année double (« 2025-2026 ») dont on garde
 * l'année de droite.
 */
export function normalizeSaison(saison: string | undefined): string | undefined {
  if (!saison) return saison;
  const match = saison.match(/^\s*\d{4}\s*-\s*(\d{4})\s*$/);
  return match ? match[1] : saison.trim();
}

export function extractBirthYear(birthDay: string): string {
  return birthDay.slice(-4);
}

/**
 * Catégorie d'âge FSGT : l'âge est celui atteint dans l'année de la saison de
 * la licence (repli sur l'année en cours si la saison est absente ou illisible).
 */
export function computeCateaFromBirthYear(
  birthYear: string,
  gender: string,
  saison?: string,
): string {
  const saisonYear = parseInt(saison ?? '', 10);
  const referenceYear = Number.isNaN(saisonYear) ? new Date().getFullYear() : saisonYear;
  const age = referenceYear - parseInt(birthYear, 10);
  let catea = gender === 'F' ? 'F' : '';

  // Pucerons : enfants de 3 et 4 ans (catégorie FSGT ajoutée en 2026).
  if (age >= 3 && age <= 4) catea += 'PUC';
  else if (age >= 5 && age <= 6) catea += 'MO';
  else if (age >= 7 && age <= 8) catea += 'PO';
  else if (age >= 9 && age <= 10) catea += 'PU';
  else if (age >= 11 && age <= 12) catea += 'B';
  else if (age >= 13 && age <= 14) catea += 'M';
  else if (age >= 15 && age <= 16) catea += 'C';
  else if (age >= 17 && age <= 18) catea += 'J';
  else if (age >= 19 && age <= 22) catea += 'E';
  else if (age >= 23 && age <= 39) catea += 'S';
  else if (age >= 40 && age <= 49) catea += 'V';
  else if (age >= 50 && age <= 59) catea += 'SV';
  else if (age >= 60 && age <= 69) catea += 'A';
  else if (age >= 70) catea += 'SA';

  return catea;
}

/**
 * Parse e-licence CSV content into typed rows.
 * Uses csv-parse with named columns so each row is an object keyed by header name.
 * This handles quoted fields (containing ;) correctly — same approach as V1.
 *
 * @throws si une colonne obligatoire est absente de l'en-tête.
 */
export function parseElicenceCsv(content: string): ElicenceCsvRow[] {
  const cleaned = stripBOM(content);

  // Détecter le délimiteur : tab si présent dans la première ligne, sinon point-virgule
  const firstLine = cleaned.split('\n')[0] ?? '';
  const delimiter = firstLine.includes('\t') ? '\t' : ';';

  const records: Record<string, string>[] = parse(cleaned, {
    delimiter,
    columns: (header: string[]) => {
      assertRequiredColumns(header);
      return header;
    },
    skip_empty_lines: true,
    trim: true,
    relax_column_count: true,
    relax_quotes: true,
  });

  const deptPattern = /\d+$/;

  const col = (data: Record<string, string>, ...names: string[]): string | undefined => {
    for (const name of names) {
      const val = data[name]?.trim();
      if (val) return val;
    }
    return undefined;
  };

  return records.map(data => {
    let dept = col(data, 'Code Comité Départemental');
    if (!dept) {
      const deptFull = col(data, 'Comité Départemental');
      if (deptFull) {
        const match = deptFull.match(deptPattern);
        if (match) dept = match[0];
      }
    }

    return {
      name: col(data, 'Nom'),
      firstName: col(data, 'Prénom'),
      saison: normalizeSaison(col(data, 'Saison')),
      elicenceClubName: col(data, 'Nom Club', 'Nom club'),
      catea: col(data, "Catégorie d'âge vélo", 'Catégorie âge sportif'),
      active: col(data, 'État'),
      birthDay: col(data, 'DDN', 'Date de naissance'),
      licenceNumber: col(data, 'Code adhérent', 'Numéro adhérent'),
      catev: col(data, 'Niveau Route'),
      catevCX: col(data, 'Niveau Cyclo-Cross'),
      dept,
      gender: normalizeGender(col(data, 'Genre', 'Civilité')),
    };
  });
}
