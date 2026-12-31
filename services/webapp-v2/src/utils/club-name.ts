import { FedeEnum } from '@/config/federations';

/** Libellé de l'identifiant externe d'un club (`elicenceName`) : Liguasso pour l'UFOLEP, eLicence pour les autres fédérations. */
export function externalClubNameLabel(fede: string | null | undefined): string {
  return fede === FedeEnum.UFOLEP ? 'Identifiant Liguasso' : 'Identifiant eLicence';
}

/**
 * En-tête de la même donnée dans une liste, selon son filtre fédération (codes
 * séparés par des virgules) : les deux libellés si la liste peut mêler des clubs
 * UFOLEP et d'autres fédérations.
 */
export function externalClubNameHeader(fedeFilter: string | undefined): string {
  const fedes = fedeFilter ? fedeFilter.split(',') : [];
  const isMixed = fedes.length === 0 || (fedes.length > 1 && fedes.includes(FedeEnum.UFOLEP));
  return isMixed ? 'Identifiant eLicence / Liguasso' : externalClubNameLabel(fedes[0]);
}

// Lettres sans forme décomposée NFD, que `unaccent` (Postgres) développe.
const LIGATURES: Record<string, string> = { œ: 'oe', æ: 'ae', ß: 'ss', ø: 'o', ł: 'l', đ: 'd' };

/**
 * Nom de club normalisé pour la recherche et la détection de doublons :
 * minuscules, sans accents, toute suite de caractères non alphanumériques
 * (tiret, apostrophe, point, espaces multiples) réduite à un espace.
 * « Saint-Juéry  O.C. » → « saint juery o c ».
 * À garder aligné avec `normalizedClubName` (api-v2/src/clubs/clubs.service.ts).
 */
export function normalizeClubName(value: string): string {
  return value
    .toLowerCase()
    .replace(/[œæßøłđ]/g, c => LIGATURES[c])
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
