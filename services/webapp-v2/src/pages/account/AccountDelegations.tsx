import { ShieldCheck } from 'lucide-react';

import { Badge } from '@/components/ui/badge.tsx';
import type { UserDelegation } from '@/types/users';

type AccountDelegationsProps = {
  delegations: UserDelegation[];
  deptNameByCode: Map<string, string>;
};

/**
 * En-tête de « Mon compte » : une ligne par délégation, avec la fédération et
 * les départements concernés. Rien si le compte n'est pas délégué.
 */
export function AccountDelegations({ delegations, deptNameByCode }: AccountDelegationsProps) {
  if (delegations.length === 0) {
    return null;
  }

  return (
    <div className="mt-3 space-y-2">
      {delegations.map(delegation => (
        <div key={delegation.fede} className="flex items-center gap-2 flex-wrap">
          <Badge className="gap-1">
            <ShieldCheck className="h-3 w-3" aria-hidden />
            Délégué {delegation.fede}
          </Badge>
          {delegation.depts.length > 0 ? (
            delegation.depts.map(code => (
              <Badge key={code} variant="outline" className="border-primary/25 bg-primary/10 text-primary">
                {deptNameByCode.has(code) ? `${deptNameByCode.get(code)} (${code})` : code}
              </Badge>
            ))
          ) : (
            <span className="text-sm text-muted-foreground">Tous les départements</span>
          )}
        </div>
      ))}
    </div>
  );
}
