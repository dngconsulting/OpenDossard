import { BadRequestException } from '@nestjs/common';
import { Repository } from 'typeorm';

import { UserClubService } from '../auth/user-club.service';
import { ClubsService } from '../clubs/clubs.service';
import { Federation } from '../common/enums';
import { UserEntity } from './entities/user.entity';
import { UserDelegationsService } from './user-delegations.service';
import { UsersService } from './users.service';

/** Règles des fédérations d'un user : valeurs autorisées et périmètre de rôles. */
describe('UsersService — fédérations', () => {
  let service: UsersService;
  let stored: UserEntity;

  function storeUser(roles: string, federations: Federation[]): void {
    stored = Object.assign(new UserEntity(), {
      id: 7,
      email: 'cible@test.com',
      roles,
      federations,
    });
  }

  beforeEach(() => {
    const repository = {
      findOne: jest.fn(({ where }: { where: { id?: number } }) =>
        Promise.resolve(where.id === undefined ? null : stored),
      ),
      create: jest.fn((data: Partial<UserEntity>) => Object.assign(new UserEntity(), data)),
      save: jest.fn((user: UserEntity) => Promise.resolve(user)),
    } as unknown as Repository<UserEntity>;

    const delegations = { pruneForUser: jest.fn().mockResolvedValue(undefined) };
    service = new UsersService(
      repository,
      // Compte sans club : le retrait des clubs d'une fédération perdue n'a rien à faire.
      { findClubIdsForUser: jest.fn().mockResolvedValue([]) } as unknown as UserClubService,
      { findByIds: jest.fn().mockResolvedValue([]) } as unknown as ClubsService,
      delegations as unknown as UserDelegationsService,
      {} as never,
    );
  });

  describe('create', () => {
    const base = { email: 'nouveau@test.com', password: 'x'.repeat(12) };

    it('enregistre les fédérations sans doublon', async () => {
      const user = await service.create({
        ...base,
        roles: ['ORGANISATEUR'],
        federations: [Federation.FSGT, Federation.UFOLEP, Federation.FSGT],
      });
      expect(user.federations).toEqual([Federation.FSGT, Federation.UFOLEP]);
    });

    it('donne une liste vide quand le champ est absent', async () => {
      const user = await service.create({ ...base, roles: ['ADMIN'] });
      expect(user.federations).toEqual([]);
    });

    it.each([
      ['hors périmètre', Federation.FFTRI],
      ['NL', Federation.NL],
      ['mauvaise casse', 'fsgt'],
    ])('refuse une valeur %s', async (_label, value) => {
      await expect(
        service.create({ ...base, federations: [Federation.FFC, value as Federation] }),
      ).rejects.toThrow(BadRequestException);
    });

    it("refuse une valeur qui n'est pas une liste", async () => {
      await expect(
        service.create({ ...base, federations: 'FSGT' as unknown as Federation[] }),
      ).rejects.toThrow(BadRequestException);
    });

    it('ignore les fédérations pour un super admin', async () => {
      const user = await service.create({
        ...base,
        roles: ['SUPER_ADMIN'],
        federations: [Federation.FFC],
      });
      expect(user.federations).toEqual([]);
    });

    it('ignore les fédérations pour un compte mobile', async () => {
      const user = await service.create({
        ...base,
        roles: ['MOBILE'],
        federations: [Federation.FFC],
      });
      expect(user.federations).toEqual([]);
    });
  });

  describe('update', () => {
    it('remplace la liste', async () => {
      storeUser('ADMIN', [Federation.FSGT]);
      const user = await service.update(7, { federations: [Federation.FFC] });
      expect(user.federations).toEqual([Federation.FFC]);
    });

    it('accepte une liste vide (retour à « aucune restriction »)', async () => {
      storeUser('ORGANISATEUR', [Federation.FSGT]);
      const user = await service.update(7, { federations: [] });
      expect(user.federations).toEqual([]);
    });

    it('ne touche pas à la liste quand le champ est absent', async () => {
      storeUser('ORGANISATEUR', [Federation.FSGT, Federation.FFC]);
      const user = await service.update(7, { firstName: 'Léa' });
      expect(user.federations).toEqual([Federation.FSGT, Federation.FFC]);
    });

    it('vide la liste au passage en super admin', async () => {
      storeUser('ADMIN', [Federation.UFOLEP]);
      const user = await service.update(7, { roles: ['ADMIN', 'SUPER_ADMIN'] });
      expect(user.federations).toEqual([]);
    });

    it("vide la liste quand le user n'est plus ni Organisateur ni Admin", async () => {
      storeUser('ORGANISATEUR', [Federation.UFOLEP]);
      const user = await service.update(7, { roles: ['MOBILE'] });
      expect(user.federations).toEqual([]);
    });

    it('refuse une valeur non autorisée', async () => {
      storeUser('ADMIN', []);
      await expect(service.update(7, { federations: [Federation.CYCLOS] })).rejects.toThrow(
        BadRequestException,
      );
    });
  });
});
