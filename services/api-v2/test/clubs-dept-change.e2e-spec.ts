import * as request from 'supertest';
import { DataSource } from 'typeorm';

import { ClubEntity } from '../src/clubs/entities/club.entity';
import { Federation } from '../src/common/enums';
import { getApp, getAuthHelper, getSeedHelper } from './setup-e2e';

/**
 * Le département d'un club décide de quel délégué gère ses comptes. Son format
 * est contrôlé, et seuls peuvent le changer : un Admin, un délégué qui couvre
 * l'ancien et le nouveau département, ou le seul compte rattaché au club.
 *
 * L'Organisateur seedé (id 2) joue l'organisateur rattaché puis le délégué ;
 * le compte mobile seedé (id 3) sert de second compte rattaché.
 */
describe('Clubs — changement de département (e2e)', () => {
  const API = '/api/v2/clubs';
  const ORGA_ID = 2;
  const OTHER_ID = 3;
  let adminToken: string;
  let orgaToken: string;
  let club: ClubEntity;

  const http = () => request(getApp().getHttpServer());
  const patch = (token: string, body: object) =>
    http().patch(`${API}/${club.id}`).set('Authorization', `Bearer ${token}`).send(body);
  const db = () => getApp().get(DataSource);
  const link = (userId: number) =>
    db().query('INSERT INTO user_club (user_id, club_id) VALUES ($1, $2)', [userId, club.id]);
  const delegate = (depts: string) =>
    db().query(`INSERT INTO user_delegation (user_id, fede, depts) VALUES ($1, 'UFOLEP', $2)`, [
      ORGA_ID,
      depts,
    ]);

  beforeAll(() => {
    adminToken = getAuthHelper().getAdminToken();
    orgaToken = getAuthHelper().getOrgaToken();
  });

  beforeEach(async () => {
    const repo = db().getRepository(ClubEntity);
    club = await repo.save(
      repo.create({ shortName: 'U31', longName: 'Club U31', fede: Federation.UFOLEP, dept: '31' }),
    );
  });

  afterEach(async () => {
    await db().query('DELETE FROM "user_delegation"');
    await getSeedHelper().cleanUserClubs();
    await getSeedHelper().cleanClubs();
  });

  describe('format', () => {
    it('refuse un département hors format à la création (400)', async () => {
      await http()
        .post(API)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ longName: 'Club ZZ', fede: 'UFOLEP', dept: 'zz' })
        .expect(400);
    });

    it('refuse un département hors format à la modification (400), même pour un admin', async () => {
      await patch(adminToken, { dept: 'zz' }).expect(400);
      await patch(adminToken, { dept: '2a' }).expect(400);
    });

    it('accepte la Corse et les départements à trois chiffres', async () => {
      await patch(adminToken, { dept: '2A' }).expect(200);
      const res = await patch(adminToken, { dept: '971' }).expect(200);
      expect((res.body as ClubEntity).dept).toBe('971');
    });
  });

  describe('organisateur rattaché', () => {
    it('seul compte rattaché : il corrige le département', async () => {
      await link(ORGA_ID);
      const res = await patch(orgaToken, { dept: '32' }).expect(200);
      expect((res.body as ClubEntity).dept).toBe('32');
    });

    it('club à plusieurs comptes : refusé (403), le département ne bouge pas', async () => {
      await link(ORGA_ID);
      await link(OTHER_ID);
      await patch(orgaToken, { dept: '32' }).expect(403);
      const reloaded = await db().getRepository(ClubEntity).findOneByOrFail({ id: club.id });
      expect(reloaded.dept).toBe('31');
    });

    it('club à plusieurs comptes : les autres champs restent modifiables, département renvoyé inchangé', async () => {
      await link(ORGA_ID);
      await link(OTHER_ID);
      const res = await patch(orgaToken, { shortName: 'U31B', dept: '31' }).expect(200);
      expect((res.body as ClubEntity).shortName).toBe('U31B');
    });
  });

  describe('délégué', () => {
    it('couvre l’ancien et le nouveau département : autorisé, même sur un club à plusieurs comptes', async () => {
      await delegate('{31,32}');
      await link(OTHER_ID);
      await patch(orgaToken, { dept: '32' }).expect(200);
    });

    it('ne couvre pas le nouveau département : refusé (403)', async () => {
      await delegate('{31,32}');
      await link(OTHER_ID);
      await patch(orgaToken, { dept: '33' }).expect(403);
    });

    it('délégué national : déplace le club dans toute sa fédération', async () => {
      await delegate('{}');
      await link(OTHER_ID);
      await patch(orgaToken, { dept: '75' }).expect(200);
    });
  });

  it('un admin change le département d’un club à plusieurs comptes', async () => {
    await link(ORGA_ID);
    await link(OTHER_ID);
    await patch(adminToken, { dept: '32' }).expect(200);
  });
});
