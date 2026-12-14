import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { flexRender, type Row } from '@tanstack/react-table';
import { Edit2, Eye, GripVertical, Trash2, Trophy } from 'lucide-react';
import * as React from 'react';
import { Link } from 'react-router-dom';

import { Button } from '@/components/ui/button.tsx';
import { TableCell, TableRow } from '@/components/ui/table';

interface SortableRowProps<TData> {
  row: Row<TData>;
  getEditRowHref?: (row: TData) => string;
  onEditRow?: (row: TData) => void;
  onDeleteRow?: (row: TData) => void;
  /** Désactive le bouton de suppression des lignes pour lesquelles il renvoie `false`. */
  canDeleteRow?: (row: TData) => boolean;
  onOpenRow?: (row: TData) => void;
  enableDragDrop?: boolean;
  rowId: string;
  readOnly?: boolean | string;
  /** Classe(s) optionnelles appliquées au `<TableRow>` (ex: dim engagé). */
  rowClassName?: string;
}

/** Une ligne du tableau : poignée de tri, actions (ouvrir, éditer ou consulter, supprimer) et cellules. */
export function SortableRow<TData>({
  row,
  getEditRowHref,
  onEditRow,
  onDeleteRow,
  canDeleteRow,
  onOpenRow,
  enableDragDrop,
  rowId,
  readOnly,
  rowClassName,
}: SortableRowProps<TData>) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: rowId,
  });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    // `opacity` posé inline UNIQUEMENT pendant le drag — sinon `opacity: 1`
    // écraserait toute classe Tailwind type `opacity-60` posée via
    // `rowClassName` (les styles inline ont une spécificité plus forte que
    // les CSS classes).
    ...(isDragging ? { opacity: 0.5 } : {}),
  };

  return (
    <TableRow
      ref={setNodeRef}
      style={style}
      data-state={row.getIsSelected() && 'selected'}
      className={rowClassName}
    >
      {enableDragDrop && (
        <TableCell className="w-8">
          <Button
            variant="ghost"
            size="icon-sm"
            className="cursor-grab active:cursor-grabbing"
            {...attributes}
            {...listeners}
          >
            <GripVertical className="h-4 w-4" />
          </Button>
        </TableCell>
      )}
      {onOpenRow && (
        <TableCell style={{ width: 40 }}>
          <Button
            variant="outline"
            size="icon-sm"
            onClick={() => onOpenRow(row.original)}
            title="Palmarès"
          >
            <Trophy />
          </Button>
        </TableCell>
      )}
      {(getEditRowHref || onEditRow) && (
        <TableCell style={{ width: 40 }}>
          {readOnly && getEditRowHref ? (
            // Ligne non modifiable mais consultable : la fiche s'ouvre en lecture seule.
            <Button
              variant="outline"
              size="icon-sm"
              title={`Consulter (${typeof readOnly === 'string' ? readOnly : 'lecture seule'})`}
              asChild
            >
              <Link to={getEditRowHref(row.original)}>
                <Eye />
              </Link>
            </Button>
          ) : readOnly ? (
            <Button
              variant="outline"
              size="icon-sm"
              title={typeof readOnly === 'string' ? readOnly : 'Lecture seule'}
              disabled
            >
              <Edit2 />
            </Button>
          ) : getEditRowHref ? (
            <Button variant="outline" size="icon-sm" title="Éditer" asChild>
              <Link to={getEditRowHref(row.original)}>
                <Edit2 />
              </Link>
            </Button>
          ) : (
            <Button
              variant="outline"
              size="icon-sm"
              onClick={() => onEditRow!(row.original)}
              title="Éditer"
            >
              <Edit2 />
            </Button>
          )}
        </TableCell>
      )}
      {row.getVisibleCells().map(cell => {
        const hasFixedSize = cell.column.columnDef.size !== undefined;
        return (
          <TableCell
            key={cell.id}
            style={hasFixedSize ? { width: cell.column.getSize() } : undefined}
          >
            <div className="truncate">
              {flexRender(cell.column.columnDef.cell, cell.getContext())}
            </div>
          </TableCell>
        );
      })}
      {onDeleteRow && (
        <TableCell style={{ width: 40 }}>
          <Button
            variant="outline"
            size="icon-sm"
            onClick={() => onDeleteRow(row.original)}
            title={readOnly ? (typeof readOnly === 'string' ? readOnly : 'Lecture seule') : 'Supprimer'}
            disabled={Boolean(readOnly) || canDeleteRow?.(row.original) === false}
            className="text-destructive hover:text-destructive hover:bg-destructive/10"
          >
            <Trash2 />
          </Button>
        </TableCell>
      )}
    </TableRow>
  );
}
