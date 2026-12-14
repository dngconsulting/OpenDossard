import type { MultiSelectOption } from '@/components/ui/multi-select';
import type { PaginationMeta } from '@/types/licences';

import type { ColumnDef } from '@tanstack/react-table';
import type * as React from 'react';

export interface ServerPaginationProps {
  enabled: true;
  meta: PaginationMeta;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
  currentPage: number;
  totalPages: number;
}

export interface NoPaginationProps {
  enabled?: false;
}

export type PaginationProps = ServerPaginationProps | NoPaginationProps;

export interface SortingProps {
  sortColumn?: string;
  sortDirection?: 'ASC' | 'DESC';
  onSortChange?: (column: string, direction: 'ASC' | 'DESC') => void;
}

export interface DataTableProps<TData, TValue> {
  columns: ColumnDef<TData, TValue>[];
  data: TData[];
  getEditRowHref?: (row: TData) => string;
  onEditRow?: (row: TData) => void;
  onDeleteRow?: (row: TData) => void;
  /** Désactive le bouton de suppression des lignes pour lesquelles il renvoie `false`. */
  canDeleteRow?: (row: TData) => boolean;
  onOpenRow?: (row: TData) => void;
  isLoading?: boolean;
  enableDragDrop?: boolean;
  onRowReorder?: (reorderedData: TData[]) => void;
  rowIdAccessor?: keyof TData;
  pagination?: PaginationProps;
  serverFilters?: Record<string, string>;
  onFilterChange?: (columnId: string, value: string) => void;
  sorting?: SortingProps;
  showColumnFilters?: boolean;
  renderBeforeRow?: (row: TData, index: number) => React.ReactNode | null;
  multiSelectColumns?: Record<string, { options: MultiSelectOption[] }>;
  /**
   * Si retourne `true` (ou une string non vide) pour une row, les boutons
   * Éditer et Supprimer sont désactivés sur cette row (toujours rendus pour
   * préserver l'alignement des colonnes).
   *
   * Si le retour est une string, elle est utilisée comme tooltip à la place
   * du libellé par défaut "Lecture seule" — utile pour expliquer pourquoi
   * la ligne est verrouillée (ex: "Vous n'êtes pas lié à ce club").
   */
  isRowReadOnly?: (row: TData) => boolean | string | undefined;
  /**
   * Retourne une classe CSS optionnelle à appliquer au `<TableRow>` — utile
   * pour des indicateurs visuels par ligne (ex: dim si engagé, surlignage,
   * etc.). Non utilisé par défaut pour rester compatible avec les tables
   * existantes.
   */
  rowClassName?: (row: TData) => string | undefined;
  /**
   * Remplit exactement la hauteur disponible (`flex-1`) au lieu du cap
   * viewport par défaut `max-h-[calc(100vh-200px)]` — le tableau scrolle en
   * interne et la pagination reste visible sans scroll de page, quel que
   * soit ce qui est empilé au-dessus (onglets, recherche, toolbar…).
   * Requiert que TOUS les ancêtres jusqu'au conteneur borné (zone de contenu
   * du Layout) soient des colonnes flex avec `min-h-0`. À utiliser pour les
   * tableaux pleine page ; laisser à false pour les tableaux posés au milieu
   * d'une page qui scrolle (ex: palmarès).
   */
  fillHeight?: boolean;
}
