import { ShieldCheck } from 'lucide-react';
import { useMemo } from 'react';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { MultiSelect, type MultiSelectOption } from '@/components/ui/multi-select';
import { useDepartments } from '@/hooks/useDepartments';
import { USER_FEDERATIONS, type UserDelegation, type UserFederation } from '@/types/users';

type UserDelegationsSectionProps = {
  /**
   * Fédérations cochées dans le formulaire : une ligne par fédération, qui
   * apparaît ou disparaît dès qu'on coche.
   */
  federations: UserFederation[];
  /** Délégations en cours d'édition, détenues par le formulaire parent. */
  delegations: UserDelegation[];
  onChange: (delegations: UserDelegation[]) => void;
  /** Liste du serveur pas encore lue : rien n'est modifiable. */
  isLoading: boolean;
  loadFailed: boolean;
};

/**
 * Section « Délégation » du formulaire user (super admin, mode édition).
 *
 * Une ligne par fédération cochée dans le formulaire : cocher la case fait du
 * compte un délégué pour cette fédération (organisateur de ses clubs + gestion
 * de leurs comptes) ; les départements limitent son périmètre (aucun = toute
 * la fédération).
 *
 * Rien n'est enregistré ici : fédérations et délégations partent ensemble avec
 * « Enregistrer ». Une fédération décochée perd sa ligne, et sa délégation
 * n'est pas enregistrée.
 */
export function UserDelegationsSection({
  federations,
  delegations,
  onChange,
  isLoading,
  loadFailed,
}: UserDelegationsSectionProps) {
  const departmentsQuery = useDepartments();
  const departmentOptions: MultiSelectOption[] = useMemo(
    () =>
      (departmentsQuery.data ?? []).map(d => ({ value: d.code, label: `${d.name} (${d.code})` })),
    [departmentsQuery.data],
  );

  const toggle = (fede: UserFederation, checked: boolean) =>
    onChange(
      checked ? [...delegations, { fede, depts: [] }] : delegations.filter(d => d.fede !== fede),
    );

  const setDepts = (fede: UserFederation, depts: string[]) =>
    onChange(delegations.map(d => (d.fede === fede ? { ...d, depts } : d)));

  // Sans la liste actuelle, l'enregistrement écraserait les délégations
  // existantes : la section reste verrouillée tant qu'elle n'est pas chargée.
  const disabled = isLoading || loadFailed;

  // Ordre fixe, quel que soit l'ordre dans lequel les fédérations ont été cochées.
  const rows = USER_FEDERATIONS.filter(f => federations.includes(f));
  const removedOnSave = delegations.map(d => d.fede).filter(f => !federations.includes(f));

  return (
    <Card className="bg-slate-100 dark:bg-muted/50 border-slate-200 dark:border-muted">
      <CardHeader className="pb-0">
        <CardTitle className="flex items-center gap-2 text-base">
          <ShieldCheck className="h-4 w-4 text-primary" />
          Délégation
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Un délégué a autorité sur les clubs de son périmètre : il peut en être organisateur
          (épreuves, engagements, classements) et il crée et gère lui-même les comptes Organisateur
          de ces clubs. Aucun département sélectionné = toute la fédération. Un délégué est
          généralement un responsable officiant dans un comité départemental, régional ou national.
        </p>
        {loadFailed && (
          <p className="text-sm text-destructive">
            Impossible de charger les délégations de ce compte. Rechargez la page avant de les
            modifier.
          </p>
        )}
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Ajoutez d&apos;abord une fédération au compte : seules les fédérations du compte peuvent
            être déléguées.
          </p>
        ) : (
          <div className="space-y-3">
            {rows.map(fede => {
              const delegation = delegations.find(d => d.fede === fede);
              const locked = disabled;
              return (
                <div key={fede} className="grid grid-cols-1 sm:grid-cols-[14rem_1fr] gap-2 items-center">
                  <div className="flex items-center gap-2 text-sm">
                    <Checkbox
                      id={`delegation-${fede}`}
                      checked={!!delegation}
                      disabled={locked}
                      // Fond blanc et bordure marquée : la case reste lisible sur le fond gris de la carte.
                      className="bg-background border-slate-400 dark:border-slate-500"
                      onCheckedChange={checked => toggle(fede, !!checked)}
                    />
                    <label
                      htmlFor={`delegation-${fede}`}
                      className={locked ? 'cursor-not-allowed text-muted-foreground' : 'cursor-pointer'}
                    >
                      Délégué <strong>{fede}</strong>
                    </label>
                  </div>
                  {delegation && (
                    <div className="flex items-center gap-2">
                      <span className="text-sm shrink-0">Pour le ou les départements</span>
                      <MultiSelect
                        options={departmentOptions}
                        selected={delegation.depts}
                        onChange={depts => setDepts(fede, depts)}
                        placeholder="Toutes les régions"
                        // Largeur bornée : le contenu est court (« 3 sélectionnés », un nom de département).
                        className={`min-w-0 flex-1 sm:max-w-xs ${locked ? 'pointer-events-none opacity-50' : ''}`}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
        {removedOnSave.length > 0 && (
          <p className="text-sm text-muted-foreground">
            {removedOnSave.length > 1 ? 'Les délégations' : 'La délégation'}{' '}
            {removedOnSave.join(', ')} {removedOnSave.length > 1 ? 'seront retirées' : 'sera retirée'}{' '}
            à l&apos;enregistrement du compte.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
