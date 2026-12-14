import { useRef, useState, type ReactNode } from 'react';

import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useUserClubs } from '@/hooks/useUsers';
import { pluralize } from '@/lib/pluralize';
import type { ClubType } from '@/types/clubs';
import { showErrorToast } from '@/utils/error-handler/error-handler';

const LISTED_CLUBS = 10;

/**
 * Clubs que le compte perd si ses fédérations passent de `saved` à `next` :
 * même règle que l'API (`clubsOfLostFederations`), qui les retire à
 * l'enregistrement. Liste vide = toutes les fédérations.
 */
const lostClubs = (clubs: ClubType[], saved: string[], next: string[]): ClubType[] => {
  if (next.length === 0) {
    return [];
  }
  const inList = (list: string[], club: ClubType) => list.includes(club.fede ?? '');
  return clubs.filter(c => (saved.length === 0 || inList(saved, c)) && !inList(next, c));
};

/**
 * Garde-fou avant d'enregistrer de nouvelles fédérations sur un compte : si des
 * clubs rattachés n'en font plus partie, une fenêtre les liste et demande
 * confirmation. `confirm` répond `true` quand il n'y a rien à perdre ou que
 * l'utilisateur accepte, `false` s'il refuse ou si les clubs du compte sont
 * illisibles ; `dialog` est à rendre une fois dans le composant.
 */
export function useLostClubsConfirm(userId: number | undefined, savedFederations: string[]) {
  const clubsQuery = useUserClubs(userId);
  const [pending, setPending] = useState<{ clubs: ClubType[]; next: string[] } | null>(null);
  // Réponse attendue par l'appel `confirm` en cours.
  const resolver = useRef<((accepted: boolean) => void) | null>(null);

  const settle = (accepted: boolean) => {
    resolver.current?.(accepted);
    resolver.current = null;
    setPending(null);
  };

  const confirm = async (next: string[]): Promise<boolean> => {
    // Aucune restriction demandée : aucun club ne peut être retiré.
    if (next.length === 0) {
      return true;
    }
    // Clubs pas encore connus : on les attend, plutôt que de conclure qu'il n'y a rien à perdre.
    const loaded = clubsQuery.data ?? (await clubsQuery.refetch()).data;
    if (!loaded) {
      showErrorToast(
        "Enregistrement annulé : les clubs du compte n'ont pas pu être vérifiés. Réessayez.",
      );
      return false;
    }
    const clubs = lostClubs(loaded, savedFederations, next);
    if (clubs.length === 0) {
      return true;
    }
    setPending({ clubs, next });
    return new Promise(resolve => {
      resolver.current = resolve;
    });
  };

  const listed = pending?.clubs.slice(0, LISTED_CLUBS) ?? [];
  const others = (pending?.clubs.length ?? 0) - listed.length;
  const description = pending
    ? `Ce compte sera limité à ${pending.next.join(', ')}. ` +
      `${pluralize(pending.clubs.length, 'club sera retiré', 'clubs seront retirés')} du compte : ` +
      listed.map(c => `${c.longName} (${c.fede ?? 'sans fédération'})`).join(', ') +
      (others > 0 ? `, et ${pluralize(others, 'autre', 'autres')}` : '') +
      '.'
    : '';

  const dialog: ReactNode = (
    <ConfirmDialog
      open={pending !== null}
      onOpenChange={open => {
        if (!open) {
          settle(false);
        }
      }}
      title="Retirer des clubs du compte ?"
      description={description}
      confirmLabel="Retirer et enregistrer"
      variant="warning"
      onConfirm={() => settle(true)}
    />
  );

  return { confirm, dialog };
}
