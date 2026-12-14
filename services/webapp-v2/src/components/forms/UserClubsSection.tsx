import { Building2, Info, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';

import { DelegatedClubsNote } from '@/components/forms/user-clubs/DelegatedClubsNote';
import { LinkedClubsList } from '@/components/forms/user-clubs/LinkedClubsList';
import { UserClubsSearchPanel } from '@/components/forms/user-clubs/UserClubsSearchPanel';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useDepartments } from '@/hooks/useDepartments';
import { useSetUserClubs, useUserClubs } from '@/hooks/useUsers';
import { pluralize } from '@/lib/pluralize';
import type { ClubType } from '@/types/clubs';
import type { ManagementLevel, UserDelegation } from '@/types/users';
import { showSuccessToast } from '@/utils/error-handler/error-handler';
import { isClubInDelegations } from '@/utils/user-management';

type UserClubsSectionProps = {
  userId: number;
  /** « Prénom Nom » du compte, repris dans le titre. Vide = titre sans nom. */
  ownerName?: string;
  /**
   * Périmètre du délégué connecté : il n'ajoute et ne retire que des clubs de
   * ce périmètre. Absent = super admin, aucune limite.
   */
  scope?: UserDelegation[];
  /**
   * Fédérations **enregistrées** du compte : seuls leurs clubs sont proposés à
   * l'ajout (vide = toutes). C'est sur elles que l'API contrôle un ajout.
   */
  federations?: string[];
  /** Fédérations en cours de saisie, pas encore enregistrées : pour prévenir de l'écart. */
  draftFederations?: string[];
  /** Niveau de gestion du compte pour le délégué. */
  management?: ManagementLevel;
  /** Délégations du compte affiché : il est aussi organisateur de ces clubs. */
  delegations?: UserDelegation[];
};

/**
 * Section "Clubs gérés" du formulaire user (admin only, mode édition).
 *
 * Orchestrateur : détient la query `useUserClubs`, la mutation `useSetUserClubs`,
 * et le mapping département → nom partagé entre les deux blocs. La logique d'UI
 * est portée par les sous-composants :
 * - `UserClubsSearchPanel` : recherche + ajout (filtres fédé/dept, résultats groupés).
 * - `LinkedClubsList` : badges des clubs déjà liés (groupés par dept, retrait).
 *
 * Visibilité contrôlée par le parent : afficher uniquement si le rôle du user
 * contient ORGANISATEUR.
 */
export function UserClubsSection({
  userId,
  ownerName,
  scope,
  federations,
  draftFederations,
  management,
  delegations = [],
}: UserClubsSectionProps) {
  const userClubsQuery = useUserClubs(userId);
  const departmentsQuery = useDepartments();
  const setUserClubsMutation = useSetUserClubs();

  const [confirmRemoveAllOpen, setConfirmRemoveAllOpen] = useState(false);

  const linkedClubs = useMemo(() => userClubsQuery.data ?? [], [userClubsQuery.data]);
  const linkedIdsSet = useMemo(() => new Set(linkedClubs.map(c => c.id)), [linkedClubs]);

  const deptNameByCode = useMemo(
    () => new Map((departmentsQuery.data ?? []).map(d => [d.code, d.name])),
    [departmentsQuery.data],
  );

  const isPending = setUserClubsMutation.isPending;

  // Fédérations cochées mais pas encore enregistrées : leurs clubs ne sont pas
  // proposés tant que le compte n'est pas enregistré (sans objet pour un délégué).
  const saved = federations ?? [];
  const draft = draftFederations ?? saved;
  const unsavedFedes =
    scope || saved.length === 0
      ? null
      : draft.length === 0
        ? 'des autres fédérations'
        : draft.filter(f => !saved.includes(f)).join(', ') || null;

  // Délégué : un club hors périmètre ne se retire pas, et un compte qu'il gère
  // entièrement doit garder au moins un club (sinon : supprimer le compte).
  const canRemove = (club: ClubType): boolean =>
    !scope ||
    (isClubInDelegations(club, scope) && !(management === 'full' && linkedClubs.length === 1));

  const applyClubIds = async (nextIds: number[], successMsg: string) => {
    try {
      await setUserClubsMutation.mutateAsync({ userId, clubIds: nextIds });
      showSuccessToast(successMsg);
    } catch {
      // Le gestionnaire global affiche déjà la raison donnée par l'API.
    }
  };

  const handleAdd = async (clubIds: number[]) => {
    const nextIds = [...new Set([...linkedClubs.map(c => c.id), ...clubIds])];
    await applyClubIds(nextIds, `${pluralize(clubIds.length, 'club ajouté', 'clubs ajoutés')}`);
  };

  const handleRemove = async (clubId: number) => {
    const nextIds = linkedClubs.filter(c => c.id !== clubId).map(c => c.id);
    await applyClubIds(nextIds, 'Club retiré');
  };

  const handleRemoveAll = async () => {
    const count = linkedClubs.length;
    await applyClubIds([], `${pluralize(count, 'club retiré', 'clubs retirés')}`);
    setConfirmRemoveAllOpen(false);
  };

  return (
    <Card className="bg-slate-100 dark:bg-muted/50 border-slate-200 dark:border-muted">
      <CardHeader className="pb-0">
        <CardTitle className="flex items-center gap-2 text-base">
          <Building2 className="h-4 w-4 text-primary" />
          {ownerName ? `Clubs gérés par ${ownerName}` : 'Clubs gérés'}
          <span className="ml-2 text-xs font-normal text-muted-foreground">
            ({linkedClubs.length})
          </span>
          {!scope && linkedClubs.length > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="ml-auto h-7 text-destructive hover:text-destructive hover:bg-destructive/10"
              onClick={() => setConfirmRemoveAllOpen(true)}
              disabled={isPending}
            >
              <Trash2 className="h-3.5 w-3.5 mr-1" />
              Tout supprimer
            </Button>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <DelegatedClubsNote delegations={delegations} />

        {/* La liste et son titre passent avant la recherche : on dit ce que sont ces clubs avant de proposer d'en ajouter. */}
        <LinkedClubsList
          linkedClubs={linkedClubs}
          deptNameByCode={deptNameByCode}
          isLoading={userClubsQuery.isLoading}
          isPending={isPending}
          onRemove={handleRemove}
          canRemove={canRemove}
          // Sans délégation, le titre de la carte suffit : un sous-titre le répéterait.
          title={delegations.length > 0 ? 'Clubs gérés en plus de la délégation' : null}
          emptyMessage="Aucun club géré. Utiliser la recherche ci-dessous pour en ajouter."
          boxed={delegations.length > 0}
          getClubHref={club => `/club/${club.id}`}
        />

        <div className="border-t" />

        <UserClubsSearchPanel
          linkedIdsSet={linkedIdsSet}
          deptNameByCode={deptNameByCode}
          departments={departmentsQuery.data ?? []}
          isPending={isPending}
          scope={scope}
          federations={federations}
          onAdd={handleAdd}
        />
        {unsavedFedes && (
          <p className="flex items-center gap-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            <Info className="h-4 w-4 shrink-0" aria-hidden />
            Enregistrez d&apos;abord le compte pour pouvoir ajouter des clubs {unsavedFedes}.
          </p>
        )}
        {scope && (
          <p className="text-xs text-muted-foreground">
            Vous ne pouvez ajouter ou retirer que les clubs de votre périmètre. Un compte doit
            garder au moins un club : pour retirer le dernier, supprimez le compte.
          </p>
        )}
      </CardContent>

      <ConfirmDialog
        open={confirmRemoveAllOpen}
        onOpenChange={setConfirmRemoveAllOpen}
        title="Délier tous les clubs ?"
        description={`Cet organisateur va perdre l'accès aux ${pluralize(linkedClubs.length, 'club actuellement lié', 'clubs actuellement liés')}. Vous pourrez les rajouter ensuite via la recherche.`}
        confirmLabel="Tout supprimer"
        variant="destructive"
        onConfirm={() => void handleRemoveAll()}
        isLoading={isPending}
      />
    </Card>
  );
}
