import { Plus, X } from 'lucide-react';
import { useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { MultiSelect, type MultiSelectOption } from '@/components/ui/multi-select';
import { useClubsLegacySearch } from '@/hooks/useClubs';
import { groupClubsByDept } from '@/lib/group-clubs-by-dept';
import { pluralize } from '@/lib/pluralize';
import type { ClubType } from '@/types/clubs';
import type { DepartmentType } from '@/types/departments';
import type { UserDelegation } from '@/types/users';
import { normalizeClubName } from '@/utils/club-name';
import { isClubInDelegations } from '@/utils/user-management';

// Fédérations sélectionnables pour la recherche de clubs gérés.
const FEDES = ['FSGT', 'UFOLEP', 'FFC', 'FFVELO', 'CYCLOS', 'FFTRI'] as const;
const FEDE_OPTIONS: MultiSelectOption[] = FEDES.map(f => ({ value: f, label: f }));
const RESULTS_LIMIT = 200;

type UserClubsSearchPanelProps = {
  linkedIdsSet: Set<number>;
  deptNameByCode: Map<string, string>;
  departments: DepartmentType[];
  isPending: boolean;
  /**
   * Périmètre d'un délégué : seules ses fédérations, ses départements et ses
   * clubs sont proposés. Absent = aucune limite (super admin).
   */
  scope?: UserDelegation[];
  /**
   * Fédérations du compte auquel on ajoute des clubs. Non vide : la fédération
   * est déduite, le filtre disparaît et seuls les clubs de ces fédérations sont
   * proposés. Vide ou absent = compte sans restriction, le filtre reste libre.
   * Sans effet pour un délégué (`scope`) : il rattache tout club de son
   * périmètre, et l'API ajoute la fédération au compte s'il ne la porte pas.
   */
  federations?: string[];
  /** `clubs` reprend les mêmes clubs que `clubIds`, pour un appelant qui les affiche. */
  onAdd: (clubIds: number[], clubs: ClubType[]) => Promise<void> | void;
};

/**
 * Bloc "Recherche + ajout" de la section Clubs gérés.
 *
 * - Filtres cumulables : recherche par nom (côté client), fédérations et
 *   départements (multi-select). Si le compte porte des fédérations, elles
 *   s'imposent : pas de filtre fédération, la liste s'affiche d'emblée.
 * - Résultats groupés par département (cf. `groupClubsByDept`).
 * - Barre d'actions `sticky top-0` (Tout sélectionner + Ajouter) reste visible
 *   pendant le scroll de la liste.
 * - La liste est fermée à l'arrivée ; après un ajout, elle se referme et les
 *   filtres sont vidés.
 * - State interne : filtres + sélection. Le composant remonte uniquement les
 *   `clubIds` choisis via `onAdd` ; le parent gère l'appel API.
 */
export function UserClubsSearchPanel({
  linkedIdsSet,
  deptNameByCode,
  departments,
  isPending,
  scope,
  federations,
  onAdd,
}: UserClubsSearchPanelProps) {
  const [searchName, setSearchName] = useState('');
  const [fedeCodes, setFedeCodes] = useState<string[]>([]);
  const [deptCodes, setDeptCodes] = useState<string[]>([]);
  const [selectedToAdd, setSelectedToAdd] = useState<Set<number>>(new Set());
  // Liste fermée à l'arrivée et après un ajout ; toucher à un filtre l'ouvre.
  const [closed, setClosed] = useState(true);

  // Fédérations imposées par le compte ; `null` = filtre au choix (compte sans
  // fédération, ou délégué : son périmètre fait déjà la limite).
  const imposedFedes = !scope && federations && federations.length > 0 ? federations : null;

  const searchFedes = imposedFedes ?? fedeCodes;
  const searchEnabled = imposedFedes !== null || fedeCodes.length > 0 || deptCodes.length > 0;

  const searchQuery = useClubsLegacySearch({ fedes: searchFedes, depts: deptCodes });

  const fedeOptions = useMemo(
    () => (scope ? FEDE_OPTIONS.filter(o => scope.some(d => d.fede === o.value)) : FEDE_OPTIONS),
    [scope],
  );

  // Une délégation sans département couvre toute la fédération : dans ce cas
  // tous les départements restent proposés.
  const departmentOptions: MultiSelectOption[] = useMemo(() => {
    const limited = scope && scope.every(d => d.depts.length > 0);
    const allowed = limited ? new Set(scope.flatMap(d => d.depts)) : null;
    return departments
      .filter(d => !allowed || allowed.has(d.code))
      .map(d => ({ value: d.code, label: `${d.name} (${d.code})` }));
  }, [departments, scope]);

  // Filtre par nom côté client (l'endpoint legacy ne supporte pas search).
  const filteredResults: ClubType[] = useMemo(() => {
    // Filtré aussi ici : pendant un rechargement, la requête garde les
    // résultats précédents, qui peuvent être ceux d'une autre fédération.
    const all = (searchQuery.data ?? []).filter(
      c => !imposedFedes || (c.fede !== null && imposedFedes.includes(c.fede)),
    );
    const raw = scope ? all.filter(c => isClubInDelegations(c, scope)) : all;
    const q = normalizeClubName(searchName);
    if (!q) {return raw;}
    return raw.filter(
      c =>
        normalizeClubName(c.longName).includes(q) ||
        (c.shortName ? normalizeClubName(c.shortName).includes(q) : false),
    );
  }, [searchQuery.data, searchName, scope, imposedFedes]);

  const truncated = filteredResults.length > RESULTS_LIMIT;
  const visibleResults = truncated ? filteredResults.slice(0, RESULTS_LIMIT) : filteredResults;
  const addableVisible = visibleResults.filter(c => !linkedIdsSet.has(c.id));
  const selectedAddable = visibleResults.filter(
    c => selectedToAdd.has(c.id) && !linkedIdsSet.has(c.id),
  );

  const groupedResults = useMemo(
    () => groupClubsByDept(visibleResults, deptNameByCode),
    [visibleResults, deptNameByCode],
  );

  const allAddableVisibleChecked =
    addableVisible.length > 0 && addableVisible.every(c => selectedToAdd.has(c.id));

  const handleToggleOne = (clubId: number, checked: boolean) => {
    setSelectedToAdd(prev => {
      const next = new Set(prev);
      if (checked) {next.add(clubId);}
      else {next.delete(clubId);}
      return next;
    });
  };

  const handleToggleAllVisible = (checked: boolean) => {
    setSelectedToAdd(prev => {
      const next = new Set(prev);
      if (checked) {addableVisible.forEach(c => next.add(c.id));}
      else {addableVisible.forEach(c => next.delete(c.id));}
      return next;
    });
  };

  const handleAddSelection = async () => {
    if (selectedAddable.length === 0) {return;}
    await onAdd(
      selectedAddable.map(c => c.id),
      selectedAddable,
    );
    close();
  };

  /** Referme la liste et repart de zéro : sélection et filtres vidés. */
  const close = () => {
    setSelectedToAdd(new Set());
    setSearchName('');
    setFedeCodes([]);
    setDeptCodes([]);
    setClosed(true);
  };

  const changeFilter = <T,>(apply: (value: T) => void) => (value: T) => {
    apply(value);
    setClosed(false);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-col sm:flex-row gap-2">
        <Input
          placeholder="Ajouter un ou plusieurs clubs par nom…"
          value={searchName}
          onChange={e => changeFilter(setSearchName)(e.target.value)}
          className="h-9 flex-1"
        />
        {!imposedFedes && (
          <MultiSelect
            options={fedeOptions}
            selected={fedeCodes}
            onChange={changeFilter(setFedeCodes)}
            placeholder="Toutes fédés"
            className="w-full sm:w-44"
          />
        )}
        <MultiSelect
          options={departmentOptions}
          selected={deptCodes}
          onChange={changeFilter(setDeptCodes)}
          placeholder="Départements"
          className="w-full sm:w-56"
        />
      </div>

      {!searchEnabled ? (
        <p className="text-sm text-muted-foreground py-2">
          Sélectionnez une fédération ou un département pour afficher des clubs à ajouter
        </p>
      ) : closed ? (
        // Fédération déduite du compte : aucun filtre à toucher pour ouvrir la liste.
        <Button type="button" variant="outline" size="sm" onClick={() => setClosed(false)}>
          Afficher les clubs pouvant être ajoutés
        </Button>
      ) : searchQuery.isLoading ? (
        <p className="text-sm text-muted-foreground py-2">Recherche…</p>
      ) : filteredResults.length === 0 ? (
        <p className="text-sm text-muted-foreground py-2">
          Aucun club ne correspond à ces filtres.
        </p>
      ) : (
        <>
          {/* Container scrollable unique : la barre d'actions est sticky pour
              rester visible quand l'utilisateur fait défiler une longue liste. */}
          <div className="max-h-[500px] overflow-y-auto border rounded-md bg-background">
            <div className="sticky top-0 z-10 bg-background border-b px-3 py-2 flex items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <Checkbox
                  checked={allAddableVisibleChecked}
                  onCheckedChange={checked => handleToggleAllVisible(!!checked)}
                  disabled={addableVisible.length === 0}
                />
                <span>
                  Tout sélectionner ({pluralize(addableVisible.length, 'ajoutable')}
                  {truncated ? ` sur ${filteredResults.length}` : ''})
                </span>
              </label>
              <div className="flex items-center gap-2">
                <Button type="button" variant="ghost" size="sm" onClick={close} className="gap-1.5">
                  <X className="h-4 w-4" />
                  Fermer
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void handleAddSelection()}
                  disabled={selectedAddable.length === 0 || isPending}
                  className="gap-1.5"
                >
                  <Plus className="h-4 w-4" />
                  Ajouter ({selectedAddable.length})
                </Button>
              </div>
            </div>

            <div>
              {groupedResults.map(group => (
                <div key={group.key}>
                  <div className="bg-muted/60 px-3 py-1.5 text-xs font-semibold text-foreground/80 border-t first:border-t-0 border-b">
                    {group.label}
                    <span className="ml-1.5 font-normal text-muted-foreground">
                      · {pluralize(group.clubs.length, 'club')}
                    </span>
                  </div>
                  <div className="divide-y">
                    {group.clubs.map(club => {
                      const isLinked = linkedIdsSet.has(club.id);
                      const isChecked = selectedToAdd.has(club.id);
                      return (
                        <label
                          key={club.id}
                          className={`flex items-center gap-2 px-3 py-2 text-sm ${
                            isLinked
                              ? 'opacity-50 cursor-not-allowed'
                              : 'cursor-pointer hover:bg-muted/50'
                          }`}
                        >
                          <Checkbox
                            checked={isLinked || isChecked}
                            disabled={isLinked || isPending}
                            onCheckedChange={checked => handleToggleOne(club.id, !!checked)}
                          />
                          <span className="flex-1">
                            <span className="font-medium">{club.longName}</span>
                            {club.shortName && club.shortName !== club.longName && (
                              <span className="text-muted-foreground"> · {club.shortName}</span>
                            )}
                          </span>
                          <span className="text-xs text-muted-foreground shrink-0">
                            {club.fede ?? '-'}
                          </span>
                          {isLinked && (
                            <span className="text-xs text-muted-foreground italic">déjà lié</span>
                          )}
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {truncated && (
            <p className="text-xs text-muted-foreground italic">
              Affichage limité aux {RESULTS_LIMIT} premiers résultats sur {filteredResults.length}.
              Affinez les filtres pour réduire la liste.
            </p>
          )}
        </>
      )}
    </div>
  );
}
