import { ShieldCheck } from 'lucide-react';

import type { UserDelegation } from '@/types/users';

type DelegatedClubsNoteProps = {
  delegations: UserDelegation[];
  /** `true` sur « Mon compte » : le texte s'adresse au délégué lui-même. */
  ownAccount?: boolean;
};

const scopeLabel = (delegation: UserDelegation): string =>
  delegation.depts.length > 0
    ? `Tous les clubs ${delegation.fede} — ${delegation.depts.join(', ')}`
    : `Tous les clubs ${delegation.fede}`;

/**
 * Rappel, dans un encart « Clubs gérés », que le compte est aussi organisateur
 * de tous les clubs de ses délégations : ils ne figurent pas un par un dans la
 * liste des clubs liés.
 */
export function DelegatedClubsNote({ delegations, ownAccount = false }: DelegatedClubsNoteProps) {
  if (delegations.length === 0) {
    return null;
  }

  return (
    <div className="rounded-md bg-primary/5 p-3">
      <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <ShieldCheck className="h-4 w-4 text-primary" aria-hidden />
        Clubs gérés par délégation
      </p>
      {/* Retrait aligné sur le texte du titre : la liste se lit comme son contenu. */}
      <div className="mt-1 pl-6 space-y-2">
        <p className="text-sm text-muted-foreground">
          {ownAccount
            ? 'Vous avez les droits pour gérer tous ces clubs'
            : 'Ce compte a les droits pour gérer tous ces clubs'}
        </p>
        <ul className="space-y-1.5">
          {delegations.map(delegation => (
            <li key={delegation.fede} className="flex items-center gap-2 text-sm font-medium text-foreground">
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" aria-hidden />
              {scopeLabel(delegation)}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
