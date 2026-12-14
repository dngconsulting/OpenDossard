import * as request from 'supertest';
import { DataSource } from 'typeorm';

import { ClubManagerDto } from '../src/clubs/dto/club-manager.dto';
import { ClubEntity } from '../src/clubs/entities/club.entity';
import { Federation } from '../src/common/enums';
import { getApp, getAuthHelper, getSeedHelper } from './setup-e2e';

/**
 * `GET /clubs/:id/managers` : comptes rattachés au club et délégués qui le
 * couvrent, visibles de tout Admin ou Organisateur (même sans droits sur le
 * club), jamais d'un compte mobile.
 *
 * L'Organisateur seedé (id 2) joue tour à tour l'organisateur rattaché, le
 * délégué et le compte sans droit sur le club.
 */
describe('Clubs — gestionnaires (e2e)', () => {
  const ORGA_ID = 2;
  let adminToken: string;
  let orgaToken: string;
  let u31: ClubEntity;
  let f31: ClubEntity;

  const http = () => request(getApp().getHttpServer());
  const managers = (token: string, clubId: number) =>
    http().get(`/api/v2/clubs/${clubId}/managers`).set('Authorization', `Bearer ${token}`);
  const db = () => getApp().get(DataSource);

  beforeAll(() => {
    adminToken = getAuthHelper().getAdminToken();
    orgaToken = getAuthHelper().getOrgaToken();
  });

  beforeEach(async () => {
    const repo = db().getRepository(ClubEntity);
    const make = (shortName: string, fede: Federation, dept: string) =>
      repo.save(repo.create({ shortName, longName: `Club ${shortName}`, fede, dept }));
    u31 = await make('U31', Federation.UFOLEP, '31');
    f31 = await make('F31', Federation.FSGT, '31');
  });

  afterEach(async () => {
    await db().query('DELETE FROM "user_delegation"');
    await getSeedHelper().cleanUserClubs();
    await getSeedHelper().cleanClubs();
  });

  it('répond à un organisateur sans droit sur le club, refuse un compte mobile (403)', async () => {
    const res = await managers(orgaToken, u31.id).expect(200);
    expect(res.body).toEqual([]);
    await managers(getAuthHelper().getMobileToken(), u31.id).expect(403);
  });

  it('liste le compte rattaché, sans le marquer délégué', async () => {
    await db().query('INSERT INTO user_club (user_id, club_id) VALUES ($1, $2)', [ORGA_ID, u31.id]);

    const res = await managers(orgaToken, u31.id).expect(200);
    const list = res.body as ClubManagerDto[];
    expect(list).toHaveLength(1);
    expect(list[0]).toEqual(
      expect.objectContaining({
        id: ORGA_ID,
        email: 'orga@test.com',
        delegate: false,
        linked: true,
      }),
    );
    // Liste blanche : ni rôles, ni téléphone, ni mot de passe.
    expect(Object.keys(list[0]).sort()).toEqual([
      'delegate',
      'email',
      'firstName',
      'id',
      'lastName',
      'linked',
    ]);
  });

  it('liste le délégué qui couvre le club, pas celui d’un autre département ou d’une autre fédération', async () => {
    await db().query(
      `INSERT INTO user_delegation (user_id, fede, depts) VALUES ($1, 'UFOLEP', '{31}')`,
      [ORGA_ID],
    );

    const covered = await managers(adminToken, u31.id).expect(200);
    expect(covered.body).toEqual([
      expect.objectContaining({ id: ORGA_ID, delegate: true, linked: false }),
    ]);

    const otherFede = await managers(adminToken, f31.id).expect(200);
    expect(otherFede.body).toEqual([]);

    await db().query(`UPDATE user_delegation SET depts = '{32}' WHERE user_id = $1`, [ORGA_ID]);
    const otherDept = await managers(adminToken, u31.id).expect(200);
    expect(otherDept.body).toEqual([]);
  });

  it('un délégué national (aucun département) couvre tous les clubs de sa fédération', async () => {
    await db().query(
      `INSERT INTO user_delegation (user_id, fede, depts) VALUES ($1, 'UFOLEP', '{}')`,
      [ORGA_ID],
    );
    const res = await managers(adminToken, u31.id).expect(200);
    expect(res.body).toEqual([expect.objectContaining({ id: ORGA_ID, delegate: true })]);
  });

  it('répond 404 pour un club inconnu (admin)', async () => {
    await managers(adminToken, 999999).expect(404);
  });
});
