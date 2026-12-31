import {
  ArrowLeft,
  CalendarDays,
  ChevronRight,
  IdCard,
  Loader2,
  Lock,
  Save,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';

import { ClubHelloAssoCard } from '@/components/clubs/ClubHelloAssoCard';
import { ClubLinkCard } from '@/components/clubs/ClubLinkCard';
import { ClubManagers } from '@/components/clubs/ClubManagers';
import { LastModificationInfo } from '@/components/common/LastModificationInfo';
import { ClubForm } from '@/components/forms/ClubForm';
import { HelloAssoConnectButton } from '@/components/HelloAssoConnectButton';
import { HelloAssoUnlinkButton } from '@/components/HelloAssoUnlinkButton';
import Layout from '@/components/layout/Layout';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  useAccessibleClubs,
  useClub,
  useClubManagers,
  useClubReferences,
} from '@/hooks/useClubs';
import { useHelloAssoStatus } from '@/hooks/useHelloAssoAuth';
import { isHelloAssoLanding } from '@/hooks/useHelloAssoLanding';
import useUserStore from '@/store/UserStore';
import type { ClubType } from '@/types/clubs';
import { isClubInDelegations } from '@/utils/user-management';

export default function ClubDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const isCreating = !id;
  const clubId = id ? parseInt(id, 10) : undefined;

  const { data: club, isLoading } = useClub(clubId);
  const { data: references } = useClubReferences(clubId);
  const { data: helloAssoStatus } = useHelloAssoStatus(clubId);
  const { canEditClub, isLoading: isLoadingScope } = useAccessibleClubs();
  // Hors scope = on connaît le scope ET il ne contient pas ce club. Pendant
  // le chargement du scope on reste optimiste (canEditClub renvoie true) pour
  // éviter de griser brièvement le formulaire au mount.
  const isOutOfScope = !isCreating && !isLoadingScope && !canEditClub(clubId);
  // Département : modifiable par un admin, par un délégué qui couvre le club,
  // ou par le seul compte rattaché (même règle que l'API, qui fait foi ; un
  // délégué reste limité aux départements de son périmètre à l'enregistrement).
  // Optimiste tant que les gestionnaires ne sont pas chargés.
  const currentUser = useUserStore(state => state.user);
  const { data: managers } = useClubManagers(clubId);
  const linkedManagers = managers?.filter(m => m.linked);
  const canChangeDept =
    isCreating ||
    !club ||
    !linkedManagers ||
    (currentUser?.roles.includes('ADMIN') ?? false) ||
    isClubInDelegations(club, currentUser?.delegations ?? []) ||
    (linkedManagers.length === 1 && linkedManagers[0].id === currentUser?.id);
  const isLinkedToHelloAsso = helloAssoStatus?.linked === true;
  const linkedSlug = helloAssoStatus?.linked ? helloAssoStatus.slug : undefined;
  const [isPending, setIsPending] = useState(false);
  // Lien vers les épreuves du club, uniquement s'il en organise : la page
  // compétitions filtre par nom de club (`club=` = ILIKE sur longName) et le
  // paramètre force le mode « Toutes » (voir CompetitionsPage).
  const competitionCount = references?.competitionCount ?? 0;
  const competitionsHref = club
    ? `/competitions?${new URLSearchParams({ club: club.longName }).toString()}`
    : undefined;
  // Même principe pour les licences : recherche partielle sur le nom du club.
  const licencesHref = club
    ? `/licences?${new URLSearchParams({ club: club.longName.trim() }).toString()}`
    : undefined;

  const handleSuccess = (created?: ClubType) => {
    if (isCreating && created) {
      navigate(`/club/${created.id}`, { replace: true });
    } else {
      navigate('/clubs');
    }
  };

  // Au retour de la mire, l'entrée précédente de l'historique est HelloAsso.
  const handleBack = () => {
    if (isHelloAssoLanding(location.state)) {
      navigate('/clubs', { replace: true });
    } else {
      navigate(-1);
    }
  };

  const breadcrumb = (
    <nav className="flex items-center gap-2 text-sm">
      <Link
        to="/clubs"
        className="text-muted-foreground hover:text-white dark:hover:text-foreground transition-colors"
      >
        Clubs
      </Link>
      <ChevronRight className="size-4 text-muted-foreground" />
      <span className="font-medium">
        {isCreating ? (
          'Nouveau club'
        ) : club ? (
          club.longName
        ) : (
          <Skeleton className="h-4 w-32 inline-block" />
        )}
      </span>
    </nav>
  );

  const toolbarLeft = (
    <div className="flex items-center gap-2">
      <Button variant="outline" onClick={handleBack}>
        <ArrowLeft className="h-4 w-4" /> Retour
      </Button>
    </div>
  );

  const toolbarRight = (
    <div className="flex items-center gap-2">
      {club && clubId !== undefined && !isOutOfScope ? (
        <HelloAssoConnectButton clubId={clubId} />
      ) : null}
      {isLinkedToHelloAsso && clubId !== undefined ? (
        <HelloAssoUnlinkButton clubId={clubId} slug={linkedSlug} />
      ) : null}
      {!isLinkedToHelloAsso && !isOutOfScope && (
        <Button type="submit" form="club-form" size="sm" disabled={isPending}>
          {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          {isPending ? 'Enregistrement...' : 'Enregistrer'}
        </Button>
      )}
    </div>
  );

  if (!isCreating && isLoading) {
    return (
      <Layout title={breadcrumb} toolbarLeft={toolbarLeft}>
        <div className="flex items-center justify-center h-64">
          <span className="text-muted-foreground">Chargement...</span>
        </div>
      </Layout>
    );
  }

  if (!isCreating && !club) {
    return (
      <Layout title={breadcrumb} toolbarLeft={toolbarLeft}>
        <div className="flex items-center justify-center h-64">
          <span className="text-muted-foreground">Club introuvable</span>
        </div>
      </Layout>
    );
  }

  return (
    <Layout title={breadcrumb} toolbarLeft={toolbarLeft} toolbar={toolbarRight}>
      {isOutOfScope && (
        <div className="mb-4 flex items-start gap-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
          <Lock className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <strong>Vous n&apos;êtes pas lié à ce club.</strong> Consultation en lecture seule —
            demandez à un administrateur de vous y rattacher pour pouvoir modifier ses informations.
          </div>
        </div>
      )}
      {clubId !== undefined && helloAssoStatus?.linked && (
        <ClubHelloAssoCard clubId={clubId} status={helloAssoStatus} />
      )}
      <ClubForm
        club={club}
        isCreating={isCreating}
        onSuccess={handleSuccess}
        formId="club-form"
        onPendingChange={setIsPending}
        readOnly={isLinkedToHelloAsso || isOutOfScope}
        deptLocked={!canChangeDept}
      />
      {clubId !== undefined && <ClubManagers clubId={clubId} />}
      {licencesHref && <ClubLinkCard to={licencesHref} icon={IdCard} title="Liste des licenciés" />}
      {competitionsHref && competitionCount > 0 && (
        <ClubLinkCard
          to={competitionsHref}
          icon={CalendarDays}
          title="Liste des compétitions organisées par ce club"
          count={competitionCount}
        />
      )}
      <LastModificationInfo author={club?.author} lastChanged={club?.lastChanged} className="mt-6" />
    </Layout>
  );
}
