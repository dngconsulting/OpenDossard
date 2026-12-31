/**
 * Lecture des extractions e-licence UFOLEP (feuille « Liste des cartes ») :
 * une ligne par licence, cyclosport (route) ou cyclocross. Le fichier est un
 * classeur xlsx ou son export csv, avec les mêmes colonnes.
 */

export type UfolepELicenceType = 'ROUTE' | 'CX';

export type UfolepELicence = {
  /** Numéro de la ligne dans le fichier (la ligne 1 est l'en-tête). */
  line: number;
  licenceNumber: string;
  name: string;
  firstName: string;
  /** `H` / `F`, ou `undefined` si la colonne est vide. */
  gender: string | undefined;
  /** Valeur brute de la colonne club : `002602009 - UNION VELOCIPEDIQUE…`. */
  clubRaw: string;
  clubName: string;
  /** Département du club, lu dans son code, à défaut celui du licencié. */
  clubDept: string | undefined;
  dept: string | undefined;
  birthYear: string | undefined;
  elicenceType: UfolepELicenceType | undefined;
  etat: string;
  /** Catégorie de valeur OD, `undefined` si non reprise. */
  catev: string | undefined;
  /** Code de catégorie d'âge OD, `undefined` si le libellé n'a pas de correspondance. */
  catea: string | undefined;
  cateaLabel: string;
};

export const UFOLEP_ETAT_ACTIVE = 'Active';
export const UFOLEP_ETAT_EXPIREE = 'Expirée';
/** États connus de l'e-licence ; tout autre état fait refuser le fichier. */
export const UFOLEP_ETATS = [
  UFOLEP_ETAT_ACTIVE,
  UFOLEP_ETAT_EXPIREE,
  'Annulée',
  'Attente validation',
];

export const UFOLEP_COLUMNS = [
  'date_creation',
  'code_adherent',
  'Nom prenom',
  'sexe',
  'club',
  'departement',
  'date_naissance',
  'type_carte',
  'etat',
  'categorie_valeur',
  'categorie_age',
] as const;

export const ELICENCE_TYPES: Record<string, UfolepELicenceType> = {
  'Carte Cyclosport': 'ROUTE',
  'Carte Cyclocross': 'CX',
};

export const UFOLEP_CATEV: Record<string, string> = {
  '1ère catégorie': '1',
  '2nde catégorie': '2',
  '3ème catégorie': '3',
  '4A': '4A',
  '4B': '4B',
  Féminine: 'FEM',
  '15/16 ans': 'C',
  '13/14 ans': 'M',
  '11/12 ans': 'B',
};

/** Matrice officielle UFOLEP : libellé e-licence → code de catégorie d'âge. */
export const UFOLEP_CATEA: Record<string, string> = {
  'Adulte féminine 17/19': 'AF 17/19',
  'Adulte féminine 20/29': 'AF 20/29',
  'Adulte féminine 30/39': 'AF 30/39',
  'Adulte féminine 40/49': 'AF 40/49',
  'Adulte féminine 50/64': 'AF 50/64',
  'Adulte féminine 65+': 'AF 65+',
  'Adulte masculin 17/19': 'AM 17/19',
  'Adulte masculin 20/29': 'AM 20/29',
  'Adulte masculin 30/39': 'AM 30/39',
  'Adulte masculin 40/49': 'AM 40/49',
  'Adulte masculin 50/59': 'AM 50/59',
  'Adulte masculin 60/64': 'AM 60/64',
  'Adulte masculin 65+': 'AM 65+',
  'Jeunes M/F 5/6 ans': 'JMF 5/6',
  'Jeunes M/F 7/8 ans': 'JMF 7/8',
  'Jeunes M/F 9/10 ans': 'JMF 9/10',
  'Jeunes M/F 11/12 ans': 'JMF 11/12',
  'Jeunes M/F 13/14 ans': 'JMF 13/14',
  'Jeunes M/F 15/16 ans': 'JMF 15/16',
};

export const UFOLEP_CATEA_CODES = new Set(Object.values(UFOLEP_CATEA));

/** La saison sportive UFOLEP commence le 1er septembre. */
const SEASON_START_MONTH = 9;

/**
 * Saison en cours à la date du fichier, prise sur la `date_creation` la plus
 * récente (`jj/mm/aaaa`) : du 1er septembre 2026 au 31 août 2027 → 2027.
 */
export function ufolepFileSeason(rows: Record<string, string>[]): number {
  let latest = '';
  for (const row of rows) {
    const [day, month, year] = (row.date_creation ?? '').split('/');
    const sortable = `${year}${month}${day}`;
    if (sortable > latest) latest = sortable;
  }
  const year = Number(latest.slice(0, 4));
  const month = Number(latest.slice(4, 6));
  return month >= SEASON_START_MONTH ? year + 1 : year;
}

/**
 * Le statut dicte la saison : une licence « Active » est de la saison du
 * fichier, une licence « Expirée » de la saison précédente.
 */
export function ufolepLicenceSeason(etat: string, fileSeason: number): string {
  return String(etat === UFOLEP_ETAT_EXPIREE ? fileSeason - 1 : fileSeason);
}

/** Numéros attribués par l'e-licence : `031_12345678` ou `AB12345678`. */
const LICENCE_NUMBER = /^(\d{3}_\d{8}|[A-Z]{2}\d{8})$/;

export const isUfolepLicenceNumber = (value: string): boolean => LICENCE_NUMBER.test(value);

/**
 * Ramène un numéro UFOLEP saisi à la main au format e-licence, quand la
 * conversion est sûre : `06496287404` → `064_96287404`,
 * `032TA10000801` → `TA10000801`. Renvoie `undefined` sinon.
 */
export function normalizeUfolepLicenceNumber(value: string | null | undefined): string | undefined {
  const compact = (value ?? '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (/^\d{11}$/.test(compact)) return `${compact.slice(0, 3)}_${compact.slice(3)}`;
  const lettered = compact.match(/^(?:\d{3})?([A-Z]{2}\d{8})$/);
  return lettered ? lettered[1] : undefined;
}

/** Majuscules sans accents, espaces compactés. */
function toUpperAscii(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Clé de comparaison tolérante (casse, accents, ponctuation). */
export function comparisonKey(value: string | null | undefined): string {
  return toUpperAscii(value ?? '')
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}

/**
 * `DUPONT DE LA TOUR Jean-François` → nom / prénom : le nom s'arrête au
 * premier mot qui n'est pas entièrement en majuscules. Les deux sont gardés
 * tels que la fédération les écrit (casse et accents).
 */
export function splitNomPrenom(value: string): { name: string; firstName: string } {
  const words = value.split(/\s+/).filter(Boolean);
  let index = 0;
  while (index < words.length && words[index] === words[index].toUpperCase()) index++;
  // Tout en majuscules : on ne sait pas couper, le dernier mot fait office de prénom.
  if (index === words.length && words.length > 1) index = words.length - 1;
  return {
    name: words.slice(0, index).join(' '),
    firstName: words.slice(index).join(' '),
  };
}

/** `023 - UFOLEP 23` → `23` ; `971 - UFOLEP 971` → `971`. */
export function parseDepartement(value: string): string | undefined {
  const match = value.match(/UFOLEP\s+(\w+)\s*$/i);
  if (!match) return undefined;
  return /^\d+$/.test(match[1]) ? String(Number(match[1])).padStart(2, '0') : match[1];
}

/** Le code club commence par le département sur 3 chiffres : `002602009 - …` → `02`. */
export function parseClubDept(value: string): string | undefined {
  const codeDept = value.match(/^(\d{3})\d{6}\b/)?.[1];
  return codeDept ? String(Number(codeDept)).padStart(2, '0') : undefined;
}

/** `002602009 - UNION VELOCIPEDIQUE` → `UNION VELOCIPEDIQUE`. */
export function parseClubName(value: string): string {
  return value
    .replace(/^\d+\s*-\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseGender(value: string): string | undefined {
  if (value === 'M') return 'H';
  if (value === 'F') return 'F';
  return undefined;
}

export function parseUfolepELicence(row: Record<string, string>, index = 0): UfolepELicence {
  const { name, firstName } = splitNomPrenom(row['Nom prenom'] ?? '');
  const elicenceType = ELICENCE_TYPES[row.type_carte ?? ''];
  const cateaLabel = (row.categorie_age ?? '').replace(/\s+/g, ' ').trim();
  const catea = UFOLEP_CATEA[cateaLabel];
  // Sur une licence route, la catégorie de valeur des jeunes est une valeur par
  // défaut (« 3ème catégorie ») sans signification : on ne la reprend pas.
  const isYoungOnRoad = elicenceType === 'ROUTE' && cateaLabel.startsWith('Jeunes');
  const clubRaw = (row.club ?? '').trim();
  const dept = parseDepartement(row.departement ?? '');
  const birthYear = (row.date_naissance ?? '').match(/(\d{4})$/)?.[1];

  return {
    line: index + 2,
    licenceNumber: (row.code_adherent ?? '').trim().toUpperCase(),
    name,
    firstName,
    gender: parseGender(row.sexe ?? ''),
    clubRaw,
    clubName: parseClubName(clubRaw),
    clubDept: parseClubDept(clubRaw) ?? dept,
    dept,
    birthYear,
    elicenceType,
    etat: (row.etat ?? '').trim(),
    catev: isYoungOnRoad ? undefined : UFOLEP_CATEV[row.categorie_valeur ?? ''],
    catea,
    cateaLabel,
  };
}
