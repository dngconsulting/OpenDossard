import { Info, Link2, Loader2 } from 'lucide-react';
import { useState } from 'react';

import { NewUserClubsField } from '@/components/forms/user-clubs/NewUserClubsField';
import { Button } from '@/components/ui/button';
import { useLinkExistingUser } from '@/hooks/useUsers';
import type { ClubType } from '@/types/clubs';
import type { UserDelegation } from '@/types/users';
import { showErrorToast, showSuccessToast } from '@/utils/error-handler/error-handler';

type LinkExistingAccountProps = {
  email: string;
  scope: UserDelegation[];
  /** Retour à la saisie de l'adresse. */
  onChangeEmail: () => void;
  onSuccess: () => void;
};

/**
 * Un compte existe déjà pour l'adresse saisie : le délégué ne saisit ni
 * identité ni mot de passe, il choisit seulement les clubs à ajouter à ce
 * compte (pris dans son périmètre, qui borne ce qu'il peut attribuer). Du compte, seule l'adresse est affichée.
 */
export function LinkExistingAccount({
  email,
  scope,
  onChangeEmail,
  onSuccess,
}: LinkExistingAccountProps) {
  const [clubs, setClubs] = useState<ClubType[]>([]);
  const [submitted, setSubmitted] = useState(false);
  const linkExisting = useLinkExistingUser();

  const handleLink = async () => {
    setSubmitted(true);
    if (clubs.length === 0) {
      return;
    }
    try {
      await linkExisting.mutateAsync({ email, clubIds: clubs.map(c => c.id) });
      showSuccessToast('Clubs ajoutés au compte');
      onSuccess();
    } catch {
      showErrorToast("Impossible d'ajouter ces clubs au compte");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-2 rounded-md bg-blue-50 p-3 text-sm text-blue-900 dark:bg-blue-950/40 dark:text-blue-100">
        <Info className="h-4 w-4 mt-0.5 shrink-0" aria-hidden />
        <div className="space-y-1">
          <p>
            Un compte existe déjà pour <strong>{email}</strong>. Choisissez les clubs à lui
            ajouter : son identité et son mot de passe ne changent pas.
          </p>
          <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={onChangeEmail}>
            Utiliser une autre adresse
          </Button>
        </div>
      </div>

      <NewUserClubsField
        clubs={clubs}
        onChange={setClubs}
        scope={scope}
        showRequiredError={submitted}
      />

      <div className="flex justify-end">
        <Button type="button" size="sm" onClick={() => void handleLink()} disabled={linkExisting.isPending}>
          {linkExisting.isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Link2 className="h-4 w-4" />
          )}
          Ajouter ces clubs au compte
        </Button>
      </div>
    </div>
  );
}
