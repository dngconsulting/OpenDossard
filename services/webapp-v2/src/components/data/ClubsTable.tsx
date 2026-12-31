import { HelloAssoLinkCell } from '@/components/clubs/HelloAssoLinkCell';
import { DataTable } from '@/components/ui/data-table';
import { DEPT_FILTER_OPTIONS, FEDE_FILTER_OPTIONS } from '@/config/federations';
import { useAccessibleClubs } from '@/hooks/useClubs';
import type { ClubType } from '@/types/clubs';
import type { PaginationMeta } from '@/types/users';
import { externalClubNameHeader } from '@/utils/club-name';

import type { ColumnDef } from '@tanstack/react-table';
import { useMemo } from 'react';

const buildColumns = (fedeFilter: string | undefined): ColumnDef<ClubType>[] => [
  {
    accessorKey: 'id',
    header: 'ID',
    size: 60,
  },
  {
    accessorKey: 'fede',
    header: 'Fédé',
    size: 90,
  },
  {
    accessorKey: 'dept',
    header: 'Dépt.',
    size: 80,
  },
  {
    id: 'ha',
    header: 'HA',
    size: 60,
    // Pas de tri ni de filtre colonne : les filtres HA sont dans la barre
    // dédiée (ClubsHelloAssoFilters), le tri n'a pas de sens sur un logo.
    enableSorting: false,
    enableColumnFilter: false,
    cell: ({ row }) => <HelloAssoLinkCell club={row.original} />,
  },
  {
    accessorKey: 'shortName',
    header: 'Nom court',
    size: 120,
  },
  {
    accessorKey: 'longName',
    header: 'Nom long',
    size: 300,
  },
  {
    accessorKey: 'elicenceName',
    header: externalClubNameHeader(fedeFilter),
    size: 300,
  },
];

type Props = {
  clubs: ClubType[];
  isLoading: boolean;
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
  serverFilters?: Record<string, string>;
  onFilterChange?: (columnId: string, value: string) => void;
  getEditClubHref?: (club: ClubType) => string;
  onDeleteClub?: (club: ClubType) => void;
};

export const ClubsTable = ({ clubs, isLoading, pagination, sorting, serverFilters, onFilterChange, getEditClubHref, onDeleteClub }: Props) => {
  const { canEditClub } = useAccessibleClubs();
  const fedeFilter = serverFilters?.fede;
  const columns = useMemo(() => buildColumns(fedeFilter), [fedeFilter]);

  return (
    <DataTable
      columns={columns}
      data={clubs}
      isLoading={isLoading}
      fillHeight
      serverFilters={serverFilters}
      onFilterChange={onFilterChange}
      multiSelectColumns={{
        dept: { options: DEPT_FILTER_OPTIONS },
        fede: { options: FEDE_FILTER_OPTIONS },
      }}
      getEditRowHref={getEditClubHref}
      onDeleteRow={onDeleteClub}
      isRowReadOnly={club =>
        canEditClub(club.id) ? false : "Vous n'êtes pas lié à ce club"
      }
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
