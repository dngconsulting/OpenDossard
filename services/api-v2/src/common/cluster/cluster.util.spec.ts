import { isLeaderWorker, LEADER_ENV, parseWorkerCount } from './cluster.util';

describe('parseWorkerCount', () => {
  it('vaut 1 quand la variable est absente ou vide', () => {
    expect(parseWorkerCount(undefined, 8)).toBe(1);
    expect(parseWorkerCount('', 8)).toBe(1);
  });

  it('accepte un entier positif', () => {
    expect(parseWorkerCount('4', 8)).toBe(4);
    expect(parseWorkerCount(' 6 ', 8)).toBe(6);
  });

  it('plafonne au nombre de cœurs disponibles', () => {
    expect(parseWorkerCount('16', 8)).toBe(8);
  });

  it('refuse une valeur qui n’est pas un entier positif', () => {
    for (const raw of ['0', '-2', '2.5', 'auto', '4x']) {
      expect(() => parseWorkerCount(raw, 8)).toThrow(/API_WORKERS/);
    }
  });
});

describe('isLeaderWorker', () => {
  it('est vrai hors cluster (processus unique)', () => {
    expect(isLeaderWorker(false, {})).toBe(true);
  });

  it('est vrai pour la copie désignée par le processus principal', () => {
    expect(isLeaderWorker(true, { [LEADER_ENV]: '1' })).toBe(true);
  });

  it('est faux pour les autres copies', () => {
    expect(isLeaderWorker(true, {})).toBe(false);
  });
});
