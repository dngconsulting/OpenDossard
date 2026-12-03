
import { Badge } from '@/components/ui/badge';
import { DataTable } from '@/components/ui/data-table';
import { RolesMultiSelect } from '@/components/ui/roles-multi-select';
import type { UserType, UserSource, PaginationMeta } from '@/types/users';

import type { ColumnDef } from '@tanstack/react-table';

type ColumnsProps = {
  variant: UserSource;
  onRolesChange?: (userId: number, roles: string) => void;
};

// Format une date (chaîne UTC Firebase ou ISO DB) en date/heure locale FR.
// Renvoie « — » si absente ou invalide (ex: enrichissement Firebase échoué,
// ou colonne NULL pour un compte antérieur à la migration).
const formatDateTime = (value?: string | null): string => {
  if (!value) {return '—';}
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? '—'
    : d.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
};

// Colonnes par population. Onglet Dossardeur : l'email n'est pas persisté
// côté backend (source de vérité = Firebase Auth), l'identifiant affiché —
// et triable — est le firebase_uid ; pas de téléphone. Onglet Open Dossard :
// identifié par l'email, colonnes téléphone, organisation et rôles éditables.
const createColumns = ({ variant, onRolesChange }: ColumnsProps): ColumnDef<UserType>[] => {
  const identifierColumn: ColumnDef<UserType> =
    variant === 'dossardeur'
      ? {
          accessorKey: 'firebaseUid',
          header: 'Identifiant',
          cell: ({ row }) => (
            <span
              className="font-mono text-xs text-muted-foreground"
              title="Identifiant Firebase Auth (utilisateur mobile)"
            >
              {row.original.firebaseUid}
            </span>
          ),
        }
      : {
          accessorKey: 'email',
          header: 'Email',
          cell: ({ row }) => row.original.email ?? '—',
        };

  // ID technique de la table `user` — affiché en tête pour les deux populations
  // (utile pour le support / corrélation côté backend). Triable (le backend
  // accepte le tri par `id`).
  const idColumn: ColumnDef<UserType> = {
    accessorKey: 'id',
    header: 'ID',
    size: 70,
    cell: ({ row }) => (
      <span className="font-mono text-xs text-muted-foreground">{row.original.id}</span>
    ),
  };

  // Dates Firebase Auth (Dossardeur) — non persistées en base, enrichies par
  // le backend. Non triables côté serveur (champs hors DB).
  const firebaseDateColumns: ColumnDef<UserType>[] = [
    {
      accessorKey: 'creationTime',
      header: 'Créé le',
      size: 150,
      enableSorting: false,
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground">
          {formatDateTime(row.original.creationTime)}
        </span>
      ),
    },
    {
      accessorKey: 'lastSignInTime',
      header: 'Dernière connexion',
      size: 160,
      enableSorting: false,
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground">
          {formatDateTime(row.original.lastSignInTime)}
        </span>
      ),
    },
  ];

  // Dates persistées (Open Dossard) — colonnes DB, donc triables côté serveur.
  // `createdAt` NULL = compte antérieur à la migration ; `lastLoginAt` NULL =
  // pas de connexion depuis le déploiement.
  const openDossardDateColumns: ColumnDef<UserType>[] = [
    {
      accessorKey: 'createdAt',
      header: 'Créé le',
      size: 150,
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground">
          {formatDateTime(row.original.createdAt)}
        </span>
      ),
    },
    {
      accessorKey: 'lastLoginAt',
      header: 'Dernière connexion',
      size: 160,
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground">
          {formatDateTime(row.original.lastLoginAt)}
        </span>
      ),
    },
  ];

  return [
    idColumn,
    identifierColumn,
    {
      accessorKey: 'firstName',
      header: 'Prénom',
    },
    {
      accessorKey: 'lastName',
      header: 'Nom',
    },
    ...(variant === 'dossardeur' ? firebaseDateColumns : openDossardDateColumns),
    ...(variant === 'dossardeur'
      ? []
      : [
          {
            accessorKey: 'phone',
            header: 'Téléphone',
            size: 120,
            cell: ({ row }) => row.original.phone?.replace(/(\d{2})(?=\d)/g, '$1 ') ?? '',
          } satisfies ColumnDef<UserType>,
          {
            accessorKey: 'organisation',
            header: 'Organisation',
            size: 200,
            cell: ({ row }) => (
              <span className="block truncate" title={row.original.organisation ?? undefined}>
                {row.original.organisation}
              </span>
            ),
          } satisfies ColumnDef<UserType>,
          {
            // Vide = aucune restriction. Colonne tableau en base : non triable.
            accessorKey: 'federations',
            header: 'Fédérations',
            size: 170,
            enableSorting: false,
            cell: ({ row }) => (
              <div className="flex flex-wrap gap-1">
                {row.original.federations.map(federation => (
                  <Badge key={federation} variant="outline">
                    {federation}
                  </Badge>
                ))}
              </div>
            ),
          } satisfies ColumnDef<UserType>,
        ]),
    {
      accessorKey: 'roles',
      header: 'Rôles',
      size: 180,
      cell: ({ row }) => (
        <RolesMultiSelect
          roles={row.original.roles}
          onChange={onRolesChange ? roles => onRolesChange(row.original.id, roles) : undefined}
          disabled={!onRolesChange}
        />
      ),
    },
  ];
};

type Props = {
  users: UserType[];
  isLoading: boolean;
  /** Population affichée : pilote les colonnes, leurs libellés et le caractère readonly */
  variant: UserSource;
  pagination: {
    meta: PaginationMeta;
    currentPage: number;
    totalPages: number;
    goToPage: (page: number) => void;
    setLimit: (limit: number) => void;
  };
  sorting: {
    sortColumn?: string;
    sortDirection?: 'ASC' | 'DESC';
    onSortChange: (column: string, direction: 'ASC' | 'DESC') => void;
  };
  onRolesChange?: (userId: number, roles: string) => void;
  getEditUserHref?: (user: UserType) => string;
  onDeleteUser?: (user: UserType) => void;
};

export const UsersTable = ({ users, isLoading, variant, pagination, sorting, onRolesChange, getEditUserHref, onDeleteUser }: Props) => {
  // Users Dossardeur = read-only côté backoffice (Firebase Auth = source de
  // vérité, leur édition/suppression doit passer par l'app mobile)
  const isReadOnly = variant === 'dossardeur';
  const columns = createColumns({ variant, onRolesChange: isReadOnly ? undefined : onRolesChange });

  return (
    <DataTable
      columns={columns}
      data={users}
      isLoading={isLoading}
      showColumnFilters={false}
      fillHeight
      getEditRowHref={isReadOnly ? undefined : getEditUserHref}
      onDeleteRow={isReadOnly ? undefined : onDeleteUser}
      pagination={{
        enabled: true,
        meta: pagination.meta,
        currentPage: pagination.currentPage,
        totalPages: pagination.totalPages,
        onPageChange: pagination.goToPage,
        onPageSizeChange: pagination.setLimit,
      }}
      sorting={{
        sortColumn: sorting.sortColumn,
        sortDirection: sorting.sortDirection,
        onSortChange: sorting.onSortChange,
      }}
    />
  );
};
