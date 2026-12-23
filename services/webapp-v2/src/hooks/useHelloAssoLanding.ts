import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import type { HelloAssoSlugConfirmation } from '@/components/HelloAssoSlugConfirmDialog';
import { showErrorToast, showSuccessToast } from '@/utils/error-handler/error-handler';

const REASON_LABEL: Record<string, string> = {
  no_matching_club: "Aucun club ne correspond à l'association HelloAsso",
  access_denied: 'Autorisation refusée côté HelloAsso',
  exchange_failed: 'Échange du code OAuth échoué',
  link_failed: 'Enregistrement de la liaison HelloAsso échoué',
  linked_to_other_org:
    'Ce club est déjà lié à une autre association HelloAsso — déliez-le avant de le relier',
  missing_params: 'Paramètres OAuth manquants',
  missing_origin_club:
    "Aucun club d'origine n'est associé à cette autorisation — relancez la liaison depuis la fiche du club concerné",
  origin_club_not_found: "Le club d'origine n'existe plus en base",
  invalid_request:
    'Requête invalide — configuration HelloAsso à vérifier (contacter un administrateur)',
};

const HELLOASSO_QUERY_KEYS = [
  'status',
  'reason',
  'clubId',
  'slug',
  'originClubHasSlug',
  'clubSlug',
  'clubLinked',
  'error_description',
  'error_uri',
];

/**
 * État posé sur l'entrée d'historique d'un atterrissage HelloAsso : l'entrée
 * précédente est la mire, un `navigate(-1)` y renverrait l'utilisateur. Porté
 * par l'historique du navigateur, il survit à un rechargement de la page.
 */
const HELLOASSO_LANDING_STATE = { fromHelloAsso: true };

export function isHelloAssoLanding(state: unknown): boolean {
  return (state as Partial<typeof HELLOASSO_LANDING_STATE> | null)?.fromHelloAsso === true;
}

/**
 * Détecte un atterrissage post-callback HelloAsso (?status=success|error&...),
 * affiche le toast correspondant puis nettoie les query params de l'URL.
 *
 * Cas particulier `no_matching_club` (mire aboutie sur une association qui
 * n'est pas celle du club) : pas d'erreur, mais une confirmation à présenter —
 * renvoyée dans `slugConfirmation` (cf. `HelloAssoSlugConfirmDialog`).
 *
 * Le backend redirige vers `/club/{clubId}?status=success` en succès et vers
 * `/clubs?status=error&reason=...` en erreur — ce hook fonctionne sur les deux
 * routes (et n'importe quelle autre route où l'URL aurait ces params).
 *
 * À monter UNE SEULE FOIS dans l'arbre (ex: <HelloAssoLandingHandler /> dans App).
 */
export function useHelloAssoLanding(): {
  slugConfirmation: HelloAssoSlugConfirmation | null;
  closeSlugConfirmation: () => void;
} {
  const [searchParams, setSearchParams] = useSearchParams();
  const [slugConfirmation, setSlugConfirmation] = useState<HelloAssoSlugConfirmation | null>(
    null,
  );
  const closeSlugConfirmation = useCallback(() => setSlugConfirmation(null), []);

  useEffect(() => {
    const status = searchParams.get('status');
    // Ne réagir QU'aux atterrissages de callback HelloAsso, dont le `status`
    // vaut exactement `success` ou `error` (le backend redirige vers
    // `?status=success` / `?status=error&reason=...`).
    //
    // ⚠️ Garde volontairement strict : ce handler est GLOBAL et stripe les
    // `HELLOASSO_QUERY_KEYS` (dont `status`). D'autres écrans utilisent `?status=`
    // comme filtre de colonne — ex. la grille Paiements (`?status=paid`). Avec un
    // simple `if (!status)`, ce handler hijackait leur param et le supprimait de
    // l'URL (filtre réinitialisé, double requête non filtrée). On ne traite donc
    // que les deux valeurs du protocole HelloAsso.
    if (status !== 'success' && status !== 'error') {
      return;
    }

    // Snapshot des params AVANT le defer (searchParams sera nettoyé juste
    // après par setSearchParams ci-dessous, le setTimeout les lirait à null).
    const reason = searchParams.get('reason') ?? 'inconnue';
    const slug = searchParams.get('slug') ?? '';
    const originClubHasSlug = searchParams.get('originClubHasSlug');
    const clubSlug = searchParams.get('clubSlug');
    const clubLinked = searchParams.get('clubLinked') === 'true';
    const clubId = Number(searchParams.get('clubId'));
    const errorDescription = searchParams.get('error_description') ?? undefined;
    const errorUri = searchParams.get('error_uri') ?? undefined;

    if (status === 'error') {
      // Dump le détail OAuth2 brut en console pour diagnostic (`error_description`
      // /`error_uri` viennent directement d'HelloAsso, propagés par le backend).
      console.error('[HelloAsso callback] error details', {
        reason,
        slug,
        originClubHasSlug,
        error_description: errorDescription,
        error_uri: errorUri,
      });
    }

    // Defer du `showXxxToast` au tick suivant : ce hook est monté sous
    // `<BrowserRouter>` (dans <HelloAssoLandingHandler />), alors que le
    // `<Toaster>` Sonner est sibling de `<BrowserRouter>` plus haut dans
    // l'arbre. Les `useEffect` tournent enfant-first, donc le nôtre tire
    // AVANT que le Toaster se soit abonné à son store interne. Un appel
    // `toast.custom(...)` synchrone est alors perdu (aucun listener).
    // Avec `setTimeout(0)`, l'appel est repoussé après tous les effects du
    // commit initial, donc le Toaster est prêt à recevoir.
    // `id` stable : Sonner dédup → en StrictMode dev l'effet joue deux fois,
    // sans id on aurait deux toasts empilés. Avec id, le second appel met
    // simplement à jour l'existant (même contenu → invisible pour l'user).
    const toastId = 'helloasso-landing';
    const timer = setTimeout(() => {
      if (status === 'success') {
        showSuccessToast('Compte HelloAsso lié', slug ? `Association : ${slug}` : undefined, {
          id: toastId,
        });
      } else if (status === 'error') {
        if (reason === 'no_matching_club' && slug && Number.isInteger(clubId) && clubId > 0) {
          // Mire aboutie, mais sur une association différente de celle du club
          // (ou club sans association) : confirmation, pas erreur.
          setSlugConfirmation({ clubId, slug, clubSlug: clubSlug || null, clubLinked });
        } else {
          const label = REASON_LABEL[reason] ?? reason;
          const detail = errorDescription ? `${label} — ${errorDescription}` : label;
          showErrorToast('Liaison HelloAsso échouée', detail, { id: toastId });
        }
      }
    }, 0);

    const next = new URLSearchParams(searchParams);
    HELLOASSO_QUERY_KEYS.forEach(k => next.delete(k));
    setSearchParams(next, { replace: true, state: HELLOASSO_LANDING_STATE });
    // Pas de boucle infinie : on supprime `status` (la clé déclenchante) avant
    // setSearchParams → au re-run, l'early-return en haut quitte tout de suite.
    //
    // Pas de cleanup du timer : si le composant est démonté entre le schedule
    // et le tick (cas rare ; ce composant reste monté toute la durée de
    // l'app), `toast.custom` peut être appelé même sans React monté — Sonner
    // est un singleton global. Cleanup ici annulerait au contraire le toast
    // en StrictMode (le 1er cleanup tuerait le timer scheduled par le 2e run).
    void timer;
  }, [searchParams, setSearchParams]);

  return { slugConfirmation, closeSlugConfirmation };
}
