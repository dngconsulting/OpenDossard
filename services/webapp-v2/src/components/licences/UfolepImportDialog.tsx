import { FileUp, Loader2 } from 'lucide-react';
import { useRef, useState } from 'react';

import type { ImportResult } from '@/api/licences.api';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useImportUfolep } from '@/hooks/useLicences';

type Props = {
  open: boolean;
  onClose: () => void;
  onResult: (result: ImportResult) => void;
};

export function UfolepImportDialog({ open, onClose, onResult }: Props) {
  const importMutation = useImportUfolep();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);

  const canSubmit = !!file && !importMutation.isPending;

  const close = () => {
    setFile(null);
    onClose();
  };

  const submit = async () => {
    if (!file) {
      return;
    }
    try {
      const result = await importMutation.mutateAsync(file);
      setFile(null);
      onResult(result);
    } catch {
      // erreur gérée par le MutationCache global
    }
  };

  return (
    <Dialog open={open} onOpenChange={next => !next && !importMutation.isPending && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Import UFOLEP</DialogTitle>
          <DialogDescription>Format attendu pour l&apos;import des licences UFOLEP.</DialogDescription>
        </DialogHeader>

        <div className="space-y-2 text-sm text-muted-foreground break-words">
          <p>
            <strong className="text-foreground">Colonnes attendues</strong> (fichier Excel{' '}
            <code>.xlsx</code> ou CSV, en-tête sur la 1<sup>re</sup> ligne) :
          </p>
          <p className="font-mono text-xs break-all rounded bg-muted px-2 py-1 text-foreground">
            date_creation;code_adherent;Nom prenom;sexe;club;departement;date_naissance;type_carte;etat;categorie_valeur;categorie_age
          </p>
          <p>
            C&apos;est le format de l&apos;extraction fournie par l&apos;UFOLEP. Un fichier qui ne
            le respecte pas exactement est refusé, avec la raison du refus.
          </p>
          <p>
            La saison est déduite du fichier&nbsp;: une licence <em>Active</em> est rattachée à la
            saison en cours, une licence <em>Expirée</em> à la saison précédente. Les autres statuts
            sont ignorés.
          </p>
          <p>
            Les clubs absents sont créés, les licences existantes sont mises à jour.
          </p>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".xlsx,.csv"
          onChange={e => setFile(e.target.files?.[0] ?? null)}
          className="hidden"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={importMutation.isPending}
          className="flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-muted-foreground/30 p-8 text-muted-foreground transition-colors hover:border-primary/50 hover:bg-muted/50 hover:text-foreground cursor-pointer"
        >
          <FileUp className="h-8 w-8" />
          {file ? (
            <span className="text-sm font-medium text-foreground">{file.name}</span>
          ) : (
            <span className="text-sm">Cliquez pour sélectionner un fichier Excel ou CSV</span>
          )}
        </button>

        <DialogFooter>
          <Button variant="outline" onClick={close} disabled={importMutation.isPending}>
            Annuler
          </Button>
          <Button onClick={submit} disabled={!canSubmit}>
            {importMutation.isPending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
                Import en cours...
              </>
            ) : (
              'Importer'
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
