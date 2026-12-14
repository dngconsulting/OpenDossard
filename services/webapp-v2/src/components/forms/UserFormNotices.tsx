import { Info } from 'lucide-react';

import type { ReactNode } from 'react';

function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-2 rounded-md bg-blue-50 p-3 text-sm text-blue-900 dark:bg-blue-950/40 dark:text-blue-100">
      <Info className="h-4 w-4 mt-0.5 shrink-0" aria-hidden />
      <p>{children}</p>
    </div>
  );
}

/** Compte mixte vu par un délégué : seuls ses rattachements sont modifiables. */
export function ClubsOnlyNotice() {
  return (
    <Notice>
      Ce compte ne relève pas seulement de votre périmètre. Vous pouvez seulement ajouter ou retirer
      ses clubs de votre périmètre ; son profil appartient à d&apos;autres fédérations et doit être
      géré par un administrateur.
    </Notice>
  );
}

/**
 * Création d'un compte par un délégué : il choisit le mot de passe, le
 * titulaire doit le remplacer pour être le seul à le connaître.
 */
export function PasswordChangeNotice() {
  return (
    <Notice>
      Vous choisissez ce mot de passe à la place du titulaire du compte. En le lui transmettant,{' '}
      <strong>demandez-lui de le changer dès sa première connexion</strong>, depuis la page
      &laquo;&nbsp;Mon compte&nbsp;&raquo;.
    </Notice>
  );
}

/**
 * Création d'un Organisateur par un super admin : sans compte enregistré, pas
 * de clubs à associer. Affiché seulement si le rôle Organisateur est choisi.
 */
export function ClubsAfterCreationNotice() {
  return (
    <Notice>
      Les <strong>clubs gérés</strong> par cet organisateur seront à associer{' '}
      <strong>après la création</strong> : enregistrez d&apos;abord ce nouvel utilisateur, sa fiche
      s&apos;ouvre ensuite avec la section &laquo;&nbsp;Clubs gérés&nbsp;&raquo;.
    </Notice>
  );
}
