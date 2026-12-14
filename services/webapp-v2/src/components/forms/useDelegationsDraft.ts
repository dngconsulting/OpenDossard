import { useState } from 'react';

import { useSetUserDelegations, useUserDelegations } from '@/hooks/useUsers';
import type { UserDelegation } from '@/types/users';

/** Même contenu, quel que soit l'ordre des fédérations et des départements. */
const signature = (delegations: UserDelegation[]): string =>
  JSON.stringify(
    delegations
      .map(d => ({ fede: d.fede, depts: [...d.depts].sort() }))
      .sort((a, b) => a.fede.localeCompare(b.fede)),
  );

/**
 * Délégations d'un compte en cours d'édition. Comme les fédérations, elles ne
 * partent qu'avec « Enregistrer » : cocher une délégation ou choisir ses
 * départements ne fait aucun appel, `save` les envoie après la mise à jour du
 * compte.
 *
 * `userId` absent = pas de délégations à gérer (création, ou acteur délégué).
 */
export function useDelegationsDraft(userId: number | undefined) {
  const query = useUserDelegations(userId);
  const mutation = useSetUserDelegations();
  // `null` = pas encore modifié : la valeur affichée est celle du serveur.
  const [edited, setEdited] = useState<UserDelegation[] | null>(null);

  const delegations = edited ?? query.data ?? [];

  /**
   * Enregistre les délégations des fédérations que le compte porte encore. À
   * appeler après la mise à jour du compte : l'API refuse de déléguer une
   * fédération que le compte ne porte pas. Sans effet si rien n'a changé, ou
   * si la liste du serveur n'a pas pu être lue (on ne l'écrase pas à l'aveugle).
   */
  const save = async (federations: string[]): Promise<void> => {
    if (!userId || !query.data) {
      return;
    }
    const next = delegations.filter(d => federations.includes(d.fede));
    if (signature(next) !== signature(query.data)) {
      await mutation.mutateAsync({ userId, delegations: next });
    }
    // On reste sur la fiche après l'enregistrement : le brouillon repart de ce qui vient d'être enregistré.
    setEdited(next);
  };

  return {
    delegations,
    setDelegations: setEdited,
    isLoading: query.isLoading,
    loadFailed: query.isError,
    save,
  };
}
