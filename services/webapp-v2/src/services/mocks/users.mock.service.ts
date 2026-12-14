import { users as initialUsers } from '@/mocks/users.mocks';
import type { ClubType } from '@/types/clubs';
import type {
  UserType,
  UserPaginationParams,
  PaginatedResponse,
  CreateUserInput,
  EmailStatus,
  UserDelegation,
} from '@/types/users';

type SetUserClubsResponse = {
  clubs: ClubType[];
  added: number[];
  removed: number[];
};

let usersData: UserType[] = [...initialUsers];
let nextId = usersData.length + 1;

const delay = () => new Promise(resolve => setTimeout(resolve, 300));

export const mockUsersService = {
  getAll: async (params: UserPaginationParams = {}): Promise<PaginatedResponse<UserType>> => {
    await delay();
    const { offset = 0, limit = 20, search, source, orderBy = 'lastName', orderDirection = 'ASC' } = params;

    let filtered = [...usersData];

    // Filtre par origine du compte (miroir du filtre backend sur firebase_uid)
    if (source === 'dossardeur') {
      filtered = filtered.filter(u => Boolean(u.firebaseUid));
    } else if (source === 'opendossard') {
      filtered = filtered.filter(u => !u.firebaseUid);
    }

    // Apply search filter
    if (search) {
      const searchLower = search.toLowerCase();
      filtered = filtered.filter(
        u =>
          (u.email?.toLowerCase().includes(searchLower) ?? false) ||
          u.firstName.toLowerCase().includes(searchLower) ||
          u.lastName.toLowerCase().includes(searchLower) ||
          (u.firebaseUid?.toLowerCase().includes(searchLower) ?? false)
      );
    }

    // Apply sorting
    filtered.sort((a, b) => {
      const aVal = String(a[orderBy as keyof UserType] || '').toLowerCase();
      const bVal = String(b[orderBy as keyof UserType] || '').toLowerCase();
      const comparison = aVal.localeCompare(bVal);
      return orderDirection === 'DESC' ? -comparison : comparison;
    });

    const total = filtered.length;
    const data = filtered.slice(offset, offset + limit);

    return {
      data,
      meta: {
        offset,
        limit,
        total,
        hasMore: offset + data.length < total,
      },
    };
  },

  getById: async (id: number): Promise<UserType | undefined> => {
    await delay();
    return usersData.find(u => u.id === id);
  },

  create: async (user: CreateUserInput): Promise<UserType> => {
    await delay();
    if (usersData.find(u => u.email === user.email)) {
      throw new Error('User with this email already exists');
    }
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { password, ...userWithoutPassword } = user;
    const newUser: UserType = {
      ...userWithoutPassword,
      id: nextId++,
      firstName: userWithoutPassword.firstName ?? '',
      lastName: userWithoutPassword.lastName ?? '',
      phone: userWithoutPassword.phone ?? '',
      organisation: userWithoutPassword.organisation ?? null,
    };
    usersData.push(newUser);
    return newUser;
  },

  update: async (id: number, updates: Partial<UserType>): Promise<UserType> => {
    await delay();
    const index = usersData.findIndex(u => u.id === id);
    if (index === -1) {
      throw new Error('User not found');
    }

    if (updates.email && updates.email !== usersData[index].email) {
      if (usersData.find(u => u.email === updates.email)) {
        throw new Error('User with this email already exists');
      }
    }

    usersData[index] = { ...usersData[index], ...updates };
    return usersData[index];
  },

  delete: async (id: number): Promise<void> => {
    await delay();
    usersData = usersData.filter(u => u.id !== id);
  },

  // Stubs : la gestion user_club n'est pas implémentée en mock mode (feature
  // ADMIN-only utilisée uniquement contre un backend réel). Retournent une
  // réponse vide pour ne pas casser la SPA si mock mode est activé.
  getClubs: async (_id: number): Promise<ClubType[]> => {
    await delay();
    return [];
  },

  setClubs: async (_id: number, _clubIds: number[]): Promise<SetUserClubsResponse> => {
    await delay();
    return { clubs: [], added: [], removed: [] };
  },

  // Stubs : la délégation n'est pas simulée en mock mode.
  getDelegations: async (_id: number): Promise<UserDelegation[]> => {
    await delay();
    return [];
  },

  setDelegations: async (_id: number, delegations: UserDelegation[]): Promise<UserDelegation[]> => {
    await delay();
    return delegations;
  },

  // Stubs : le rattachement d'un compte existant n'est pas simulé en mock mode.
  emailStatus: async (email: string): Promise<{ status: EmailStatus }> => {
    await delay();
    return { status: usersData.some(u => u.email === email) ? 'unavailable' : 'new' };
  },

  linkExisting: async (_email: string, _clubIds: number[]): Promise<UserType> => {
    await delay();
    throw new Error('Rattachement non disponible en mode démonstration');
  },
};
