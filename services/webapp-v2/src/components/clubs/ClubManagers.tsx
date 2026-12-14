import { Users } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useClubManagers } from '@/hooks/useClubs';
import type { ClubManager } from '@/types/clubs';

const displayName = (manager: ClubManager): string =>
  [manager.firstName, manager.lastName]
    .map(part => part?.trim())
    .filter(Boolean)
    .join(' ');

/**
 * Gestionnaires d'un club : les comptes qui y sont rattachés et les délégués
 * dont le périmètre le couvre. Visible de tout organisateur, même en lecture
 * seule sur le club : il sait ainsi qui joindre.
 */
export function ClubManagers({ clubId }: { clubId: number }) {
  const { data: managers } = useClubManagers(clubId);

  if (!managers) {
    return null;
  }

  return (
    <Card className="mt-6 bg-slate-100 dark:bg-muted/50 border-slate-200 dark:border-muted">
      <CardHeader className="pb-0">
        <CardTitle className="flex items-center gap-2 text-base">
          <Users className="h-4 w-4 text-primary" aria-hidden />
          Gestionnaires du club
          <span className="ml-2 text-xs font-normal text-muted-foreground">
            ({managers.length})
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent>
        {managers.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Aucun compte n&apos;est rattaché à ce club et aucun délégué ne le couvre.
          </p>
        ) : (
          <ul className="overflow-hidden rounded-md border border-slate-200 dark:border-muted">
            {managers.map(manager => {
              const name = displayName(manager);
              return (
                // Une ligne sur deux plus claire, pour suivre nom et adresse d'un regard.
                <li
                  key={manager.id}
                  className="grid grid-cols-1 items-center gap-x-4 gap-y-0.5 px-3 py-2 text-sm odd:bg-background even:bg-slate-50 sm:grid-cols-[minmax(0,16rem)_minmax(0,1fr)_auto] dark:odd:bg-white/5 dark:even:bg-transparent"
                >
                  <span className="truncate font-medium text-foreground">{name || '—'}</span>
                  {manager.email ? (
                    <a
                      href={`mailto:${manager.email}`}
                      className="truncate text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                    >
                      {manager.email}
                    </a>
                  ) : (
                    <span />
                  )}
                  {manager.delegate ? <Badge variant="secondary">Délégué</Badge> : <span />}
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
