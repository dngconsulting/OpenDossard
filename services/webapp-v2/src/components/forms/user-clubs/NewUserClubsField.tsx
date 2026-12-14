import { Building2 } from 'lucide-react';
import { useMemo } from 'react';

import { LinkedClubsList } from '@/components/forms/user-clubs/LinkedClubsList';
import { UserClubsSearchPanel } from '@/components/forms/user-clubs/UserClubsSearchPanel';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useDepartments } from '@/hooks/useDepartments';
import type { ClubType } from '@/types/clubs';
import type { UserDelegation } from '@/types/users';

type NewUserClubsFieldProps = {
  /** Clubs choisis : la valeur est détenue par le formulaire parent. */
  clubs: ClubType[];
  onChange: (clubs: ClubType[]) => void;
  scope: UserDelegation[];
  /** « Prénom Nom » en cours de saisie, repris dans le titre. Vide = titre sans nom. */
  ownerName?: string;
  /** Affiche le message « au moins un club » (après une tentative d'envoi). */
  showRequiredError: boolean;
};

/**
 * Choix des clubs d'un compte créé par un délégué. Le compte n'existe pas
 * encore : rien n'est envoyé ici, la sélection part avec la création.
 */
export function NewUserClubsField({
  clubs,
  onChange,
  scope,
  ownerName,
  showRequiredError,
}: NewUserClubsFieldProps) {
  const departmentsQuery = useDepartments();
  const selectedIds = useMemo(() => new Set(clubs.map(c => c.id)), [clubs]);
  const deptNameByCode = useMemo(
    () => new Map((departmentsQuery.data ?? []).map(d => [d.code, d.name])),
    [departmentsQuery.data],
  );

  return (
    <Card className="bg-slate-100 dark:bg-muted/50 border-slate-200 dark:border-muted">
      <CardHeader className="pb-0">
        <CardTitle className="flex items-center gap-2 text-base">
          <Building2 className="h-4 w-4 text-primary" />
          {ownerName ? `Clubs gérés par ${ownerName}` : 'Clubs gérés'}
          <span className="text-destructive">*</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <UserClubsSearchPanel
          linkedIdsSet={selectedIds}
          deptNameByCode={deptNameByCode}
          departments={departmentsQuery.data ?? []}
          isPending={false}
          scope={scope}
          onAdd={(_ids, added) => onChange([...clubs, ...added])}
        />

        <div className="border-t" />

        <LinkedClubsList
          linkedClubs={clubs}
          deptNameByCode={deptNameByCode}
          isLoading={false}
          onRemove={clubId => onChange(clubs.filter(c => c.id !== clubId))}
          title="Clubs choisis pour cet organisateur"
          emptyMessage="Aucun club choisi. Utilisez la recherche ci-dessus."
        />
        {showRequiredError && clubs.length === 0 && (
          <p className="text-sm text-destructive">Choisissez au moins un club de votre périmètre.</p>
        )}
      </CardContent>
    </Card>
  );
}
