import { Download } from 'lucide-react';

import type { ImportResult } from '@/api/licences.api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

type Props = {
  /** Nom de l'import affiché en titre : « Import FSGT », « Import UFOLEP ». */
  label: string;
  result: ImportResult | null;
  /** Relance le téléchargement du rapport CSV (déjà téléchargé une fois à la fin de l'import). */
  onDownload: () => void;
  onClose: () => void;
};

const plural = (count: number) => (count > 1 ? 's' : '');

/**
 * Résultat d'un import de licences : uniquement les compteurs. Le détail ligne
 * par ligne est dans le rapport CSV, pour ne pas afficher des milliers de
 * lignes dans la page.
 */
export function ImportResultDialog({ label, result, onDownload, onClose }: Props) {
  if (!result) {
    return null;
  }

  const { summary } = result;

  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{label} : résultat</DialogTitle>
          <DialogDescription>
            {summary.total} ligne{plural(summary.total)} lue{plural(summary.total)} dans le
            fichier.
            {result.saison &&
              ` Saison ${result.saison} pour les licences « Active », ${Number(result.saison) - 1} pour les « Expirée ».`}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap gap-2">
          <Badge className="bg-emerald-600 text-white hover:bg-emerald-600">
            {summary.created} créée{plural(summary.created)}
          </Badge>
          <Badge className="bg-blue-600 text-white hover:bg-blue-600">
            {summary.updated} mise{plural(summary.updated)} à jour
          </Badge>
          <Badge variant="secondary">
            {summary.unchanged} inchangée{plural(summary.unchanged)}
          </Badge>
          <Badge variant="destructive">
            {summary.skipped} ignorée{plural(summary.skipped)}
          </Badge>
          {summary.clubsCreated > 0 && (
            <Badge variant="outline">
              {summary.clubsCreated} club{plural(summary.clubsCreated)} créé
              {plural(summary.clubsCreated)}
            </Badge>
          )}
          {summary.clubsLinked > 0 && (
            <Badge variant="outline">
              {summary.clubsLinked} club{plural(summary.clubsLinked)} lié
              {plural(summary.clubsLinked)}
            </Badge>
          )}
        </div>

        <p className="text-sm text-muted-foreground">
          Le détail de chaque ligne (numéro de licence, nom, prénom, club et son département,
          changements et avertissements) est dans le rapport CSV, trié par club puis par résultat,
          qui vient d&apos;être téléchargé.
        </p>

        <DialogFooter>
          <Button variant="outline" onClick={onDownload}>
            <Download />
            Télécharger le rapport
          </Button>
          <Button onClick={onClose}>Fermer</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
