import { UnauthorizedException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { DataSource } from 'typeorm';

import { HelloAssoConfig } from './helloasso.config';
import { HelloAssoStateStore } from './helloasso-state.store';
import { decryptToken, encryptToken } from './util/token-crypto.util';

/**
 * Le store ne garde rien en mémoire : ces tests vérifient ce qu'il envoie à
 * PostgreSQL et comment il lit la réponse. Le comportement réel (usage unique,
 * expiration) est couvert en e2e sur une vraie base
 * (`test/cluster-shared-state.e2e-spec.ts`).
 */
const KEY = Buffer.alloc(32, 7);

function makeStore(queryResults: unknown[] = []) {
  const query = jest.fn<Promise<unknown>, [string, unknown[]?]>();
  for (const result of queryResults) query.mockResolvedValueOnce(result);
  const config = { stateTtlSeconds: 600, tokenEncryptionKey: KEY } as HelloAssoConfig;
  const store = new HelloAssoStateStore(config, { query } as unknown as DataSource);
  return { store, query };
}

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

describe('HelloAssoStateStore', () => {
  afterEach(() => jest.restoreAllMocks());

  it('put : purge les lignes échues puis insère sans state ni vérificateur en clair', async () => {
    const { store, query } = makeStore([undefined, undefined]);

    await store.put('state-1', { userId: 42, codeVerifier: 'verifier-1', originClubId: 9 });

    expect(query).toHaveBeenCalledTimes(2);
    expect(query.mock.calls[0][0]).toContain('DELETE FROM helloasso_oauth_state');
    expect(query.mock.calls[0][1]).toEqual([600]);

    const [sql, params] = query.mock.calls[1] as [string, unknown[]];
    expect(sql).toContain('INSERT INTO helloasso_oauth_state');
    expect(params[0]).toBe(sha256('state-1'));
    expect(params[1]).toBe(42);
    expect(params[3]).toBe(9);
    expect(JSON.stringify(params)).not.toContain('state-1');
    expect(JSON.stringify(params)).not.toContain('verifier-1');
    expect(decryptToken(params[2] as string, KEY)).toBe('verifier-1');
  });

  it('consume : retire la ligne et rend user, vérificateur déchiffré et club', async () => {
    const row = {
      user_id: 42,
      code_verifier_encrypted: encryptToken('verifier-1', KEY),
      origin_club_id: null,
      created_at: new Date('2026-12-19T10:00:00Z'),
      valid: true,
    };
    const { store, query } = makeStore([[[row], 1]]);

    const entry = await store.consume('state-1');

    expect(query.mock.calls[0][0]).toMatch(/DELETE FROM helloasso_oauth_state[\s\S]*RETURNING/);
    expect(query.mock.calls[0][1]).toEqual([sha256('state-1'), 600]);
    expect(entry).toEqual({
      userId: 42,
      codeVerifier: 'verifier-1',
      originClubId: null,
      createdAt: new Date('2026-12-19T10:00:00Z').getTime(),
    });
  });

  it('consume : state inconnu (ou déjà consommé) → UnauthorizedException', async () => {
    const { store } = makeStore([[[], 0]]);
    jest.spyOn(store['logger'], 'warn').mockImplementation();

    await expect(store.consume('inconnu')).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('consume : state expiré → UnauthorizedException, la ligne est quand même retirée', async () => {
    const row = {
      user_id: 1,
      code_verifier_encrypted: encryptToken('v', KEY),
      origin_club_id: null,
      created_at: new Date('2026-12-19T10:00:00Z'),
      valid: false,
    };
    const { store, query } = makeStore([[[row], 1]]);
    jest.spyOn(store['logger'], 'warn').mockImplementation();

    await expect(store.consume('vieux')).rejects.toBeInstanceOf(UnauthorizedException);
    // Le DELETE ne filtre pas sur la date : un state échu ne reste pas en base.
    expect(query.mock.calls[0][0]).not.toMatch(/WHERE[^;]*created_at[^;]*RETURNING/);
  });
});
