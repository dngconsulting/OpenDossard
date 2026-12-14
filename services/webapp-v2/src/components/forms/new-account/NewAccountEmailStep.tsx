import { ArrowRight, Loader2, Mail } from 'lucide-react';
import { useState, type FormEvent } from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useEmailStatus } from '@/hooks/useUsers';

type NewAccountEmailStepProps = {
  /** Adresse déjà saisie, quand on revient à cette étape pour la corriger. */
  initialEmail?: string;
  /** L'adresse est libre (`new`) ou porte un compte rattachable (`linkable`). */
  onResolved: (email: string, status: 'new' | 'linkable') => void;
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Première étape de l'ajout d'un compte par un délégué : l'adresse e-mail
 * seule. La suite dépend de ce que l'API en dit : formulaire de création,
 * rattachement d'un compte existant, ou adresse indisponible (message ici).
 */
export function NewAccountEmailStep({ initialEmail = '', onResolved }: NewAccountEmailStepProps) {
  const [email, setEmail] = useState(initialEmail);
  // Adresse refusée au dernier envoi ; le message disparaît dès qu'on la modifie.
  const [unavailableEmail, setUnavailableEmail] = useState<string | null>(null);
  const [checkFailed, setCheckFailed] = useState(false);
  const emailStatus = useEmailStatus();

  const trimmed = email.trim();
  const isValid = EMAIL_PATTERN.test(trimmed);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!isValid) {
      return;
    }
    setCheckFailed(false);
    try {
      const { status } = await emailStatus.mutateAsync(trimmed);
      if (status === 'unavailable') {
        setUnavailableEmail(trimmed);
        return;
      }
      onResolved(trimmed, status);
    } catch {
      setCheckFailed(true);
    }
  };

  return (
    <Card className="bg-slate-100 dark:bg-muted/50 border-slate-200 dark:border-muted">
      <CardHeader className="pb-0">
        <CardTitle className="flex items-center gap-2 text-base">
          <Mail className="h-4 w-4 text-primary" />
          Adresse e-mail du compte à ajouter
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={e => void handleSubmit(e)} className="space-y-3 max-w-xl">
          <p className="text-sm text-muted-foreground">
            Si un compte existe déjà pour cette adresse, vous pourrez lui ajouter des clubs ;
            sinon, vous créerez un nouveau compte.
          </p>
          <div className="flex flex-col sm:flex-row gap-2">
            <Input
              type="email"
              autoComplete="off"
              autoFocus
              aria-label="Adresse e-mail"
              placeholder="prenom.nom@exemple.fr"
              value={email}
              onChange={e => setEmail(e.target.value)}
              className="h-9 flex-1 bg-background"
            />
            <Button type="submit" size="sm" className="h-9" disabled={!isValid || emailStatus.isPending}>
              {emailStatus.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ArrowRight className="h-4 w-4" />
              )}
              Continuer
            </Button>
          </div>
          {unavailableEmail === trimmed && (
            <p className="text-sm text-destructive">
              Cette adresse est déjà utilisée par un compte que vous ne pouvez pas gérer. Contactez
              un administrateur.
            </p>
          )}
          {checkFailed && (
            <p className="text-sm text-destructive">
              Impossible de vérifier cette adresse pour le moment. Réessayez.
            </p>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
