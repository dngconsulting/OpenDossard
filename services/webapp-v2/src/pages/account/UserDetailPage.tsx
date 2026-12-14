import { ArrowLeft, ChevronRight, Loader2, Save } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';

import { LinkExistingAccount } from '@/components/forms/new-account/LinkExistingAccount';
import { NewAccountEmailStep } from '@/components/forms/new-account/NewAccountEmailStep';
import { UserForm } from '@/components/forms/UserForm';
import Layout from '@/components/layout/Layout';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useUser } from '@/hooks/useUsers';
import { useUserManagement } from '@/utils/user-management';

export default function UserDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const isCreating = !id;
  const userId = id ? parseInt(id, 10) : undefined;

  const { data: user, isLoading } = useUser(userId);
  const [isPending, setIsPending] = useState(false);
  const { scope } = useUserManagement();
  // Ajout par un délégué : l'adresse d'abord, puis création ou rattachement
  // selon ce que l'API en dit. `email` est conservé pour revenir la corriger.
  const [newAccount, setNewAccount] = useState<{
    email: string;
    status: 'new' | 'linkable' | null;
  }>({ email: '', status: null });
  const delegateCreating = isCreating && !!scope;
  const goBackToList = () => navigate('/users?tab=opendossard');
  const changeEmail = () => setNewAccount(current => ({ ...current, status: null }));

  // Compte mixte vu par un délégué : profil en lecture seule, rien à enregistrer.
  const hideSave =
    user?.management === 'clubs' || (delegateCreating && newAccount.status !== 'new');
  const toolbarRight = hideSave ? undefined : (
    <Button type="submit" form="user-form" size="sm" disabled={isPending}>
      {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
      {isPending ? 'Enregistrement...' : 'Enregistrer'}
    </Button>
  );

  const breadcrumb = (
    <nav className="flex items-center gap-2 text-sm">
      <Link
        to="/users?tab=opendossard"
        className="text-muted-foreground hover:text-white dark:hover:text-foreground transition-colors"
      >
        Utilisateurs
      </Link>
      <ChevronRight className="size-4 text-muted-foreground" />
      <span className="font-medium">
        {isCreating
          ? 'Nouvel utilisateur'
          : user
            ? `${user.firstName} ${user.lastName}`
            : <Skeleton className="h-4 w-32 inline-block" />}
      </span>
    </nav>
  );

  const toolbarLeft = (
    <div className="flex items-center gap-2">
      <Button variant="outline" onClick={() => navigate(-1)}>
        <ArrowLeft className="h-4 w-4" /> Retour
      </Button>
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

  return (
    <Layout title={breadcrumb} toolbarLeft={toolbarLeft} toolbar={toolbarRight}>
      {delegateCreating && newAccount.status === null ? (
        <NewAccountEmailStep
          initialEmail={newAccount.email}
          onResolved={(email, status) => setNewAccount({ email, status })}
        />
      ) : delegateCreating && newAccount.status === 'linkable' ? (
        <LinkExistingAccount
          email={newAccount.email}
          scope={scope}
          onChangeEmail={changeEmail}
          onSuccess={goBackToList}
        />
      ) : (
        <UserForm
          // Création puis fiche du compte créé : même composant, le formulaire repart du compte chargé.
          key={user?.id ?? 'new'}
          user={user}
          isCreating={isCreating}
          onCreated={created => navigate(`/user/${created.id}`, { replace: true })}
          formId="user-form"
          onPendingChange={setIsPending}
          lockedEmail={delegateCreating ? newAccount.email : undefined}
          onChangeEmail={changeEmail}
        />
      )}
    </Layout>
  );
}
