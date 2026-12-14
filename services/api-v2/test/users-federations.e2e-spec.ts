import * as request from 'supertest';
import { DataSource } from 'typeorm';

import { getApp, getAuthHelper, getSeedHelper } from './setup-e2e';
import { ClubEntity } from '../src/clubs/entities/club.entity';
import { Federation } from '../src/common/enums';
import { AddUserFederations1794000000000 } from '../src/migrations/1794000000000-AddUserFederations';
import { UserResponseDto } from '../src/users/dto/user-response.dto';

const API = '/api/v2/users';

/** Fédérations de rattachement d'un user Organisateur ou Admin. */
describe('Users — fédérations (e2e)', () => {
  let superAdminToken: string;

  const post = (body: Record<string, unknown>) =>
    request(getApp().getHttpServer())
      .post(API)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ password: 'password123', ...body });

  const patch = (id: number, body: Record<string, unknown>) =>
    request(getApp().getHttpServer())
      .patch(`${API}/${id}`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send(body);

  beforeAll(() => {
    superAdminToken = getAuthHelper().getSuperAdminToken();
  });

  afterEach(async () => {
    await getSeedHelper().cleanUsers();
    await getSeedHelper().cleanUserClubs();
    await getSeedHelper().cleanClubs();
  });

  describe('clubs rattachés', () => {
    let ufolep: ClubEntity;
    let fsgt: ClubEntity;

    const putClubs = (id: number, clubIds: number[]) =>
      request(getApp().getHttpServer())
        .put(`${API}/${id}/clubs`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ clubIds });

    beforeEach(async () => {
      const repo = getApp().get(DataSource).getRepository(ClubEntity);
      const make = (shortName: string, fede: Federation) =>
        repo.save(repo.create({ shortName, longName: `Club ${shortName}`, fede, dept: '31' }));
      ufolep = await make('UFO', Federation.UFOLEP);
      fsgt = await make('FSG', Federation.FSGT);
    });

    it('refuse (409) un club d’une autre fédération que celles du compte', async () => {
      const created = await post({
        email: 'clubs-ufolep@test.com',
        roles: ['ORGANISATEUR'],
        federations: ['UFOLEP'],
      }).expect(201);
      const { id } = created.body as UserResponseDto;

      const res = await putClubs(id, [ufolep.id, fsgt.id]).expect(409);
      expect(JSON.stringify(res.body)).toContain('Club FSG');

      // Rien n'a été rattaché, pas même le club valide.
      const linked = await request(getApp().getHttpServer())
        .get(`${API}/${id}/clubs`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .expect(200);
      expect(linked.body).toEqual([]);

      await putClubs(id, [ufolep.id]).expect(200);
    });

    it('un compte sans fédération reçoit des clubs de toutes les fédérations', async () => {
      const created = await post({ email: 'clubs-libre@test.com', roles: ['ORGANISATEUR'] }).expect(
        201,
      );
      await putClubs((created.body as UserResponseDto).id, [ufolep.id, fsgt.id]).expect(200);
    });

    const getClubIds = async (id: number): Promise<number[]> => {
      const res = await request(getApp().getHttpServer())
        .get(`${API}/${id}/clubs`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .expect(200);
      return (res.body as ClubEntity[]).map(c => c.id).sort((x, y) => x - y);
    };

    it('limiter à UFOLEP un compte « toutes fédérations » lui retire ses clubs FSGT', async () => {
      const created = await post({ email: 'clubs-avant@test.com', roles: ['ORGANISATEUR'] }).expect(
        201,
      );
      const { id } = created.body as UserResponseDto;
      await putClubs(id, [fsgt.id, ufolep.id]).expect(200);

      await patch(id, { federations: ['UFOLEP'] }).expect(200);

      expect(await getClubIds(id)).toEqual([ufolep.id]);
      // Le club retiré ne peut plus revenir.
      await putClubs(id, [ufolep.id, fsgt.id]).expect(409);
    });

    it('retirer une fédération du compte lui retire les clubs de cette fédération', async () => {
      const created = await post({
        email: 'clubs-deux-fedes@test.com',
        roles: ['ORGANISATEUR'],
        federations: ['FSGT', 'UFOLEP'],
      }).expect(201);
      const { id } = created.body as UserResponseDto;
      await putClubs(id, [fsgt.id, ufolep.id]).expect(200);

      await patch(id, { federations: ['FSGT'] }).expect(200);

      expect(await getClubIds(id)).toEqual([fsgt.id]);
    });

    it('compte « toutes » → FSGT + UFOLEP puis délégué FSGT : garde ses clubs des deux fédérations', async () => {
      const created = await post({
        email: 'clubs-delegue@test.com',
        roles: ['ORGANISATEUR'],
      }).expect(201);
      const { id } = created.body as UserResponseDto;
      await putClubs(id, [fsgt.id, ufolep.id]).expect(200);

      // Ce que fait « Enregistrer » : les fédérations d'abord, les délégations ensuite.
      await patch(id, { federations: ['FSGT', 'UFOLEP'] }).expect(200);
      const delegations = await request(getApp().getHttpServer())
        .put(`${API}/${id}/delegations`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ delegations: [{ fede: 'FSGT', depts: ['31'] }] })
        .expect(200);

      expect(delegations.body).toEqual([{ fede: 'FSGT', depts: ['31'] }]);
      expect(await getClubIds(id)).toEqual([fsgt.id, ufolep.id].sort((x, y) => x - y));
    });

    it('ajouter une fédération, ou revenir à « toutes », ne retire aucun club', async () => {
      const created = await post({
        email: 'clubs-ajout-fede@test.com',
        roles: ['ORGANISATEUR'],
        federations: ['FSGT'],
      }).expect(201);
      const { id } = created.body as UserResponseDto;
      await putClubs(id, [fsgt.id]).expect(200);

      await patch(id, { federations: ['FSGT', 'UFOLEP'] }).expect(200);
      expect(await getClubIds(id)).toEqual([fsgt.id]);

      await patch(id, { federations: [] }).expect(200);
      expect(await getClubIds(id)).toEqual([fsgt.id]);
    });

    it('modifier le profil sans toucher aux fédérations ne retire aucun club', async () => {
      const created = await post({
        email: 'clubs-profil@test.com',
        roles: ['ORGANISATEUR'],
        federations: ['FSGT'],
      }).expect(201);
      const { id } = created.body as UserResponseDto;
      await putClubs(id, [fsgt.id]).expect(200);

      await patch(id, { firstName: 'Autre' }).expect(200);

      expect(await getClubIds(id)).toEqual([fsgt.id]);
    });
  });

  it('crée un user avec ses fédérations et les relit', async () => {
    const created = await post({
      email: 'fede-orga@test.com',
      roles: ['ORGANISATEUR'],
      federations: ['FSGT', 'UFOLEP'],
    }).expect(201);
    const { id, federations } = created.body as UserResponseDto;
    expect(federations).toEqual(['FSGT', 'UFOLEP']);

    const read = await request(getApp().getHttpServer())
      .get(`${API}/${id}`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .expect(200);
    expect((read.body as UserResponseDto).federations).toEqual(['FSGT', 'UFOLEP']);
  });

  it('renvoie une liste vide pour un user créé sans le champ', async () => {
    const created = await post({ email: 'fede-vide@test.com', roles: ['ADMIN'] }).expect(201);
    expect((created.body as UserResponseDto).federations).toEqual([]);
  });

  it('expose le champ dans la liste paginée', async () => {
    await post({ email: 'fede-liste@test.com', roles: ['ADMIN'], federations: ['FFC'] }).expect(
      201,
    );

    const res = await request(getApp().getHttpServer())
      .get(API)
      .query({ search: 'fede-liste' })
      .set('Authorization', `Bearer ${superAdminToken}`)
      .expect(200);
    const { data } = res.body as { data: UserResponseDto[] };
    expect(data).toHaveLength(1);
    expect(data[0].federations).toEqual(['FFC']);
  });

  it('refuse une fédération non autorisée (400)', async () => {
    const res = await post({
      email: 'fede-ko@test.com',
      roles: ['ORGANISATEUR'],
      federations: ['FSGT', 'FFTRI'],
    }).expect(400);
    expect((res.body as { message: string }).message).toContain('FFTRI');
  });

  it('modifie la liste, puis la vide au passage en super admin', async () => {
    const created = await post({
      email: 'fede-promu@test.com',
      roles: ['ADMIN'],
      federations: ['FSGT'],
    }).expect(201);
    const { id } = created.body as UserResponseDto;

    const updated = await patch(id, { federations: ['FFC', 'UFOLEP'] }).expect(200);
    expect((updated.body as UserResponseDto).federations).toEqual(['FFC', 'UFOLEP']);

    const untouched = await patch(id, { firstName: 'Léa' }).expect(200);
    expect((untouched.body as UserResponseDto).federations).toEqual(['FFC', 'UFOLEP']);

    const promoted = await patch(id, { roles: ['SUPER_ADMIN'] }).expect(200);
    expect((promoted.body as UserResponseDto).federations).toEqual([]);
  });

  it('refuse une fédération non autorisée à la modification (400)', async () => {
    const created = await post({ email: 'fede-patch-ko@test.com', roles: ['ADMIN'] }).expect(201);
    await patch((created.body as UserResponseDto).id, { federations: ['NL'] }).expect(400);
  });

  /**
   * Le schéma e2e sort de `synchronize()`. On vérifie que la migration produit
   * la même colonne : down() la retire, up() la recrée à l'identique.
   */
  it('la migration crée la même colonne que synchronize', async () => {
    const dataSource = getApp().get(DataSource);
    const describeColumn = async (): Promise<unknown[]> =>
      dataSource.query(
        `SELECT data_type, udt_name, is_nullable, column_default
         FROM information_schema.columns
         WHERE table_name = 'user' AND column_name = 'federations'`,
      );
    const fromSynchronize = await describeColumn();
    expect(fromSynchronize).toHaveLength(1);

    const migration = new AddUserFederations1794000000000();
    const qr = dataSource.createQueryRunner();
    try {
      await migration.down(qr);
      expect(await describeColumn()).toHaveLength(0);
      await migration.up(qr);
    } finally {
      await qr.release();
    }
    expect(await describeColumn()).toEqual(fromSynchronize);
  });
});
