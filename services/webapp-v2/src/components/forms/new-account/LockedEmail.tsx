import { Button } from '@/components/ui/button';

type LockedEmailProps = {
  email: string;
  /** Retour à la saisie de l'adresse. */
  onChange?: () => void;
};

/** Adresse vérifiée à l'étape précédente : affichée, pas modifiable dans le formulaire. */
export function LockedEmail({ email, onChange }: LockedEmailProps) {
  return (
    <div className="space-y-1">
      <p className="text-sm font-medium">Email</p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-sm font-medium break-all">{email}</span>
        {onChange && (
          <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={onChange}>
            Utiliser une autre adresse
          </Button>
        )}
      </div>
    </div>
  );
}
