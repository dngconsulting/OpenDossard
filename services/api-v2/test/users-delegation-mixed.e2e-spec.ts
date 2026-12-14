import { DataSource } from 'typeorm';

import { ClubEntity } from '../src/clubs/entities/club.entity';
import { UserResponseDto } from '../src/users/dto/user-response.dto';
import { useDelegationFixture } from './helpers/users-delegation.fixture';
import { getApp } from './setup-e2e';

/**
 * Comptes qui ne relèvent pas seulement du délégué (délégués d'une autre
 * fédération, clubs hors périmètre) et ajout de la fédération au compte lors
 * d'un rattachement. Suite de `users-delegation.e2e-spec.ts`.
 */
describe('Users — délégation : comptes mixtes et fédérations (e2e)', () => {
  const fx = useDelegationFixture();
  const { clubs, as, seedOrga, delegate, listEmails } = fx;
  let superAdminToken: string;
  let delegateToken: string;

  beforeAll(() => {
    superAdminToken = fx.tokens.superAdmin;
    delegateToken = fx.tokens.delegate;
  });

  describe('délégué UFOLEP 31 face à un compte délégué en FSGT', () => {
    const idsOf = (body: unknown) => (body as ClubEntity[]).map(c => c.id).sort();

    /** Organisateur rattaché à `clubIds`, puis délégué national FSGT. */
    const seedFsgtDelegate = async (email: string, clubIds: number[]): Promise<number> => {
      const id = await seedOrga(email, clubIds);
      await as(superAdminToken)
        .patch(`/${id}`, { federations: ['FSGT', 'UFOLEP'] })
        .expect(200);
      await as(superAdminToken)
        .put(`/${id}/delegations`, { delegations: [{ fede: 'FSGT', depts: [] }] })
        .expect(200);
      return id;
    };

    beforeEach(async () => {
      await delegate([{ fede: 'UFOLEP', depts: ['31'] }]);
    });

    it('le voit dans sa liste et dans le détail', async () => {
      const id = await seedFsgtDelegate('u1@test.com', [clubs.u31.id]);
      expect(await listEmails(delegateToken)).toEqual(['u1@test.com']);
      await as(delegateToken).get(`/${id}`).expect(200);
    });

    it('ne gère que ses rattachements, même si tous ses clubs sont dans le périmètre', async () => {
      const id = await seedFsgtDelegate('u1@test.com', [clubs.u31.id]);

      const list = await as(delegateToken).get('?limit=100').expect(200);
      expect((list.body as { data: UserResponseDto[] }).data[0].management).toBe('clubs');
      const detail = await as(delegateToken).get(`/${id}`).expect(200);
      expect((detail.body as UserResponseDto).management).toBe('clubs');

      await as(delegateToken).patch(`/${id}`, { firstName: 'Pirate' }).expect(403);
      await as(delegateToken)
        .post(`/${id}/reset-password`, { newPassword: 'pirate-123' })
        .expect(403);
      await as(delegateToken).delete(`/${id}`).expect(403);
      await as(superAdminToken).get(`/${id}`).expect(200);
    });

    it('ne voit ni ses clubs FSGT, ni sa fédération FSGT, ni sa délégation', async () => {
      const id = await seedFsgtDelegate('u1@test.com', [clubs.u31.id, clubs.u33.id, clubs.f31.id]);

      // Toute la fédération UFOLEP est visible (le 33 aussi), rien de la FSGT.
      const seen = await as(delegateToken).get(`/${id}/clubs`).expect(200);
      expect(idsOf(seen.body)).toEqual([clubs.u31.id, clubs.u33.id].sort());

      const detail = (await as(delegateToken).get(`/${id}`).expect(200)).body as UserResponseDto;
      expect(detail.federations).toEqual(['UFOLEP']);
      expect(detail.delegations).toBeUndefined();
      const listed = (await as(delegateToken).get('?limit=100').expect(200)).body as {
        data: UserResponseDto[];
      };
      expect(listed.data[0].federations).toEqual(['UFOLEP']);
      expect(listed.data[0].delegations).toBeUndefined();
      await as(delegateToken).get(`/${id}/delegations`).expect(403);
    });

    it('ne peut pas retirer un club FSGT : il est conservé d’office', async () => {
      const id = await seedFsgtDelegate('u1@test.com', [clubs.u31.id, clubs.u33.id, clubs.f31.id]);

      // Il renvoie exactement ce qu'il voit : rien ne bouge.
      const same = await as(delegateToken)
        .put(`/${id}/clubs`, { clubIds: [clubs.u31.id, clubs.u33.id] })
        .expect(200);
      const body = same.body as { clubs: ClubEntity[]; added: number[]; removed: number[] };
      expect(body.added).toEqual([]);
      expect(body.removed).toEqual([]);
      // La réponse non plus ne montre pas le club FSGT.
      expect(idsOf(body.clubs)).toEqual([clubs.u31.id, clubs.u33.id].sort());

      const all = await as(superAdminToken).get(`/${id}/clubs`).expect(200);
      expect(idsOf(all.body)).toEqual([clubs.u31.id, clubs.u33.id, clubs.f31.id].sort());
    });

    it('retire un club de son périmètre sans toucher aux clubs FSGT', async () => {
      const id = await seedFsgtDelegate('u1@test.com', [clubs.u31.id, clubs.u33.id, clubs.f31.id]);

      const res = await as(delegateToken)
        .put(`/${id}/clubs`, { clubIds: [clubs.u33.id] })
        .expect(200);
      expect((res.body as { removed: number[] }).removed).toEqual([clubs.u31.id]);

      const all = await as(superAdminToken).get(`/${id}/clubs`).expect(200);
      expect(idsOf(all.body)).toEqual([clubs.u33.id, clubs.f31.id].sort());
    });

    it('voit un club UFOLEP d’un autre département mais ne peut pas le retirer', async () => {
      const id = await seedFsgtDelegate('u1@test.com', [clubs.u31.id, clubs.u33.id]);
      await as(delegateToken)
        .put(`/${id}/clubs`, { clubIds: [clubs.u31.id] })
        .expect(403);
      const all = await as(superAdminToken).get(`/${id}/clubs`).expect(200);
      expect(idsOf(all.body)).toEqual([clubs.u31.id, clubs.u33.id].sort());
    });

    it('ne peut pas lui rattacher un club FSGT', async () => {
      const id = await seedFsgtDelegate('u1@test.com', [clubs.u31.id]);
      await as(delegateToken)
        .put(`/${id}/clubs`, { clubIds: [clubs.u31.id, clubs.f31.id] })
        .expect(403);
    });

    it('un compte délégué en FSGT sans aucun club UFOLEP 31 reste invisible', async () => {
      const id = await seedFsgtDelegate('u1@test.com', [clubs.f31.id, clubs.u33.id]);
      expect(await listEmails(delegateToken)).toEqual([]);
      await as(delegateToken).get(`/${id}`).expect(403);
      await as(delegateToken).get(`/${id}/clubs`).expect(403);
    });

    it('un délégué UFOLEP d’un autre département reste invisible', async () => {
      const other = await seedOrga('delegue-33@test.com', [clubs.u31.id]);
      await as(superAdminToken)
        .patch(`/${other}`, { federations: ['UFOLEP'] })
        .expect(200);
      await as(superAdminToken)
        .put(`/${other}/delegations`, { delegations: [{ fede: 'UFOLEP', depts: ['33'] }] })
        .expect(200);

      expect(await listEmails(delegateToken)).toEqual([]);
      await as(delegateToken).get(`/${other}`).expect(403);
      await as(delegateToken).put(`/${other}/clubs`, { clubIds: [] }).expect(403);
    });

    it('un compte délégué à la fois en FSGT et en UFOLEP reste invisible', async () => {
      const id = await seedFsgtDelegate('u1@test.com', [clubs.u31.id]);
      await as(superAdminToken)
        .put(`/${id}/delegations`, {
          delegations: [
            { fede: 'FSGT', depts: [] },
            { fede: 'UFOLEP', depts: ['33'] },
          ],
        })
        .expect(200);
      expect(await listEmails(delegateToken)).toEqual([]);
      await as(delegateToken).get(`/${id}`).expect(403);
    });

    it('retirer la délégation FSGT du compte lui rend la gestion complète', async () => {
      const id = await seedFsgtDelegate('u1@test.com', [clubs.u31.id]);
      await as(superAdminToken).put(`/${id}/delegations`, { delegations: [] }).expect(200);
      const detail = await as(delegateToken).get(`/${id}`).expect(200);
      expect((detail.body as UserResponseDto).management).toBe('full');
    });
  });

  /** Un délégué a autorité sur sa fédération : il la donne au compte en lui rattachant un club. */
  describe('rattacher un club ajoute la fédération au compte', () => {
    const federationsOf = async (id: number): Promise<string[]> =>
      ((await as(superAdminToken).get(`/${id}`).expect(200)).body as UserResponseDto).federations;

    /** Compte FSGT, déjà rattaché à un club FSGT et (données anciennes) au club UFOLEP 31. */
    const seedFsgtAccount = async (email: string): Promise<number> => {
      const id = await seedOrga(email, [clubs.f31.id, clubs.u31.id]);
      await getApp()
        .get(DataSource)
        .query(`UPDATE "user" SET federations = '{FSGT}' WHERE id = $1`, [id]);
      return id;
    };

    beforeEach(async () => {
      await delegate([{ fede: 'UFOLEP', depts: ['31', '32'] }]);
    });

    it('le compte ne portait que FSGT : il reçoit UFOLEP et le club', async () => {
      const id = await seedFsgtAccount('fsgt@test.com');
      expect(await federationsOf(id)).toEqual(['FSGT']);

      const res = await as(delegateToken)
        .put(`/${id}/clubs`, { clubIds: [clubs.u31.id, clubs.u32.id] })
        .expect(200);
      expect((res.body as { added: number[] }).added).toEqual([clubs.u32.id]);

      expect(await federationsOf(id)).toEqual(['FSGT', 'UFOLEP']);
      const all = await as(superAdminToken).get(`/${id}/clubs`).expect(200);
      expect((all.body as ClubEntity[]).map(c => c.id).sort()).toEqual(
        [clubs.f31.id, clubs.u31.id, clubs.u32.id].sort(),
      );
      // Le délégué, lui, ne connaît toujours que sa fédération.
      const seen = (await as(delegateToken).get(`/${id}`).expect(200)).body as UserResponseDto;
      expect(seen.federations).toEqual(['UFOLEP']);
    });

    it('le même ajout par un super admin reste refusé (409)', async () => {
      const id = await seedFsgtAccount('fsgt@test.com');
      await as(superAdminToken)
        .put(`/${id}/clubs`, { clubIds: [clubs.f31.id, clubs.u31.id, clubs.u32.id] })
        .expect(409);
      expect(await federationsOf(id)).toEqual(['FSGT']);
    });

    it('un retrait seul ne change pas les fédérations du compte', async () => {
      const id = await seedOrga('fsgt@test.com', [clubs.f31.id, clubs.u31.id, clubs.u32.id]);
      await getApp()
        .get(DataSource)
        .query(`UPDATE "user" SET federations = '{FSGT}' WHERE id = $1`, [id]);
      await as(delegateToken)
        .put(`/${id}/clubs`, { clubIds: [clubs.u31.id] })
        .expect(200);
      expect(await federationsOf(id)).toEqual(['FSGT']);
    });

    it('un compte qui porte déjà la fédération la garde telle quelle', async () => {
      const id = await seedOrga('ufolep@test.com', [clubs.u31.id]);
      await as(superAdminToken)
        .patch(`/${id}`, { federations: ['UFOLEP'] })
        .expect(200);
      await as(delegateToken)
        .put(`/${id}/clubs`, { clubIds: [clubs.u31.id, clubs.u32.id] })
        .expect(200);
      expect(await federationsOf(id)).toEqual(['UFOLEP']);
    });

    it('un compte sans fédération (= toutes) reste sans fédération', async () => {
      const id = await seedOrga('libre@test.com', [clubs.u31.id]);
      await as(delegateToken)
        .put(`/${id}/clubs`, { clubIds: [clubs.u31.id, clubs.u32.id] })
        .expect(200);
      expect(await federationsOf(id)).toEqual([]);
    });

    it('un ajout refusé (club hors périmètre) ne touche pas aux fédérations', async () => {
      const id = await seedFsgtAccount('fsgt@test.com');
      await as(delegateToken)
        .put(`/${id}/clubs`, { clubIds: [clubs.u31.id, clubs.u33.id] })
        .expect(403);
      expect(await federationsOf(id)).toEqual(['FSGT']);
    });

    it('rattacher un compte existant par son e-mail lui ajoute aussi la fédération', async () => {
      // u1 : organisateur et délégué FSGT, sans aucun club UFOLEP pour l'instant.
      const id = await seedOrga('u1@test.com', [clubs.f31.id]);
      await as(superAdminToken)
        .patch(`/${id}`, { federations: ['FSGT'] })
        .expect(200);
      await as(superAdminToken)
        .put(`/${id}/delegations`, { delegations: [{ fede: 'FSGT', depts: [] }] })
        .expect(200);

      const res = await as(delegateToken)
        .post('/link', { email: 'u1@test.com', clubIds: [clubs.u31.id] })
        .expect(200);
      const linked = res.body as UserResponseDto;
      expect(linked.id).toBe(id);
      expect(linked.management).toBe('clubs');
      expect(linked.federations).toEqual(['UFOLEP']);

      expect(await federationsOf(id)).toEqual(['FSGT', 'UFOLEP']);
      // Sa délégation FSGT n'a pas bougé.
      const delegations = await as(superAdminToken).get(`/${id}/delegations`).expect(200);
      expect(delegations.body).toEqual([{ fede: 'FSGT', depts: [] }]);
    });

    it('rattacher par e-mail un délégué de la même fédération reste refusé (409)', async () => {
      const id = await seedOrga('delegue-ufolep@test.com', [clubs.u33.id]);
      await as(superAdminToken)
        .patch(`/${id}`, { federations: ['UFOLEP'] })
        .expect(200);
      await as(superAdminToken)
        .put(`/${id}/delegations`, { delegations: [{ fede: 'UFOLEP', depts: ['33'] }] })
        .expect(200);
      await as(delegateToken)
        .post('/link', { email: 'delegue-ufolep@test.com', clubIds: [clubs.u31.id] })
        .expect(409);
      const status = await as(delegateToken)
        .post('/email-status', { email: 'delegue-ufolep@test.com' })
        .expect(200);
      expect(status.body).toEqual({ status: 'unavailable' });
    });
  });
});
