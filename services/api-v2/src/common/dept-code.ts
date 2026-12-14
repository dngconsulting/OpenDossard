/**
 * Code de département accepté pour un club et pour une délégation : deux ou
 * trois chiffres (« 31 », « 971 »), ou la Corse (« 2A », « 2B »).
 *
 * Le périmètre d'un délégué se calcule par égalité stricte sur ce code : une
 * valeur libre (« zz », « 2a », « 1 ») sortirait le club de tout périmètre
 * départemental.
 */
export const DEPT_CODE_PATTERN = /^(\d{2,3}|2[AB])$/;

export const isDeptCode = (value: unknown): value is string =>
  typeof value === 'string' && DEPT_CODE_PATTERN.test(value);
