import { Building2, MapPin, X } from 'lucide-react';
import { useMemo } from 'react';
import { Link } from 'react-router-dom';

import { Badge } from '@/components/ui/badge';
import { groupClubsByDept } from '@/lib/group-clubs-by-dept';
import { pluralize } from '@/lib/pluralize';
import type { ClubType } from '@/types/clubs';

type LinkedClubsListProps = {
  linkedClubs: ClubType[];
  deptNameByCode: Map<string, string>;
  isLoading: boolean;
  /**
   * Mode read-only : pas de bouton X pour retirer, `onRemove` peut être omis.
   * Utilisé par exemple sur l'écran "Mon compte" où l'user n'a pas le droit
   * de modifier ses propres liens (action ADMIN-only).
   */
  readOnly?: boolean;
  /** Pertinent uniquement en mode éditable. */
  isPending?: boolean;
  onRemove?: (clubId: number) => Promise<void> | void;
  /** Club par club : `false` masque le X (ex. club hors du périmètre d'un délégué). */
  canRemove?: (club: ClubType) => boolean;
  /**
   * Libellé d'en-tête. Default = wording UserForm admin. `null` = pas
   * d'en-tête (la carte parente porte déjà le titre).
   */
  title?: string | null;
  emptyMessage?: string;
  /**
   * `true` = même présentation que l'encart « Clubs gérés par délégation »
   * (fond teinté, contenu en retrait sous le titre), quand les deux se suivent.
   */
  boxed?: boolean;
  /**
   * Si fourni, le nom de chaque club devient un lien vers cette adresse
   * (ex. la fiche du club sur « Mon compte »).
   */
  getClubHref?: (club: ClubType) => string;
};

/**
 * Bloc "Clubs actuellement liés" — badges groupés par département (chaque
 * groupe précédé du nom du département). En mode éditable, chaque badge a un X
 * pour retirer le lien ; en mode read-only, le X est masqué.
 */
export function LinkedClubsList({
  linkedClubs,
  deptNameByCode,
  isLoading,
  readOnly = false,
  isPending = false,
  onRemove,
  canRemove,
  title = 'Clubs actuellement liés à cet organisateur',
  emptyMessage = 'Aucun club lié. Utilisez la recherche ci-dessus pour en ajouter.',
  boxed = false,
  getClubHref,
}: LinkedClubsListProps) {
  const groupedLinkedClubs = useMemo(
    () => groupClubsByDept(linkedClubs, deptNameByCode),
    [linkedClubs, deptNameByCode],
  );

  return (
    <div className={boxed ? 'rounded-md bg-primary/5 p-3' : undefined}>
      {title !== null && (
        <h3
          className={`flex items-center gap-2 text-sm font-semibold text-foreground ${boxed ? '' : 'mb-3'}`}
        >
          <Building2 className="h-4 w-4 text-primary" aria-hidden />
          <span>{title}</span>
          {linkedClubs.length > 0 && (
            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">
              {linkedClubs.length}
            </span>
          )}
        </h3>
      )}
      {/* Encadré : retrait aligné sur le texte du titre, comme dans « Clubs gérés par délégation ». */}
      <div className={boxed ? 'mt-2 pl-6' : undefined}>
        {isLoading ? (
          <p className="text-sm text-muted-foreground">Chargement…</p>
        ) : linkedClubs.length === 0 ? (
          <p className="text-sm text-muted-foreground">{emptyMessage}</p>
        ) : (
          <div className="space-y-4">
            {groupedLinkedClubs.map(group => (
              <div key={group.key} className="space-y-2">
                {/* Le département reste discret : ce sont les clubs qui portent la couleur. */}
                <div className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                  <MapPin className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                  {group.label}
                  <span className="font-normal text-muted-foreground">
                    · {pluralize(group.clubs.length, 'club')}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {group.clubs.map(club => {
                    const label = (
                      <>
                        {club.longName}
                        {club.fede && (
                          <span className="font-normal opacity-80"> ({club.fede})</span>
                        )}
                      </>
                    );
                    return (
                      <Badge
                        key={club.id}
                        variant="outline"
                        className="gap-1.5 border-primary/25 bg-primary/10 px-3 py-1.5 text-sm font-medium text-primary dark:bg-primary/20"
                      >
                        {getClubHref ? (
                          <Link
                            to={getClubHref(club)}
                            className="rounded-sm underline-offset-4 hover:underline focus-visible:underline focus-visible:outline-none"
                            title={`Ouvrir la fiche du club ${club.longName}`}
                          >
                            {label}
                          </Link>
                        ) : (
                          <span>{label}</span>
                        )}
                        {!readOnly && onRemove && canRemove?.(club) !== false && (
                          <button
                            type="button"
                            onClick={() => void onRemove(club.id)}
                            className="hover:text-destructive disabled:opacity-50"
                            disabled={isPending}
                            aria-label={`Retirer ${club.longName}`}
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </Badge>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
