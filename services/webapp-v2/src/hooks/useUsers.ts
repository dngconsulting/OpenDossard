import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';

import { type SetUserClubsResponse, usersApi } from '@/api/users.api';
import useUserStore from '@/store/UserStore';
import type {
  CreateUserInput,
  UserDelegation,
  UserPaginationParams,
  UserSource,
  UserType,
} from '@/types/users';

export const usersKeys = {
  all: ['users'] as const,
  list: (params: UserPaginationParams) => ['users', 'list', params] as const,
  detail: (id: number) => ['users', id] as const,
  delegations: (id: number) => ['users', id, 'delegations'] as const,
  clubs: (id: number) => ['users', id, 'clubs'] as const,
};

function parseUrlParams(searchParams: URLSearchParams): UserPaginationParams {
  const offset = searchParams.get('offset');
  const limit = searchParams.get('limit');
  const search = searchParams.get('search');
  const orderBy = searchParams.get('orderBy');
  const orderDirection = searchParams.get('orderDirection') as 'ASC' | 'DESC' | null;

  return {
    offset: offset ? parseInt(offset, 10) : 0,
    limit: limit ? parseInt(limit, 10) : 20,
    search: search || undefined,
    orderBy: orderBy || undefined,
    orderDirection: orderDirection || undefined,
  };
}

/** Clés d'URL possédées par useUsers (cf. parseUrlParams/buildUrlParams) */
const OWNED_URL_KEYS = ['offset', 'limit', 'search', 'orderBy', 'orderDirection'] as const;

function buildUrlParams(params: UserPaginationParams): URLSearchParams {
  const searchParams = new URLSearchParams();

  if (params.offset && params.offset > 0) {
    searchParams.set('offset', String(params.offset));
  }
  if (params.limit && params.limit !== 20) {
    searchParams.set('limit', String(params.limit));
  }
  if (params.search) {
    searchParams.set('search', params.search);
  }
  if (params.orderBy) {
    searchParams.set('orderBy', params.orderBy);
  }
  if (params.orderDirection) {
    searchParams.set('orderDirection', params.orderDirection);
  }

  return searchParams;
}

export function useUsers(source?: UserSource) {
  const [searchParams, setSearchParams] = useSearchParams();
  const isAuthenticated = useUserStore(state => state.isAuthenticated);

  const params = useMemo(() => parseUrlParams(searchParams), [searchParams]);
  const effectiveParams = useMemo(() => {
    if (params.orderBy || source !== 'dossardeur') {
      return params;
    }
    return { ...params, orderBy: 'id', orderDirection: 'DESC' as const };
  }, [params, source]);

  const updateParams = useCallback(
    (newParams: Partial<UserPaginationParams>) => {
      const merged = { ...params, ...newParams };
      // Le hook ne réécrit que les clés qu'il possède : les params posés par
      // la page (ex: `tab`) sont préservés tels quels
      const urlParams = new URLSearchParams(searchParams);
      OWNED_URL_KEYS.forEach(key => urlParams.delete(key));
      buildUrlParams(merged).forEach((value, key) => urlParams.set(key, value));
      setSearchParams(urlParams, { replace: true });
    },
    [params, searchParams, setSearchParams],
  );

  // `source` est fixé par l'onglet, pas par l'URL : il est injecté dans la
  // requête (et la queryKey) sans transiter par les searchParams
  const queryParams = useMemo(
    () => (source ? { ...effectiveParams, source } : effectiveParams),
    [effectiveParams, source],
  );

  const query = useQuery({
    queryKey: usersKeys.list(queryParams),
    queryFn: () => usersApi.getAll(queryParams),
    placeholderData: keepPreviousData,
    enabled: isAuthenticated,
    // Les mutations invalident déjà ['users'] : un staleTime court suffit à
    // garder la liste fraîche sans refetcher à chaque changement d'onglet
    // (qui remonte le panneau et donc la query)
    staleTime: 30_000,
  });

  const setLimit = useCallback(
    (limit: number) => {
      updateParams({ offset: 0, limit });
    },
    [updateParams],
  );

  const setSearch = useCallback(
    (search: string) => {
      updateParams({ offset: 0, search: search || undefined });
    },
    [updateParams],
  );

  const goToPage = useCallback(
    (page: number) => {
      const limit = params.limit || 20;
      updateParams({ offset: page * limit });
    },
    [params.limit, updateParams],
  );

  const setSort = useCallback(
    (column: string, direction: 'ASC' | 'DESC') => {
      updateParams({ orderBy: column, orderDirection: direction });
    },
    [updateParams],
  );

  const currentPage = Math.floor((params.offset || 0) / (params.limit || 20));
  const totalPages = query.data ? Math.ceil(query.data.meta.total / (params.limit || 20)) : 0;

  return {
    ...query,
    // `effectiveParams` (et non `params`) pour que l'en-tête de colonne reflète
    // le tri par défaut id DESC de l'onglet Dossardeur
    params: effectiveParams,
    setLimit,
    setSearch,
    setSort,
    goToPage,
    currentPage,
    totalPages,
  };
}

export function useUser(id: number | undefined) {
  const isAuthenticated = useUserStore(state => state.isAuthenticated);

  return useQuery({
    queryKey: usersKeys.detail(id!),
    queryFn: () => usersApi.getById(id!),
    enabled: !!id && isAuthenticated,
  });
}

export function useCreateUser() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (user: CreateUserInput) => usersApi.create(user),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['users'] });
    },
  });
}

/** Avant d'ajouter un compte : que peut-on faire de cette adresse ? */
export function useEmailStatus() {
  return useMutation({ mutationFn: (email: string) => usersApi.emailStatus(email) });
}

/** Délégué : rattache un compte existant à des clubs de son périmètre. */
export function useLinkExistingUser() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ email, clubIds }: { email: string; clubIds: number[] }) =>
      usersApi.linkExisting(email, clubIds),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['users'] });
    },
  });
}

export function useUpdateUser() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, updates }: { id: number; updates: Partial<UserType> }) =>
      usersApi.update(id, updates),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['users'] });
      queryClient.invalidateQueries({
        queryKey: usersKeys.detail(variables.id),
      });
    },
  });
}

export function useDeleteUser() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: number) => usersApi.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['users'] });
    },
  });
}

export function useUserClubs(userId: number | undefined) {
  const isAuthenticated = useUserStore(state => state.isAuthenticated);

  return useQuery({
    queryKey: usersKeys.clubs(userId!),
    queryFn: () => usersApi.getClubs(userId!),
    enabled: !!userId && isAuthenticated,
  });
}

export function useSetUserClubs() {
  const queryClient = useQueryClient();

  return useMutation<SetUserClubsResponse, Error, { userId: number; clubIds: number[] }>({
    mutationFn: ({ userId, clubIds }) => usersApi.setClubs(userId, clubIds),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: usersKeys.clubs(variables.userId) });
    },
  });
}

export function useUserDelegations(userId: number | undefined) {
  const isAuthenticated = useUserStore(state => state.isAuthenticated);

  return useQuery({
    queryKey: usersKeys.delegations(userId!),
    queryFn: () => usersApi.getDelegations(userId!),
    enabled: !!userId && isAuthenticated,
  });
}

export function useSetUserDelegations() {
  const queryClient = useQueryClient();

  return useMutation<UserDelegation[], Error, { userId: number; delegations: UserDelegation[] }>({
    mutationFn: ({ userId, delegations }) => usersApi.setDelegations(userId, delegations),
    onSuccess: () => {
      // La liste affiche les délégations : on la rafraîchit avec le détail.
      queryClient.invalidateQueries({ queryKey: ['users'] });
    },
  });
}
