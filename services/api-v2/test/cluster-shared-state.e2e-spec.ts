import { UnauthorizedException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';

import { HelloAssoConfig } from '../src/helloasso/helloasso.config';
import { HelloAssoStateStore } from '../src/helloasso/helloasso-state.store';
import { getApp } from './setup-e2e';

/**
 * État partagé entre les copies de l'API (mode cluster). Chaque test fabrique
 * DEUX instances du store sur la même base, comme deux copies de l'API : ce
 * que l'une écrit, l'autre doit le voir, et un state ne sert qu'une fois.
 */
describe('État partagé entre copies de l’API (e2e)', () => {
  const dataSource = () => getApp().get(DataSource);

  describe('liaison HelloAsso en cours (HelloAssoStateStore)', () => {
    const makeStore = (ttlSeconds = 600) =>
      new HelloAssoStateStore(
        { stateTtlSeconds: ttlSeconds, tokenEncryptionKey: Buffer.alloc(32, 3) } as HelloAssoConfig,
        dataSource(),
      );
    const entry = { userId: 42, codeVerifier: 'verifier-e2e', originClubId: null };

    it('un state posé par une copie est consommé par une autre', async () => {
      const state = randomUUID();
      await makeStore().put(state, entry);

      const consumed = await makeStore().consume(state);

      expect(consumed.userId).toBe(42);
      expect(consumed.codeVerifier).toBe('verifier-e2e');
      expect(consumed.originClubId).toBeNull();
    });

    it('usage unique : une seule des deux copies obtient le state', async () => {
      const state = randomUUID();
      await makeStore().put(state, entry);

      const results = await Promise.allSettled([
        makeStore().consume(state),
        makeStore().consume(state),
      ]);

      expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
      const rejected = results.find(r => r.status === 'rejected');
      expect(rejected?.reason).toBeInstanceOf(UnauthorizedException);
    });

    it('state inconnu → UnauthorizedException', async () => {
      await expect(makeStore().consume(randomUUID())).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('state expiré : refusé, et purgé à la mire suivante', async () => {
      const refused = randomUUID();
      const purged = randomUUID();
      await makeStore().put(refused, entry);
      await makeStore().put(purged, entry);
      await dataSource().query(
        `UPDATE helloasso_oauth_state SET created_at = now() - interval '11 minutes'`,
      );

      await expect(makeStore().consume(refused)).rejects.toBeInstanceOf(UnauthorizedException);

      await makeStore().put(randomUUID(), entry);
      const rows: { n: string }[] = await dataSource().query(
        `SELECT count(*) AS n FROM helloasso_oauth_state WHERE created_at < now() - interval '10 minutes'`,
      );
      expect(Number(rows[0].n)).toBe(0);
    });

    it('ni le state ni le vérificateur ne sont stockés en clair', async () => {
      const state = randomUUID();
      await makeStore().put(state, entry);

      const rows: Record<string, unknown>[] = await dataSource().query(
        `SELECT * FROM helloasso_oauth_state`,
      );
      const dump = JSON.stringify(rows);

      expect(dump).not.toContain(state);
      expect(dump).not.toContain('verifier-e2e');
    });
  });
});
