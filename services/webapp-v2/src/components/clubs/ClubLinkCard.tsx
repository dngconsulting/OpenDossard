import { ChevronRight, type LucideIcon } from 'lucide-react';
import { Link } from 'react-router-dom';

import { Card, CardContent } from '@/components/ui/card';

type Props = {
  to: string;
  icon: LucideIcon;
  title: string;
  /** Nombre d'éléments de la liste ouverte, affiché après le titre. */
  count?: number;
};

/** Bloc cliquable de la fiche club, vers une liste filtrée sur ce club. */
export function ClubLinkCard({ to, icon: Icon, title, count }: Props) {
  return (
    <Link
      to={to}
      className="group mt-6 block rounded-xl outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <Card className="bg-slate-100 dark:bg-muted/50 border-slate-200 dark:border-muted transition-colors group-hover:border-primary/40 group-hover:bg-slate-200/70 dark:group-hover:bg-muted">
        <CardContent className="flex items-center gap-2">
          <Icon className="h-4 w-4 shrink-0 text-primary" aria-hidden />
          <span className="text-base leading-none font-semibold">{title}</span>
          {count !== undefined && (
            <span className="ml-2 text-xs text-muted-foreground">({count})</span>
          )}
          <ChevronRight
            className="ml-auto h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
            aria-hidden
          />
        </CardContent>
      </Card>
    </Link>
  );
}
