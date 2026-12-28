import { FedeEnum, getCateaOptions, type CompetitionType } from '@/config/federations';
import type { LicenceType } from '@/types/licences';

const AGE_CATEGORIES = [
  { min: 3, max: 4, code: 'PUC' },
  { min: 5, max: 6, code: 'MO' },
  { min: 7, max: 8, code: 'PO' },
  { min: 9, max: 10, code: 'PU' },
  { min: 11, max: 12, code: 'B' },
  { min: 13, max: 14, code: 'M' },
  { min: 15, max: 16, code: 'C' },
  { min: 17, max: 18, code: 'J' },
  { min: 19, max: 22, code: 'E' },
  { min: 23, max: 39, code: 'S' },
  { min: 40, max: 49, code: 'V' },
  { min: 50, max: 59, code: 'SV' },
  { min: 60, max: 69, code: 'A' },
  { min: 70, max: Infinity, code: 'SA' },
] as const;

// Barème FFC : codes neutres, sans préfixe de genre. En dessous de 5 ans → NC.
const AGE_CATEGORIES_FFC = [
  { min: 5, max: 6, code: 'U7' },
  { min: 7, max: 8, code: 'U9' },
  { min: 9, max: 10, code: 'U11' },
  { min: 11, max: 12, code: 'U13' },
  { min: 13, max: 14, code: 'U15' },
  { min: 15, max: 16, code: 'U17' },
  { min: 17, max: 18, code: 'U19' },
  { min: 19, max: 22, code: 'U23' },
  { min: 23, max: 34, code: 'Senior' },
  { min: 35, max: Infinity, code: 'Master' },
] as const;

// Barème UFOLEP : tranches de l'e-licence. Jeunes mixtes (JMF), adultes
// préfixés AM / AF ; les tranches diffèrent après 50 ans selon le genre.
// En dessous de 5 ans → NC.
const AGE_CATEGORIES_UFOLEP_JEUNES = [
  { min: 5, max: 6, code: 'JMF 5/6' },
  { min: 7, max: 8, code: 'JMF 7/8' },
  { min: 9, max: 10, code: 'JMF 9/10' },
  { min: 11, max: 12, code: 'JMF 11/12' },
  { min: 13, max: 14, code: 'JMF 13/14' },
  { min: 15, max: 16, code: 'JMF 15/16' },
] as const;

const AGE_CATEGORIES_UFOLEP_ADULTES = {
  H: [
    { min: 17, max: 19, code: 'AM 17/19' },
    { min: 20, max: 29, code: 'AM 20/29' },
    { min: 30, max: 39, code: 'AM 30/39' },
    { min: 40, max: 49, code: 'AM 40/49' },
    { min: 50, max: 59, code: 'AM 50/59' },
    { min: 60, max: 64, code: 'AM 60/64' },
    { min: 65, max: Infinity, code: 'AM 65+' },
  ],
  F: [
    { min: 17, max: 19, code: 'AF 17/19' },
    { min: 20, max: 29, code: 'AF 20/29' },
    { min: 30, max: 39, code: 'AF 30/39' },
    { min: 40, max: 49, code: 'AF 40/49' },
    { min: 50, max: 64, code: 'AF 50/64' },
    { min: 65, max: Infinity, code: 'AF 65+' },
  ],
} as const;

export const computeAgeCategory = (
  gender: string,
  birthYear: number,
  season: string,
  fede?: string,
): string => {
  const seasonYear = season ? parseInt(season) : new Date().getFullYear();
  const age = seasonYear - birthYear;

  if (fede === FedeEnum.FFC) {
    return AGE_CATEGORIES_FFC.find(({ min, max }) => age >= min && age <= max)?.code ?? 'NC';
  }

  if (fede === FedeEnum.UFOLEP) {
    const bareme = [
      ...AGE_CATEGORIES_UFOLEP_JEUNES,
      ...AGE_CATEGORIES_UFOLEP_ADULTES[gender === 'F' ? 'F' : 'H'],
    ];
    return bareme.find(({ min, max }) => age >= min && age <= max)?.code ?? 'NC';
  }

  const prefix = gender === 'F' ? 'F' : '';
  const index = AGE_CATEGORIES.findIndex(({ min, max }) => age >= min && age <= max);
  const computed = index >= 0 ? prefix + AGE_CATEGORIES[index].code : '';

  if (!fede || !computed) {
    return computed;
  }

  const validValues = new Set(getCateaOptions(fede, gender).map(opt => opt.value));
  if (validValues.size === 0) {
    return computed;
  }
  for (let i = index; i >= 0; i--) {
    const candidate = prefix + AGE_CATEGORIES[i].code;
    if (validValues.has(candidate)) {
      return candidate;
    }
  }
  return validValues.has('NC') ? 'NC' : '';
};

/**
 * Catégorie de valeur d'une licence pour un type d'épreuve : catégorie CX sur un
 * cyclo-cross (vide si non renseignée, sans repli sur la catégorie route),
 * catégorie route sinon, y compris hors du contexte d'une épreuve.
 */
export const getLicenceCatev = (
  licence: Pick<LicenceType, 'catev' | 'catevCX'>,
  competitionType?: CompetitionType,
): string => (competitionType === 'CX' ? licence.catevCX : licence.catev) || '';

/**
 * Une licence est à jour si sa saison est l'année en cours ou une année future
 * (licence déjà renouvelée pour la saison suivante).
 */
export const isSaisonUpToDate = (saison: string | undefined | null): boolean => {
  const saisonYear = parseInt(saison ?? '', 10);
  return !isNaN(saisonYear) && saisonYear >= new Date().getFullYear();
};
