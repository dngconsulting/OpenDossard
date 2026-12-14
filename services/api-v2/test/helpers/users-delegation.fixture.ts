import * as request from 'supertest';
import { DataSource } from 'typeorm';

import { ClubEntity } from '../../src/clubs/entities/club.entity';
import { Federation } from '../../src/common/enums';
import { UserResponseDto } from '../../src/users/dto/user-response.dto';
import { getApp, getAuthHelper, getSeedHelper } from '../setup-e2e';

export interface DelegationClubs {
  u31: ClubEntity;
  u32: ClubEntity;
  u33: ClubEntity;
  f31: ClubEntity;
}

/**
 * Mise en place commune aux tests de délégation (`users-delegation*.e2e-spec.ts`).
 * À appeler en tête d'un `describe` : enregistre les hooks (jetons, quatre
 * clubs recréés avant chaque test, nettoyage après) et renvoie les aides.
 *
 * Le délégué de ces tests est l'Organisateur seedé (id 2). `tokens` et `clubs`
 * sont remplis par les hooks : les lire dans un test ou un hook, pas avant.
 */
export function useDelegationFixture() {
  const API = '/api/v2/users';
  const DELEGATE_ID = 2;
  const tokens = { superAdmin: '', delegate: '', admin: '' };
  const clubs = {} as DelegationClubs;

  const http = () => request(getApp().getHttpServer());
  const as = (token: string) => ({
    get: (path: string) => http().get(`${API}${path}`).set('Authorization', `Bearer ${token}`),
    post: (path: string, body: object) =>
      http().post(`${API}${path}`).set('Authorization', `Bearer ${token}`).send(body),
    patch: (path: string, body: object) =>
      http().patch(`${API}${path}`).set('Authorization', `Bearer ${token}`).send(body),
    put: (path: string, body: object) =>
      http().put(`${API}${path}`).set('Authorization', `Bearer ${token}`).send(body),
    delete: (path: string) =>
      http().delete(`${API}${path}`).set('Authorization', `Bearer ${token}`),
  });

  const newUser = (email: string, extra: object = {}) => ({
    email,
    password: 'password123',
    firstName: 'Prénom',
    lastName: 'Nom',
    ...extra,
  });

  /** Crée un Organisateur par le super admin et le rattache à des clubs. */
  const seedOrga = async (email: string, clubIds: number[]): Promise<number> => {
    const res = await as(tokens.superAdmin)
      .post('', newUser(email, { roles: ['ORGANISATEUR'] }))
      .expect(201);
    const id = (res.body as UserResponseDto).id;
    await as(tokens.superAdmin).put(`/${id}/clubs`, { clubIds }).expect(200);
    return id;
  };

  /** Donne au délégué les fédérations puis les délégations demandées. */
  const delegate = async (delegations: { fede: string; depts: string[] }[]): Promise<void> => {
    const federations = [...new Set(delegations.map(d => d.fede))];
    await as(tokens.superAdmin).patch(`/${DELEGATE_ID}`, { federations }).expect(200);
    await as(tokens.superAdmin).put(`/${DELEGATE_ID}/delegations`, { delegations }).expect(200);
  };

  const listEmails = async (token: string): Promise<string[]> => {
    const res = await as(token).get('?limit=100').expect(200);
    return (res.body as { data: UserResponseDto[] }).data.map(u => u.email ?? '');
  };

  beforeAll(() => {
    tokens.superAdmin = getAuthHelper().getSuperAdminToken();
    tokens.delegate = getAuthHelper().getOrgaToken();
    tokens.admin = getAuthHelper().getAdminToken();
  });

  beforeEach(async () => {
    const repo = getApp().get(DataSource).getRepository(ClubEntity);
    const make = (shortName: string, fede: Federation, dept: string) =>
      repo.save(repo.create({ shortName, longName: `Club ${shortName}`, fede, dept }));
    Object.assign(clubs, {
      u31: await make('U31', Federation.UFOLEP, '31'),
      u32: await make('U32', Federation.UFOLEP, '32'),
      u33: await make('U33', Federation.UFOLEP, '33'),
      f31: await make('F31', Federation.FSGT, '31'),
    });
  });

  afterEach(async () => {
    const dataSource = getApp().get(DataSource);
    await dataSource.query('DELETE FROM "user_delegation"');
    await dataSource.query(`UPDATE "user" SET federations = '{}' WHERE id <= 3`);
    await getSeedHelper().cleanUsers();
    await getSeedHelper().cleanUserClubs();
    await getSeedHelper().cleanClubs();
  });

  return { DELEGATE_ID, tokens, clubs, http, as, newUser, seedOrga, delegate, listEmails };
}
