import { unzipSync, strFromU8 } from 'fflate';
import { XMLParser } from 'fast-xml-parser';

/**
 * Garde-fous anti zip-bomb : taille décompressée totale des fichiers internes
 * lus, et nombre d'entrées de l'archive.
 */
const MAX_TOTAL_SIZE = 50 * 1024 * 1024;
const MAX_ENTRIES = 200;

const SHEET_PATH = /^xl\/worksheets\/sheet\d+\.xml$/;
const SHARED_STRINGS_PATH = 'xl/sharedStrings.xml';

type XmlNode = Record<string, unknown>;

const asArray = <T>(value: T | T[] | undefined): T[] =>
  value === undefined ? [] : Array.isArray(value) ? value : [value];

/** Texte d'un nœud `<t>` ou d'une suite de `<r><t>` (texte enrichi). */
function textOf(node: unknown): string {
  if (node === undefined || node === null) return '';
  if (typeof node === 'string') return node;
  if (typeof node !== 'object') return '';
  const obj = node as XmlNode;
  if (typeof obj['#text'] === 'string') return obj['#text'];
  return (
    asArray(obj.t).map(textOf).join('') +
    asArray(obj.r)
      .map(run => textOf(run))
      .join('')
  );
}

/**
 * Lit la première feuille d'un classeur xlsx et renvoie ses lignes sous forme
 * d'objets indexés par l'en-tête (première ligne). Toutes les valeurs sont des
 * chaînes, sans espaces de bord ; une cellule absente vaut `''`.
 *
 * Lecteur volontairement minimal : chaînes partagées, chaînes en ligne et
 * valeurs brutes. Pas de formats de nombre ni de dates Excel (les extractions
 * e-licence UFOLEP n'écrivent que du texte).
 */
export function readXlsxRows(buffer: Buffer): Record<string, string>[] {
  // On ne décompresse que ce qui est lu : les chaînes partagées et les feuilles.
  const wanted = (name: string) => name === SHARED_STRINGS_PATH || SHEET_PATH.test(name);
  let entryCount = 0;
  let declaredSize = 0;
  const entries = unzipSync(new Uint8Array(buffer), {
    filter: file => {
      entryCount++;
      if (entryCount > MAX_ENTRIES) throw new Error('Archive xlsx anormale');
      if (!wanted(file.name)) return false;
      declaredSize += file.originalSize;
      if (declaredSize > MAX_TOTAL_SIZE) throw new Error('Fichier xlsx trop volumineux');
      return true;
    },
  });
  // La taille annoncée par l'archive peut mentir : on recompte la taille réelle.
  const actualSize = Object.values(entries).reduce((total, entry) => total + entry.length, 0);
  if (actualSize > MAX_TOTAL_SIZE) throw new Error('Fichier xlsx trop volumineux');

  const sheetName = Object.keys(entries)
    .filter(name => SHEET_PATH.test(name))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))[0];
  if (!sheetName) {
    throw new Error('Aucune feuille trouvée dans le fichier xlsx');
  }

  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@',
    parseTagValue: false,
    parseAttributeValue: false,
    trimValues: false,
    // Apostrophes et accents écrits en entités numériques (`&#039;`).
    htmlEntities: true,
    isArray: name => ['si', 'row', 'c', 'r', 't'].includes(name),
  });

  const shared: string[] = entries[SHARED_STRINGS_PATH]
    ? asArray(
        (parser.parse(strFromU8(entries[SHARED_STRINGS_PATH])) as { sst?: { si?: unknown[] } }).sst
          ?.si,
      ).map(textOf)
    : [];

  const sheet = parser.parse(strFromU8(entries[sheetName])) as {
    worksheet?: { sheetData?: { row?: XmlNode[] } };
  };
  const xmlRows = asArray(sheet.worksheet?.sheetData?.row);

  const cellsOf = (row: XmlNode): Map<string, string> => {
    const cells = new Map<string, string>();
    for (const cell of asArray(row.c as XmlNode[])) {
      const column = textOf(cell['@r']).replace(/\d+$/, '');
      const type = cell['@t'];
      let value: string;
      if (type === 's') value = shared[Number(textOf(cell.v))] ?? '';
      else if (type === 'inlineStr') value = textOf(cell.is);
      else value = textOf(cell.v);
      cells.set(column, value.trim());
    }
    return cells;
  };

  if (xmlRows.length === 0) return [];
  const header = cellsOf(xmlRows[0]);

  return xmlRows.slice(1).map(xmlRow => {
    const cells = cellsOf(xmlRow);
    const row: Record<string, string> = {};
    for (const [column, name] of header) {
      if (name) row[name] = cells.get(column) ?? '';
    }
    return row;
  });
}
