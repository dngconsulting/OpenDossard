export class ImportSummaryDto {
  /** Nombre de lignes du fichier importé. */
  total: number;
  created: number;
  updated: number;
  unchanged: number;
  skipped: number;
  clubsLinked: number;
  clubsCreated: number;
}

/**
 * Résultat d'un import de licences (FSGT ou UFOLEP) : les compteurs, et le
 * détail ligne par ligne sous forme de CSV à télécharger.
 */
export class ImportResultDto {
  /** Import UFOLEP : saison en cours à la date du fichier (licences « Active »). */
  saison?: string;
  summary: ImportSummaryDto;
  /**
   * Rapport CSV (séparateur `;`) : resultat, club, departement_club, nom,
   * prenom, numero_licence, detail, avertissements, ligne. Trié par club,
   * résultat, nom puis prénom.
   */
  report: string;
}
