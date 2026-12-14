import { DataSource } from 'typeorm';

import { Role } from '../src/common/enums';
import { AddUserDelegation1799000000000 } from '../src/migrations/1799000000000-AddUserDelegation';
import { UserResponseDto } from '../src/users/dto/user-response.dto';
import { useDelegationFixture } from './helpers/users-delegation.fixture';
import { getApp, getAuthHelper, getSeedHelper } from './setup-e2e';

/**
 * Segmentation des droits : un super admin délègue la gestion des comptes à un
 * Organisateur ou un Admin, sur un périmètre fédération + départements.
 *
 * Ici : l'attribution des délégations, les droits d'organisateur du délégué,
 * les autres périmètres et la table. Le quotidien d'un délégué est dans
 * `users-delegation-scope.e2e-spec.ts`, les comptes mixtes dans
 * `users-delegation-mixed.e2e-spec.ts`.
 */
describe('Users — délégation (e2e)', () => {
  const fx = useDelegationFixture();
  const { DELEGATE_ID, clubs, http, as, newUser, seedOrga, delegate, listEmails } = fx;
  let superAdminToken: string;
  let delegateToken: string;
  let adminToken: string;

  beforeAll(() => {
    superAdminToken = fx.tokens.superAdmin;
    delegateToken = fx.tokens.delegate;
    adminToken = fx.tokens.admin;
  });

  describe('sans délégation', () => {
    it('un Organisateur et un Admin restent refusés (403)', async () => {
      await as(delegateToken).get('').expect(403);
      await as(adminToken).get('').expect(403);
      await as(delegateToken).post('', newUser('x@test.com')).expect(403);
    });
  });

  it('un super admin dont le jeton ne porte que SUPER_ADMIN garde l’accès', async () => {
    const superAdminOnly = getAuthHelper().generateToken(1, 'admin@test.com', [Role.SUPER_ADMIN]);
    await as(superAdminOnly).get('').expect(200);
    await as(superAdminOnly).get(`/${DELEGATE_ID}`).expect(200);
  });

  describe('attribution par le super admin', () => {
    it('refuse une fédération absente du compte (400)', async () => {
      await as(superAdminToken)
        .put(`/${DELEGATE_ID}/delegations`, { delegations: [{ fede: 'UFOLEP', depts: ['31'] }] })
        .expect(400);
    });

    it('refuse un code de département invalide (400)', async () => {
      await as(superAdminToken)
        .patch(`/${DELEGATE_ID}`, { federations: ['UFOLEP'] })
        .expect(200);
      await as(superAdminToken)
        .put(`/${DELEGATE_ID}/delegations`, { delegations: [{ fede: 'UFOLEP', depts: ['abc'] }] })
        .expect(400);
    });

    it('enregistre les délégations et les expose (détail, liste, /auth/me)', async () => {
      await delegate([{ fede: 'UFOLEP', depts: ['32', '31'] }]);
      const expected = [{ fede: 'UFOLEP', depts: ['31', '32'] }];

      const detail = await as(superAdminToken).get(`/${DELEGATE_ID}`).expect(200);
      expect((detail.body as UserResponseDto).delegations).toEqual(expected);

      const list = await as(superAdminToken).get('?limit=100').expect(200);
      const row = (list.body as { data: UserResponseDto[] }).data.find(u => u.id === DELEGATE_ID);
      expect(row?.delegations).toEqual(expected);

      const me = await http()
        .get('/api/v2/auth/me')
        .set('Authorization', `Bearer ${delegateToken}`)
        .expect(200);
      expect((me.body as { delegations: { fede: string; depts: string[] }[] }).delegations).toEqual(
        expect.arrayContaining([expect.objectContaining({ fede: 'UFOLEP' })]),
      );
    });

    it('un délégué ne peut ni lire ni écrire les délégations (403)', async () => {
      await delegate([{ fede: 'UFOLEP', depts: ['31'] }]);
      await as(delegateToken).get(`/${DELEGATE_ID}/delegations`).expect(403);
      await as(delegateToken)
        .put(`/${DELEGATE_ID}/delegations`, { delegations: [{ fede: 'UFOLEP', depts: [] }] })
        .expect(403);
    });

    it('retirer la fédération du compte supprime la délégation', async () => {
      await delegate([{ fede: 'UFOLEP', depts: ['31'] }]);
      await as(superAdminToken)
        .patch(`/${DELEGATE_ID}`, { federations: ['FSGT'] })
        .expect(200);
      const res = await as(superAdminToken).get(`/${DELEGATE_ID}/delegations`).expect(200);
      expect(res.body).toEqual([]);
      // Effet immédiat : le même token ne passe plus.
      await as(delegateToken).get('').expect(403);
    });

    it('retirer la délégation prend effet dès la requête suivante', async () => {
      await delegate([{ fede: 'UFOLEP', depts: ['31'] }]);
      await as(delegateToken).get('').expect(200);
      await as(superAdminToken).put(`/${DELEGATE_ID}/delegations`, { delegations: [] }).expect(200);
      await as(delegateToken).get('').expect(403);
    });
  });

  describe('le délégué est organisateur des clubs de son périmètre', () => {
    const CLUBS = '/api/v2/clubs';
    const asDelegate = (method: 'get' | 'patch', path: string) =>
      http()[method](`${CLUBS}${path}`).set('Authorization', `Bearer ${delegateToken}`);

    it('sans délégation, il ne peut modifier aucun de ces clubs', async () => {
      await asDelegate('patch', `/${clubs.u31.id}`).send({ longName: 'Renommé' }).expect(403);
    });

    it('avec « UFOLEP 31 », il modifie un club du périmètre et pas les autres', async () => {
      await delegate([{ fede: 'UFOLEP', depts: ['31'] }]);
      await asDelegate('patch', `/${clubs.u31.id}`).send({ longName: 'Club U31 bis' }).expect(200);
      await asDelegate('patch', `/${clubs.u33.id}`).send({ longName: 'Pirate' }).expect(403);
      await asDelegate('patch', `/${clubs.f31.id}`).send({ longName: 'Pirate' }).expect(403);
    });

    it('son périmètre de clubs cumule les clubs liés et les clubs délégués', async () => {
      await delegate([{ fede: 'UFOLEP', depts: ['31', '32'] }]);
      await getSeedHelper().seedUserClubs([{ userId: DELEGATE_ID, clubId: clubs.f31.id }]);
      const res = await asDelegate('get', '/me/accessible').expect(200);
      const body = res.body as { scope: string; clubIds: number[] };
      expect(body.scope).toBe('SCOPED');
      expect([...body.clubIds].sort()).toEqual([clubs.u31.id, clubs.u32.id, clubs.f31.id].sort());
    });

    it('un délégué national couvre tous les clubs de sa fédération', async () => {
      await delegate([{ fede: 'UFOLEP', depts: [] }]);
      const res = await asDelegate('get', '/me/accessible').expect(200);
      expect([...(res.body as { clubIds: number[] }).clubIds].sort()).toEqual(
        [clubs.u31.id, clubs.u32.id, clubs.u33.id].sort(),
      );
    });

    it('retirer la délégation retire aussitôt l’accès aux clubs', async () => {
      await delegate([{ fede: 'UFOLEP', depts: ['31'] }]);
      await as(superAdminToken).put(`/${DELEGATE_ID}/delegations`, { delegations: [] }).expect(200);
      await asDelegate('patch', `/${clubs.u31.id}`).send({ longName: 'Trop tard' }).expect(403);
    });
  });

  describe('autres périmètres', () => {
    it('un délégué national voit tous les départements de sa fédération', async () => {
      await delegate([{ fede: 'UFOLEP', depts: [] }]);
      await seedOrga('u31@test.com', [clubs.u31.id]);
      await seedOrga('u33@test.com', [clubs.u33.id]);
      await seedOrga('f31@test.com', [clubs.f31.id]);
      expect((await listEmails(delegateToken)).sort()).toEqual(['u31@test.com', 'u33@test.com']);
    });

    it('un délégué multi-fédérations cumule ses périmètres', async () => {
      await delegate([
        { fede: 'UFOLEP', depts: ['33'] },
        { fede: 'FSGT', depts: ['31'] },
      ]);
      await seedOrga('u31@test.com', [clubs.u31.id]);
      await seedOrga('u33@test.com', [clubs.u33.id]);
      const mixed = await seedOrga('f31-u33@test.com', [clubs.f31.id, clubs.u33.id]);
      expect((await listEmails(delegateToken)).sort()).toEqual([
        'f31-u33@test.com',
        'u33@test.com',
      ]);
      const detail = await as(delegateToken).get(`/${mixed}`).expect(200);
      expect((detail.body as UserResponseDto).management).toBe('full');
    });
  });

  it('supprimer un compte supprime ses délégations (cascade)', async () => {
    const res = await as(superAdminToken)
      .post('', newUser('ephemere@test.com', { roles: ['ADMIN'], federations: ['UFOLEP'] }))
      .expect(201);
    const id = (res.body as UserResponseDto).id;
    await as(superAdminToken)
      .put(`/${id}/delegations`, { delegations: [{ fede: 'UFOLEP', depts: [] }] })
      .expect(200);
    await as(superAdminToken).delete(`/${id}`).expect(200);
    const rows: unknown[] = await getApp()
      .get(DataSource)
      .query('SELECT 1 FROM "user_delegation" WHERE user_id = $1', [id]);
    expect(rows).toHaveLength(0);
  });

  /**
   * Le schéma e2e sort de `synchronize()`. On vérifie que la migration produit
   * les mêmes colonnes et la même règle de suppression en cascade.
   */
  it('la migration crée la même table que synchronize', async () => {
    const dataSource = getApp().get(DataSource);
    const describeTable = async (): Promise<unknown[]> =>
      dataSource.query(
        `SELECT column_name, data_type, udt_name, is_nullable, column_default,
                character_maximum_length
           FROM information_schema.columns
          WHERE table_name = 'user_delegation'
          ORDER BY column_name`,
      );
    const describeCascade = async (): Promise<unknown[]> =>
      dataSource.query(
        `SELECT confdeltype FROM pg_constraint
          WHERE conrelid = 'user_delegation'::regclass AND contype = 'f'`,
      );
    const fromSynchronize = await describeTable();
    const cascadeFromSynchronize = await describeCascade();
    expect(fromSynchronize).toHaveLength(3);

    const migration = new AddUserDelegation1799000000000();
    const qr = dataSource.createQueryRunner();
    try {
      await migration.down(qr);
      expect(await describeTable()).toHaveLength(0);
      await migration.up(qr);
    } finally {
      await qr.release();
    }
    expect(await describeTable()).toEqual(fromSynchronize);
    expect(await describeCascade()).toEqual(cascadeFromSynchronize);
  });
});
