import { parse } from 'csv-parse/sync';
import { readXlsxRows } from './xlsx-reader';
import {
  ELICENCE_TYPES,
  UFOLEP_CATEV,
  UFOLEP_COLUMNS,
  UFOLEP_ETATS,
} from './ufolep-elicence.utils';

/**
 * Lecture stricte d'une extraction e-licence UFOLEP (xlsx ou csv). Le fichier
 * est refusé en bloc, avec un message destiné à l'utilisateur, dès que son
 * format ou son encodage n'est pas exactement celui attendu : on n'importe
 * jamais un fichier dont on n'est pas sûr du contenu.
 */
export class UfolepFileError extends Error {
  constructor(message: string) {
    super(`Fichier refusé : ${message}`);
  }
}

const FIX_HINT = "Enregistrez-le en « CSV UTF-8 » ou fournissez le fichier xlsx d'origine.";

/** Nombre maximal de lignes fautives détaillées dans le message. */
const MAX_REPORTED_ROWS = 5;

/** Un xlsx est une archive zip : il commence par `PK\x03\x04`. */
const isXlsx = (buffer: Buffer): boolean =>
  buffer.length > 4 && buffer.readUInt32LE(0) === 0x04034b50;

// Caractères de contrôle C1 (octets sans signification en Windows-1252) et
// caractère de remplacement : le décodage a échoué.
const BROKEN_CHARS = /[\u0080-\u009F\uFFFD]/;
// UTF-8 relu en Windows-1252 puis ré-enregistré : « Ã© », « Ã¨ », « â€™ »…
const DOUBLE_ENCODED = /Ã[\u00A0-\u00BFŒŠŽ‘-›]|Â[\u00A0-\u00BF]|â€/;
// Vocabulaire fixe de l'extraction, présent sur presque toutes les lignes : il
// sert de repère pour vérifier l'encodage sans se fier au contenu des noms.
const REFERENCE_WORDS = /catégorie|[Ff]éminine|Expirée|Annulée/;
// Les mêmes mots écrits en Mac Roman et relus en Windows-1252 (é → Ž).
const REFERENCE_WORDS_MAC_ROMAN = /catŽgorie|[Ff]Žminine|ExpirŽe|AnnulŽe/;
// Sans repère : caractères typiques du Mac Roman relu en Windows-1252
// (é → Ž, à → ˆ, â → ‰, É → ƒ, ô → ™, ö → š… ou ë → ‘, ì → “, î → ”, ï → • au
// milieu d'un mot). Peut refuser à tort un nom comme « ŠIMEK ».
const MAC_ROMAN_CHARS = /[ŽžˆƒšŠ‰™›‹†‡]|\p{L}[‘“”•]\p{L}/u;

/**
 * Un texte décodé en Windows-1252 est-il en réalité d'un autre encodage ?
 * Les mots de référence tranchent ; à défaut, on se rabat sur les caractères
 * suspects.
 */
function isWrongEncoding(text: string): boolean {
  if (BROKEN_CHARS.test(text) || REFERENCE_WORDS_MAC_ROMAN.test(text)) return true;
  if (REFERENCE_WORDS.test(text)) return false;
  return MAC_ROMAN_CHARS.test(text);
}

function decodeCsv(buffer: Buffer): string {
  const bom = buffer.subarray(0, 2).toString('hex');
  if (bom === 'fffe' || bom === 'feff') {
    throw new UfolepFileError(
      `encodage UTF-16 (« Texte Unicode ») non pris en charge. ${FIX_HINT}`,
    );
  }
  if (buffer.includes(0)) {
    throw new UfolepFileError("ce n'est ni un classeur xlsx ni un fichier csv.");
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer).replace(/^\uFEFF/, '');
  } catch {
    // Pas de l'UTF-8 : export Excel Windows (Windows-1252), à condition que
    // le résultat ne trahisse pas un autre encodage.
    const text = new TextDecoder('windows-1252').decode(buffer);
    if (isWrongEncoding(text)) {
      throw new UfolepFileError(
        `encodage non reconnu (probablement « CSV Macintosh »), les accents seraient corrompus. ${FIX_HINT}`,
      );
    }
    return text;
  }
}

function readCsvRows(buffer: Buffer): Record<string, string>[] {
  const content = decodeCsv(buffer);
  const firstLine = content.split(/\r?\n/, 1)[0] ?? '';
  const delimiter = [';', '\t', ','].find(candidate => firstLine.includes(candidate)) ?? ';';
  try {
    return parse(content, {
      delimiter,
      columns: (header: string[]) => header.map(name => name.trim()),
      skip_empty_lines: true,
      trim: true,
    });
  } catch (error) {
    const line = (error as { lines?: number }).lines;
    throw new UfolepFileError(
      `csv mal formé${line ? ` à la ligne ${line}` : ''} (nombre de colonnes ou guillemets incorrects).`,
    );
  }
}

/** Contrôles d'une ligne : renvoie le premier défaut trouvé, sinon `undefined`. */
function rowDefect(row: Record<string, string>): string | undefined {
  const quoted = (value: string) => `« ${value} »`;
  for (const column of UFOLEP_COLUMNS) {
    const value = row[column] ?? '';
    if (BROKEN_CHARS.test(value) || DOUBLE_ENCODED.test(value)) {
      return `caractères corrompus dans ${column} ${quoted(value)}`;
    }
  }
  if (!/^\d{2}\/\d{2}\/\d{4}$/.test(row.date_creation)) {
    return `date_creation mal formée ${quoted(row.date_creation)}`;
  }
  if (!row.code_adherent) return 'code_adherent vide';
  if (!row['Nom prenom']) return 'Nom prenom vide';
  if (!(row.type_carte in ELICENCE_TYPES)) return `type_carte inconnu ${quoted(row.type_carte)}`;
  if (!UFOLEP_ETATS.includes(row.etat)) return `etat inconnu ${quoted(row.etat)}`;
  if (!['M', 'F', ''].includes(row.sexe)) return `sexe inconnu ${quoted(row.sexe)}`;
  if (!/^\d{9} - \S/.test(row.club)) return `club mal formé ${quoted(row.club)}`;
  if (!/^\d{3} - UFOLEP \w+$/.test(row.departement)) {
    return `departement mal formé ${quoted(row.departement)}`;
  }
  if (row.date_naissance && !/^\d{2}\/\d{2}\/\d{4}$/.test(row.date_naissance)) {
    return `date_naissance mal formée ${quoted(row.date_naissance)}`;
  }
  if (!(row.categorie_valeur in UFOLEP_CATEV)) {
    return `categorie_valeur inconnue ${quoted(row.categorie_valeur)}`;
  }
  if (!/^(Adulte (masculin|féminine)|Jeunes M\/F) \S/.test(row.categorie_age)) {
    return `categorie_age inconnue ${quoted(row.categorie_age)}`;
  }
  return undefined;
}

/**
 * Lit une extraction xlsx ou csv et renvoie ses lignes indexées par en-tête.
 * Le format est reconnu au contenu, pas à l'extension du fichier.
 *
 * @throws UfolepFileError si le fichier n'est pas exactement au format attendu.
 */
export function readUfolepRows(buffer: Buffer): Record<string, string>[] {
  let rows: Record<string, string>[];
  if (isXlsx(buffer)) {
    try {
      rows = readXlsxRows(buffer);
    } catch {
      throw new UfolepFileError('classeur xlsx illisible ou endommagé.');
    }
  } else {
    rows = readCsvRows(buffer);
  }

  if (rows.length === 0) {
    throw new UfolepFileError('il ne contient aucune licence.');
  }
  const missing = UFOLEP_COLUMNS.filter(column => !(column in rows[0]));
  if (missing.length > 0) {
    throw new UfolepFileError(
      `ce n'est pas une extraction de licences UFOLEP, colonnes manquantes : ${missing.join(', ')}.`,
    );
  }

  const defects: string[] = [];
  rows.forEach((row, index) => {
    const defect = rowDefect(row);
    // +2 : la ligne 1 du fichier est l'en-tête.
    if (defect) defects.push(`ligne ${index + 2} : ${defect}`);
  });
  if (defects.length > 0) {
    const shown = defects.slice(0, MAX_REPORTED_ROWS).join(' ; ');
    const more = defects.length > MAX_REPORTED_ROWS ? ' ; …' : '';
    throw new UfolepFileError(
      `${defects.length} ligne${defects.length > 1 ? 's ne respectent' : ' ne respecte'} pas le format attendu (${shown}${more}).`,
    );
  }
  return rows;
}
