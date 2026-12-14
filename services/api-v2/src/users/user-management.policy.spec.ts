import { DelegationScope } from '../auth/types/user-management-scope';
import { Federation } from '../common/enums';
import {
  canHaveFederations,
  changedClubIds,
  clubsOfLostFederations,
  isClubInScope,
  isDelegableAccount,
  managementLevel,
  visibleClubs,
} from './user-management.policy';

const UFOLEP_31: DelegationScope[] = [{ fede: Federation.UFOLEP, depts: ['31', '32'] }];
const UFOLEP_NATIONAL: DelegationScope[] = [{ fede: Federation.UFOLEP, depts: [] }];

const club = (id: number, fede: Federation, dept: string | null) => ({ id, fede, dept });

describe('user-management.policy', () => {
  describe('clubsOfLostFederations', () => {
    const fsgt = club(1, Federation.FSGT, '31');
    const ufolep = club(2, Federation.UFOLEP, '31');
    const ffc = club(3, Federation.FFC, '31');

    it('compte « toutes fédérations » limité à une seule : perd les clubs des autres', () => {
      expect(clubsOfLostFederations([fsgt, ufolep], [], ['UFOLEP'])).toEqual([fsgt]);
    });

    it('fédération retirée : perd ses clubs, garde ceux des fédérations conservées', () => {
      expect(clubsOfLostFederations([fsgt, ufolep], ['FSGT', 'UFOLEP'], ['UFOLEP'])).toEqual([
        fsgt,
      ]);
    });

    it('fédération ajoutée, ou retour à « toutes » : ne perd rien', () => {
      expect(clubsOfLostFederations([fsgt], ['FSGT'], ['FSGT', 'UFOLEP'])).toEqual([]);
      expect(clubsOfLostFederations([fsgt, ufolep], ['FSGT'], [])).toEqual([]);
    });

    it('laisse un club qui était déjà hors des fédérations du compte', () => {
      expect(clubsOfLostFederations([fsgt, ffc], ['FSGT'], ['FSGT', 'UFOLEP'])).toEqual([]);
      expect(clubsOfLostFederations([fsgt, ffc], ['FSGT'], ['UFOLEP'])).toEqual([fsgt]);
    });
  });

  describe('isClubInScope', () => {
    it('accepte un club de la fédération et du département délégués', () => {
      expect(isClubInScope(club(1, Federation.UFOLEP, '31'), UFOLEP_31)).toBe(true);
      expect(isClubInScope(club(1, Federation.UFOLEP, '32'), UFOLEP_31)).toBe(true);
    });

    it("refuse un club d'un autre département ou d'une autre fédération", () => {
      expect(isClubInScope(club(1, Federation.UFOLEP, '33'), UFOLEP_31)).toBe(false);
      expect(isClubInScope(club(1, Federation.FSGT, '31'), UFOLEP_31)).toBe(false);
    });

    it('sans département, couvre toute la fédération, club sans département compris', () => {
      expect(isClubInScope(club(1, Federation.UFOLEP, '75'), UFOLEP_NATIONAL)).toBe(true);
      expect(isClubInScope(club(1, Federation.UFOLEP, null), UFOLEP_NATIONAL)).toBe(true);
      expect(isClubInScope(club(1, Federation.FSGT, '75'), UFOLEP_NATIONAL)).toBe(false);
    });

    it('un club sans département échappe à un périmètre départemental', () => {
      expect(isClubInScope(club(1, Federation.UFOLEP, null), UFOLEP_31)).toBe(false);
    });

    it('avec plusieurs délégations, une seule suffit', () => {
      const scope: DelegationScope[] = [...UFOLEP_31, { fede: Federation.FSGT, depts: ['81'] }];
      expect(isClubInScope(club(1, Federation.FSGT, '81'), scope)).toBe(true);
      expect(isClubInScope(club(1, Federation.FSGT, '31'), scope)).toBe(false);
    });
  });

  describe('managementLevel', () => {
    it('full quand tous les clubs sont dans le périmètre', () => {
      const clubs = [club(1, Federation.UFOLEP, '31'), club(2, Federation.UFOLEP, '32')];
      expect(managementLevel(clubs, UFOLEP_31)).toBe('full');
    });

    it('clubs pour un compte mixte', () => {
      const clubs = [club(1, Federation.UFOLEP, '31'), club(2, Federation.FSGT, '31')];
      expect(managementLevel(clubs, UFOLEP_31)).toBe('clubs');
    });

    it('null sans aucun club dans le périmètre (ou sans club du tout)', () => {
      expect(managementLevel([club(2, Federation.FSGT, '31')], UFOLEP_31)).toBeNull();
      expect(managementLevel([], UFOLEP_31)).toBeNull();
    });

    it('clubs, jamais full, pour un compte délégué dans une autre fédération', () => {
      const clubs = [club(1, Federation.UFOLEP, '31')];
      expect(managementLevel(clubs, UFOLEP_31, true)).toBe('clubs');
      expect(managementLevel([club(2, Federation.FSGT, '31')], UFOLEP_31, true)).toBeNull();
    });
  });

  describe('visibleClubs', () => {
    const clubs = [
      club(1, Federation.UFOLEP, '31'),
      club(2, Federation.UFOLEP, '81'),
      club(3, Federation.FSGT, '31'),
    ];

    it('montre toute la fédération déléguée, autres départements compris', () => {
      expect(visibleClubs(clubs, UFOLEP_31).map(c => c.id)).toEqual([1, 2]);
    });

    it('cache les clubs des fédérations sans délégation', () => {
      expect(visibleClubs(clubs, [{ fede: Federation.FFC, depts: [] }])).toEqual([]);
    });

    it('avec deux délégations, montre les deux fédérations', () => {
      const scope: DelegationScope[] = [...UFOLEP_31, { fede: Federation.FSGT, depts: ['81'] }];
      expect(visibleClubs(clubs, scope).map(c => c.id)).toEqual([1, 2, 3]);
    });
  });

  describe('isDelegableAccount', () => {
    const orga = { id: 10, roles: 'ORGANISATEUR', firebaseUid: null };

    it('accepte un compte back-office purement Organisateur', () => {
      expect(isDelegableAccount(orga, [], 99, UFOLEP_31)).toBe(true);
    });

    it('accepte un compte délégué dans une autre fédération', () => {
      expect(isDelegableAccount(orga, [Federation.FSGT], 99, UFOLEP_31)).toBe(true);
      expect(isDelegableAccount(orga, [Federation.FSGT, Federation.FFC], 99, UFOLEP_31)).toBe(true);
    });

    it.each([
      ['un admin', { ...orga, roles: 'ADMIN' }, [], 99],
      ['un organisateur aussi admin', { ...orga, roles: 'ORGANISATEUR,ADMIN' }, [], 99],
      ['un compte mobile', { ...orga, roles: 'MOBILE', firebaseUid: 'uid' }, [], 99],
      ['un autre délégué de la même fédération', orga, [Federation.UFOLEP], 99],
      ['un délégué de la même fédération et d’une autre', orga, ['FSGT', 'UFOLEP'], 99],
      ['le délégué lui-même', orga, [], 10],
    ])('refuse %s', (_label, account, delegationFedes, actorId) => {
      expect(isDelegableAccount(account, delegationFedes, actorId, UFOLEP_31)).toBe(false);
    });

    it('refuse un délégué de l’une des fédérations d’un délégué multi-fédérations', () => {
      const scope: DelegationScope[] = [...UFOLEP_31, { fede: Federation.FSGT, depts: [] }];
      expect(isDelegableAccount(orga, [Federation.FSGT], 99, scope)).toBe(false);
      expect(isDelegableAccount(orga, [Federation.FFC], 99, scope)).toBe(true);
    });
  });

  it('changedClubIds liste les ajouts et les retraits, pas les clubs conservés', () => {
    expect(changedClubIds([1, 2, 3], [2, 3, 4]).sort()).toEqual([1, 4]);
    expect(changedClubIds([1, 2], [1, 2])).toEqual([]);
  });

  it('canHaveFederations : Organisateur ou Admin, jamais super admin ni mobile', () => {
    expect(canHaveFederations(['ORGANISATEUR'])).toBe(true);
    expect(canHaveFederations(['ADMIN'])).toBe(true);
    expect(canHaveFederations(['ADMIN', 'SUPER_ADMIN'])).toBe(false);
    expect(canHaveFederations(['MOBILE'])).toBe(false);
  });
});
