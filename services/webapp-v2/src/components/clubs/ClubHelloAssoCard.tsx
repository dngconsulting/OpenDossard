import { AlertTriangle, Check, X, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import type { HelloAssoLinkStatusDto } from '@/api/helloasso.api';
import { HelloAssoRoundLogo } from '@/components/common/HelloAssoRoundLogo';
import {
  HelloAssoRefreshStatusButton,
  HelloAssoVerifyAccountButton,
} from '@/components/HelloAssoCashInStatus';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';

type Tone = 'success' | 'warning' | 'error';

const TONES: Record<Tone, { icon: LucideIcon; className: string }> = {
  success: {
    icon: Check,
    className: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300',
  },
  warning: {
    icon: AlertTriangle,
    className: 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300',
  },
  error: { icon: X, className: 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300' },
};

type StatusRowProps = {
  tone: Tone;
  title: string;
  children: ReactNode;
  actions?: ReactNode;
};

/** Une ligne d'état : pastille de couleur, titre, explication, actions à droite. */
function StatusRow({ tone, title, children, actions }: StatusRowProps) {
  const { icon: Icon, className } = TONES[tone];
  return (
    <li className="flex flex-col gap-3 px-3 py-3 odd:bg-background even:bg-slate-50 sm:flex-row sm:items-center dark:odd:bg-white/5 dark:even:bg-transparent">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <span
          className={cn('flex size-6 shrink-0 items-center justify-center rounded-full', className)}
        >
          <Icon className="size-3.5" aria-hidden />
        </span>
        <div className="min-w-0 space-y-0.5 text-sm">
          <p className="leading-6 font-medium text-foreground">{title}</p>
          <p className="text-muted-foreground">{children}</p>
        </div>
      </div>
      {actions && <div className="flex shrink-0 flex-wrap gap-2 pl-9 sm:pl-0">{actions}</div>}
    </li>
  );
}

const formatDate = (iso: string) => new Date(iso).toLocaleDateString('fr-FR');

type Props = {
  clubId: number;
  status: Extract<HelloAssoLinkStatusDto, { linked: true }>;
};

/**
 * État HelloAsso d'un club lié : la liaison, puis la vérification du compte.
 * Seule la vérification conditionne l'encaissement : les paiements passent par
 * le token partenaire, une liaison expirée (token du club) ne les bloque pas.
 */
export function ClubHelloAssoCard({ clubId, status }: Props) {
  const { slug, expired, isCashInCompliant } = status;
  const linkedAt = formatDate(status.linkedAt);
  const expiresAt = formatDate(status.refreshTokenExpiresAt);
  // Liaison expirée : la relecture chez HelloAsso échouerait, il faut d'abord se reconnecter.
  const refreshButton = expired ? null : <HelloAssoRefreshStatusButton clubId={clubId} />;

  return (
    <Card className="mb-6 bg-slate-100 dark:bg-muted/50 border-slate-200 dark:border-muted">
      <CardHeader className="pb-0">
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          <HelloAssoRoundLogo size="1rem" />
          HelloAsso
          <span className="ml-2 text-xs font-normal text-muted-foreground">{slug}</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <ul className="overflow-hidden rounded-md border border-slate-200 dark:border-muted">
          {expired ? (
            <StatusRow tone="warning" title={`Liaison expirée depuis le ${expiresAt}`}>
              Cela ne bloque pas les paiements en ligne, mais le statut de vérification du compte ne
              peut plus être mis à jour. Cliquez sur{' '}
              <strong className="text-foreground">Reconnexion HelloAsso</strong>, en haut de la
              page, pour rétablir la liaison.
            </StatusRow>
          ) : (
            <StatusRow tone="success" title={`Club lié depuis le ${linkedAt}`}>
              Renouvellement automatique avant le {expiresAt}.
            </StatusRow>
          )}

          {isCashInCompliant === true && (
            <StatusRow tone="success" title="Compte vérifié par HelloAsso" actions={refreshButton}>
              Le club peut encaisser des paiements en ligne.
            </StatusRow>
          )}
          {isCashInCompliant === false && (
            <StatusRow
              tone="error"
              title="Compte non vérifié par HelloAsso"
              actions={
                <>
                  <HelloAssoVerifyAccountButton slug={slug} />
                  {refreshButton}
                </>
              }
            >
              Aucun paiement en ligne ne peut être encaissé ni activé tant que HelloAsso n&apos;a
              pas validé le dossier de vérification de l&apos;association.
            </StatusRow>
          )}
          {isCashInCompliant === null && (
            <StatusRow
              tone="warning"
              title="Statut de vérification du compte inconnu"
              actions={refreshButton}
            >
              {expired
                ? 'Rétablissez la liaison, puis rafraîchissez le statut avant d’activer le paiement en ligne.'
                : 'Rafraîchissez-le avant d’activer le paiement en ligne.'}
            </StatusRow>
          )}
        </ul>

        <div className="space-y-1 text-xs text-muted-foreground">
          <p>
            La fiche du club est en lecture seule tant qu&apos;il est lié à HelloAsso. Cliquez sur{' '}
            <strong>Délier</strong> pour la modifier ; vous pourrez refaire la liaison ensuite.
          </p>
          <p>
            HelloAsso propose ses services gratuitement aux associations et prend à sa charge tous
            les frais de transaction : le club reçoit la totalité des sommes versées. Les
            contributions volontaires laissées par les payeurs sont son unique source de revenus.
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
