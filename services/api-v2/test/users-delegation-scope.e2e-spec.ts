import { DataSource } from 'typeorm';

import { ClubEntity } from '../src/clubs/entities/club.entity';
import { Role } from '../src/common/enums';
import { UserResponseDto } from '../src/users/dto/user-response.dto';
import { useDelegationFixture } from './helpers/users-delegation.fixture';
import { getApp, getSeedHelper } from './setup-e2e';

/**
 * Ce qu'un délégué UFOLEP 31 voit et fait sur les comptes de son périmètre :
 * liste, création, modification, mot de passe, suppression, rattachements.
 * Suite de `users-delegation.e2e-spec.ts`.
 */
describe('Users — délégation : le délégué sur son périmètre (e2e)', () => {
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

  describe('délégué UFOLEP 31', () => {
    beforeEach(async () => {
      await delegate([{ fede: 'UFOLEP', depts: ['31'] }]);
    });

    it('ne liste que les comptes Organisateur de son périmètre', async () => {
      await seedOrga('dans@test.com', [clubs.u31.id]);
      await seedOrga('mixte@test.com', [clubs.u31.id, clubs.f31.id]);
      await seedOrga('autre-dept@test.com', [clubs.u33.id]);
      await seedOrga('autre-fede@test.com', [clubs.f31.id]);
      // Un admin rattaché à un club du périmètre reste invisible.
      const admin = await as(superAdminToken)
        .post('', newUser('admin-club@test.com', { roles: ['ADMIN'] }))
        .expect(201);
      await as(superAdminToken)
        .put(`/${(admin.body as UserResponseDto).id}/clubs`, { clubIds: [clubs.u31.id] })
        .expect(200);

      const emails = await listEmails(delegateToken);
      expect(emails.sort()).toEqual(['dans@test.com', 'mixte@test.com']);
    });

    it('indique le niveau de gestion de chaque compte', async () => {
      await seedOrga('dans@test.com', [clubs.u31.id]);
      await seedOrga('mixte@test.com', [clubs.u31.id, clubs.f31.id]);
      const res = await as(delegateToken).get('?limit=100').expect(200);
      const byEmail = new Map(
        (res.body as { data: UserResponseDto[] }).data.map(u => [u.email, u.management]),
      );
      expect(byEmail.get('dans@test.com')).toBe('full');
      expect(byEmail.get('mixte@test.com')).toBe('clubs');
    });

    it('ne se voit pas lui-même, ni un autre délégué de sa fédération', async () => {
      await getSeedHelper().seedUserClubs([{ userId: DELEGATE_ID, clubId: clubs.u31.id }]);
      const other = await seedOrga('autre-delegue@test.com', [clubs.u31.id]);
      await as(superAdminToken)
        .patch(`/${other}`, { federations: ['UFOLEP'] })
        .expect(200);
      await as(superAdminToken)
        .put(`/${other}/delegations`, { delegations: [{ fede: 'UFOLEP', depts: ['31'] }] })
        .expect(200);

      expect(await listEmails(delegateToken)).toEqual([]);
      await as(delegateToken).get(`/${other}`).expect(403);
      await as(delegateToken).patch(`/${other}`, { firstName: 'Pirate' }).expect(403);
    });

    it('crée un Organisateur rattaché à un club de son périmètre', async () => {
      const res = await as(delegateToken)
        .post('', newUser('nouveau@test.com', { clubIds: [clubs.u31.id] }))
        .expect(201);
      const created = res.body as UserResponseDto;
      expect(created.roles).toBe(Role.ORGANISATEUR);
      expect(created.management).toBe('full');

      const linked = await as(delegateToken).get(`/${created.id}/clubs`).expect(200);
      expect((linked.body as ClubEntity[]).map(c => c.id)).toEqual([clubs.u31.id]);
    });

    it('le compte créé porte la fédération de ses clubs, quoi que l’appel envoie', async () => {
      const res = await as(delegateToken)
        .post('', newUser('fede@test.com', { clubIds: [clubs.u31.id], federations: ['FSGT'] }))
        .expect(201);

      const detail = await as(superAdminToken)
        .get(`/${(res.body as UserResponseDto).id}`)
        .expect(200);
      expect((detail.body as UserResponseDto).federations).toEqual(['UFOLEP']);
    });

    it('refuse une création sans club, ou avec un club hors périmètre', async () => {
      await as(delegateToken).post('', newUser('sans-club@test.com')).expect(400);
      await as(delegateToken)
        .post('', newUser('hors@test.com', { clubIds: [clubs.u33.id] }))
        .expect(403);
      await as(delegateToken)
        .post('', newUser('fsgt@test.com', { clubIds: [clubs.u31.id, clubs.f31.id] }))
        .expect(403);
      expect(await listEmails(superAdminToken)).not.toEqual(
        expect.arrayContaining(['sans-club@test.com', 'hors@test.com', 'fsgt@test.com']),
      );
    });

    it('refuse de créer autre chose qu’un Organisateur', async () => {
      await as(delegateToken)
        .post('', newUser('admin@nouveau.com', { clubIds: [clubs.u31.id], roles: ['ADMIN'] }))
        .expect(403);
    });

    it('refuse (409) de créer un compte dont l’e-mail est déjà pris, sans le rattacher', async () => {
      const existingId = await seedOrga('existant@test.com', [clubs.f31.id]);

      await as(delegateToken)
        .post('', newUser('existant@test.com', { firstName: 'Autre', clubIds: [clubs.u31.id] }))
        .expect(409);

      const clubsAfter = await as(superAdminToken).get(`/${existingId}/clubs`).expect(200);
      expect((clubsAfter.body as ClubEntity[]).map(c => c.id)).toEqual([clubs.f31.id]);
      await as(delegateToken).get(`/${existingId}`).expect(403);
    });

    describe('ajout par l’e-mail d’abord', () => {
      const status = async (token: string, email: string): Promise<string> => {
        const res = await as(token).post('/email-status', { email }).expect(200);
        return (res.body as { status: string }).status;
      };

      it('adresse inconnue : « new »', async () => {
        expect(await status(delegateToken, 'inconnu@test.com')).toBe('new');
      });

      it('Organisateur ayant un club, même hors périmètre : « linkable »', async () => {
        await seedOrga('existant@test.com', [clubs.f31.id]);
        expect(await status(delegateToken, 'existant@test.com')).toBe('linkable');
      });

      it('compte non rattachable : « unavailable », sans autre information', async () => {
        // Admin, Organisateur sans club, le délégué lui-même.
        await as(superAdminToken)
          .post('', newUser('sans-club@test.com', { roles: ['ORGANISATEUR'] }))
          .expect(201);
        const res = await as(delegateToken)
          .post('/email-status', { email: 'admin@test.com' })
          .expect(200);
        expect(res.body).toEqual({ status: 'unavailable' });
        expect(await status(delegateToken, 'sans-club@test.com')).toBe('unavailable');
        expect(await status(delegateToken, 'orga@test.com')).toBe('unavailable');
      });

      it('refuse une adresse invalide (400) et un compte sans délégation (403)', async () => {
        await as(delegateToken).post('/email-status', { email: 'pas-un-email' }).expect(400);
        await as(adminToken).post('/email-status', { email: 'inconnu@test.com' }).expect(403);
        await as(adminToken)
          .post('/link', { email: 'inconnu@test.com', clubIds: [clubs.u31.id] })
          .expect(403);
      });

      it('super admin : « new » ou « unavailable », et pas de rattachement par cette route', async () => {
        await seedOrga('existant@test.com', [clubs.f31.id]);
        expect(await status(superAdminToken, 'inconnu@test.com')).toBe('new');
        expect(await status(superAdminToken, 'existant@test.com')).toBe('unavailable');
        await as(superAdminToken)
          .post('/link', { email: 'existant@test.com', clubIds: [clubs.u31.id] })
          .expect(403);
      });

      it('rattache le compte existant à ses clubs, sans toucher à son identité ni à son mot de passe', async () => {
        const existingId = await seedOrga('existant@test.com', [clubs.f31.id]);
        await as(delegateToken).get(`/${existingId}`).expect(403);

        const res = await as(delegateToken)
          .post('/link', { email: 'existant@test.com', clubIds: [clubs.u31.id] })
          .expect(200);
        const linked = res.body as UserResponseDto;
        expect(linked.id).toBe(existingId);
        expect(linked.management).toBe('clubs');
        expect(linked.firstName).toBe('Prénom');
        await http()
          .post('/api/v2/auth/login')
          .send({ email: 'existant@test.com', password: 'password123' })
          .expect(res2 => expect([200, 201]).toContain(res2.status));

        const clubsAfter = await as(superAdminToken).get(`/${existingId}/clubs`).expect(200);
        expect((clubsAfter.body as ClubEntity[]).map(c => c.id).sort()).toEqual(
          [clubs.u31.id, clubs.f31.id].sort(),
        );
        // Le compte est maintenant dans la liste du délégué.
        expect(await listEmails(delegateToken)).toContain('existant@test.com');
      });

      it('refuse (409) de rattacher une adresse inconnue ou un compte non rattachable', async () => {
        // Sans ce refus, un compte sans club passerait en gestion complète
        // (mot de passe, identité, suppression) dès ce premier rattachement.
        const res = await as(superAdminToken)
          .post('', newUser('sans-club@test.com', { roles: ['ORGANISATEUR'] }))
          .expect(201);
        const id = (res.body as UserResponseDto).id;
        const link = (email: string) =>
          as(delegateToken).post('/link', { email, clubIds: [clubs.u31.id] });

        await link('inconnu@test.com').expect(409);
        await link('admin@test.com').expect(409);
        await link('sans-club@test.com').expect(409);

        const linked = await as(superAdminToken).get(`/${id}/clubs`).expect(200);
        expect(linked.body).toEqual([]);
        await as(delegateToken).get(`/${id}`).expect(403);
        await as(delegateToken)
          .post(`/${id}/reset-password`, { newPassword: 'pirate-123' })
          .expect(403);
      });

      it('refuse un rattachement sans club (400) ou avec un club hors périmètre (403)', async () => {
        const existingId = await seedOrga('existant@test.com', [clubs.f31.id]);
        await as(delegateToken)
          .post('/link', { email: 'existant@test.com', clubIds: [] })
          .expect(400);
        await as(delegateToken)
          .post('/link', { email: 'existant@test.com', clubIds: [clubs.u33.id] })
          .expect(403);
        const clubsAfter = await as(superAdminToken).get(`/${existingId}/clubs`).expect(200);
        expect((clubsAfter.body as ClubEntity[]).map(c => c.id)).toEqual([clubs.f31.id]);
      });
    });

    it('refuse (400) une création sans e-mail, sans rattacher aucun compte', async () => {
      const { email: _email, ...withoutEmail } = newUser('ignore@test.com');
      await as(delegateToken)
        .post('', { ...withoutEmail, clubIds: [clubs.u31.id] })
        .expect(400);
      await as(delegateToken)
        .post('', { ...withoutEmail, email: 'pas-un-email', clubIds: [clubs.u31.id] })
        .expect(400);
      const rows: unknown[] = await getApp().get(DataSource).query('SELECT 1 FROM "user_club"');
      expect(rows).toHaveLength(0);
    });

    it('refuse (400) des rôles envoyés sous une autre forme qu’une liste', async () => {
      await as(delegateToken)
        .post('', newUser('roles-chaine@test.com', { clubIds: [clubs.u31.id], roles: 'ADMIN' }))
        .expect(400);
    });

    it('refuse (409) quand l’e-mail appartient à un compte non délégable', async () => {
      await as(delegateToken)
        .post('', newUser('admin@test.com', { clubIds: [clubs.u31.id] }))
        .expect(409);
    });

    it('gère entièrement un compte dont tous les clubs sont dans son périmètre', async () => {
      const id = await seedOrga('dans@test.com', [clubs.u31.id]);
      const patched = await as(delegateToken).patch(`/${id}`, { firstName: 'Modifié' }).expect(200);
      expect((patched.body as UserResponseDto).firstName).toBe('Modifié');
      await as(delegateToken)
        .post(`/${id}/reset-password`, { newPassword: 'nouveau-mdp-1' })
        .expect(res => expect([200, 201]).toContain(res.status));
      await as(delegateToken).delete(`/${id}`).expect(200);
      await as(superAdminToken).get(`/${id}`).expect(404);
    });

    it('ne peut pas changer les rôles ni les fédérations', async () => {
      const id = await seedOrga('dans@test.com', [clubs.u31.id]);
      await as(delegateToken)
        .patch(`/${id}`, { roles: ['ADMIN'] })
        .expect(403);
      await as(delegateToken)
        .patch(`/${id}`, { federations: ['UFOLEP'] })
        .expect(403);
    });

    it('sur un compte mixte, ne touche qu’aux rattachements de son périmètre', async () => {
      const id = await seedOrga('mixte@test.com', [clubs.u31.id, clubs.f31.id]);

      await as(delegateToken).patch(`/${id}`, { firstName: 'Pirate' }).expect(403);
      await as(delegateToken)
        .post(`/${id}/reset-password`, { newPassword: 'pirate-123' })
        .expect(403);
      await as(delegateToken).delete(`/${id}`).expect(403);

      // Le club FSGT lui est caché : l'omettre de la liste ne le retire pas.
      const kept = await as(delegateToken)
        .put(`/${id}/clubs`, { clubIds: [clubs.u31.id] })
        .expect(200);
      expect((kept.body as { removed: number[] }).removed).toEqual([]);
      const all = await as(superAdminToken).get(`/${id}/clubs`).expect(200);
      expect((all.body as ClubEntity[]).map(c => c.id).sort()).toEqual(
        [clubs.u31.id, clubs.f31.id].sort(),
      );
      // Ajouter un club hors périmètre : interdit.
      await as(delegateToken)
        .put(`/${id}/clubs`, { clubIds: [clubs.u31.id, clubs.f31.id, clubs.u33.id] })
        .expect(403);
      // Retirer le club UFOLEP 31 en laissant le club FSGT : autorisé.
      const res = await as(delegateToken)
        .put(`/${id}/clubs`, { clubIds: [clubs.f31.id] })
        .expect(200);
      expect((res.body as { removed: number[] }).removed).toEqual([clubs.u31.id]);
      // Le compte est sorti du périmètre.
      await as(delegateToken).get(`/${id}`).expect(403);
    });

    it('ne peut pas retirer le dernier club d’un compte entièrement géré', async () => {
      const id = await seedOrga('dans@test.com', [clubs.u31.id]);
      await as(delegateToken).put(`/${id}/clubs`, { clubIds: [] }).expect(400);
    });
  });

  /**
   * La délégation n'a de sens qu'au sein d'une fédération. u1 est simple
   * organisateur en UFOLEP et délégué en FSGT : pour le délégué UFOLEP, c'est
   * un organisateur comme un autre, dont il ne voit que le côté UFOLEP.
   */
});
