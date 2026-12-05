/**
 * Configuration des fédérations et leurs catégories
 */

export const FedeEnum = {
  FSGT: 'FSGT',
  UFOLEP: 'UFOLEP',
  FFC: 'FFC',
  CYCLOS: 'CYCLOS',
  FFVELO: 'FFVELO',
  NL: 'NL',
  FFTRI: 'FFTRI',
} as const;

export type FedeEnum = (typeof FedeEnum)[keyof typeof FedeEnum];

export type CompetitionType = 'ROUTE' | 'VTT' | 'CX' | 'GRAVEL' | 'RANDO';

export interface CategoryValue {
  label: string;
  value: string;
  competitionTypes: CompetitionType[];
}

export interface CategoryAge {
  label: string;
  value: string;
  gender: 'H' | 'F';
}

export interface Federation {
  name: { label: string; value: string };
  catev: CategoryValue[];
  catea: CategoryAge[];
}

const ALL_COMPETITION_TYPES: CompetitionType[] = ['ROUTE', 'VTT', 'CX', 'GRAVEL', 'RANDO'];

// Catégories de valeur FSGT/FFC/FFTRI
const CATEV_BASE: CategoryValue[] = [
  { label: 'Catégorie 1', value: '1', competitionTypes: ALL_COMPETITION_TYPES },
  { label: 'Catégorie 2', value: '2', competitionTypes: ALL_COMPETITION_TYPES },
  { label: 'Catégorie 3', value: '3', competitionTypes: ALL_COMPETITION_TYPES },
  { label: 'Catégorie 4', value: '4', competitionTypes: ALL_COMPETITION_TYPES },
  { label: 'Catégorie 5', value: '5', competitionTypes: ALL_COMPETITION_TYPES },
  { label: 'Catégorie 6', value: '6', competitionTypes: ALL_COMPETITION_TYPES },
  { label: 'Dames', value: 'DAMES', competitionTypes: ['CX'] },
  { label: 'Junior', value: 'J', competitionTypes: ALL_COMPETITION_TYPES },
  { label: 'Cadet', value: 'C', competitionTypes: ALL_COMPETITION_TYPES },
  { label: 'Minime', value: 'M', competitionTypes: ALL_COMPETITION_TYPES },
  { label: 'Benjamin', value: 'B', competitionTypes: ALL_COMPETITION_TYPES },
  { label: 'Pupille', value: 'PU', competitionTypes: ALL_COMPETITION_TYPES },
  { label: 'Poussin', value: 'PO', competitionTypes: ALL_COMPETITION_TYPES },
  { label: 'Moustic', value: 'MO', competitionTypes: ALL_COMPETITION_TYPES },
];

// Catégories de valeur UFOLEP
const CATEV_UFOLEP: CategoryValue[] = [
  { label: 'Catégorie 1', value: '1', competitionTypes: ALL_COMPETITION_TYPES },
  { label: 'Catégorie 2', value: '2', competitionTypes: ALL_COMPETITION_TYPES },
  { label: 'Catégorie 3', value: '3', competitionTypes: ALL_COMPETITION_TYPES },
  { label: 'Catégorie 4A', value: '4A', competitionTypes: ALL_COMPETITION_TYPES },
  { label: 'Catégorie 4B', value: '4B', competitionTypes: ALL_COMPETITION_TYPES },
  { label: 'Féminines', value: 'FEM', competitionTypes: ALL_COMPETITION_TYPES },
  { label: 'Junior', value: 'J', competitionTypes: ALL_COMPETITION_TYPES },
  { label: 'Cadet', value: 'C', competitionTypes: ALL_COMPETITION_TYPES },
  { label: 'Minime', value: 'M', competitionTypes: ALL_COMPETITION_TYPES },
  { label: 'Benjamin', value: 'B', competitionTypes: ALL_COMPETITION_TYPES },
  { label: 'Pupille', value: 'PU', competitionTypes: ALL_COMPETITION_TYPES },
  { label: 'Poussin', value: 'PO', competitionTypes: ALL_COMPETITION_TYPES },
  { label: 'Moustic', value: 'MO', competitionTypes: ALL_COMPETITION_TYPES },
];

// Catégories d'âge FSGT (Hommes et Femmes)
const CATEA_FSGT: CategoryAge[] = [
  // Hommes
  { label: 'Super Ancien', value: 'SA', gender: 'H' },
  { label: 'Ancien', value: 'A', gender: 'H' },
  { label: 'Super Vétéran', value: 'SV', gender: 'H' },
  { label: 'Vétéran', value: 'V', gender: 'H' },
  { label: 'Sénior', value: 'S', gender: 'H' },
  { label: 'Espoir', value: 'E', gender: 'H' },
  { label: 'Junior', value: 'J', gender: 'H' },
  { label: 'Cadet', value: 'C', gender: 'H' },
  { label: 'Minime', value: 'M', gender: 'H' },
  { label: 'Benjamin', value: 'B', gender: 'H' },
  { label: 'Pupille', value: 'PU', gender: 'H' },
  { label: 'Poussin', value: 'PO', gender: 'H' },
  { label: 'Moustic', value: 'MO', gender: 'H' },
  { label: 'Puceron', value: 'PUC', gender: 'H' },
  { label: 'NC', value: 'NC', gender: 'H' },
  // Femmes
  { label: 'Féminine super ancien', value: 'FSA', gender: 'F' },
  { label: 'Féminine ancien', value: 'FA', gender: 'F' },
  { label: 'Féminine super vétéran', value: 'FSV', gender: 'F' },
  { label: 'Féminine vétéran', value: 'FV', gender: 'F' },
  { label: 'Féminine sénior', value: 'FS', gender: 'F' },
  { label: 'Féminine espoir', value: 'FE', gender: 'F' },
  { label: 'Féminine junior', value: 'FJ', gender: 'F' },
  { label: 'Féminine cadet', value: 'FC', gender: 'F' },
  { label: 'Féminine minime', value: 'FM', gender: 'F' },
  { label: 'Féminine benjamin', value: 'FB', gender: 'F' },
  { label: 'Féminine pupille', value: 'FPU', gender: 'F' },
  { label: 'Féminine poussin', value: 'FPO', gender: 'F' },
  { label: 'Féminine moustic', value: 'FMO', gender: 'F' },
  { label: 'Féminine puceron', value: 'FPUC', gender: 'F' },
  { label: 'NC', value: 'NC', gender: 'F' },
];

// Catégories d'âge UFOLEP : tranches et libellés de l'e-licence UFOLEP. Les
// tranches jeunes (JMF) sont mixtes : le genre est porté par la licence, d'où
// les mêmes valeurs déclarées pour H et F.
const CATEA_UFOLEP_JEUNES: Omit<CategoryAge, 'gender'>[] = [
  { label: 'Jeunes M/F 15/16 ans', value: 'JMF 15/16' },
  { label: 'Jeunes M/F 13/14 ans', value: 'JMF 13/14' },
  { label: 'Jeunes M/F 11/12 ans', value: 'JMF 11/12' },
  { label: 'Jeunes M/F 9/10 ans', value: 'JMF 9/10' },
  { label: 'Jeunes M/F 7/8 ans', value: 'JMF 7/8' },
  { label: 'Jeunes M/F 5/6 ans', value: 'JMF 5/6' },
  { label: 'NC', value: 'NC' },
];

const CATEA_UFOLEP: CategoryAge[] = [
  // Femmes
  { label: 'Adulte féminine 65+', value: 'AF 65+', gender: 'F' },
  { label: 'Adulte féminine 50/64', value: 'AF 50/64', gender: 'F' },
  { label: 'Adulte féminine 40/49', value: 'AF 40/49', gender: 'F' },
  { label: 'Adulte féminine 30/39', value: 'AF 30/39', gender: 'F' },
  { label: 'Adulte féminine 20/29', value: 'AF 20/29', gender: 'F' },
  { label: 'Adulte féminine 17/19', value: 'AF 17/19', gender: 'F' },
  ...CATEA_UFOLEP_JEUNES.map(cat => ({ ...cat, gender: 'F' as const })),
  // Hommes
  { label: 'Adulte masculin 65+', value: 'AM 65+', gender: 'H' },
  { label: 'Adulte masculin 60/64', value: 'AM 60/64', gender: 'H' },
  { label: 'Adulte masculin 50/59', value: 'AM 50/59', gender: 'H' },
  { label: 'Adulte masculin 40/49', value: 'AM 40/49', gender: 'H' },
  { label: 'Adulte masculin 30/39', value: 'AM 30/39', gender: 'H' },
  { label: 'Adulte masculin 20/29', value: 'AM 20/29', gender: 'H' },
  { label: 'Adulte masculin 17/19', value: 'AM 17/19', gender: 'H' },
  ...CATEA_UFOLEP_JEUNES.map(cat => ({ ...cat, gender: 'H' as const })),
];

// Catégories d'âge FFC : nomenclature U7…U23 / Senior / Master. Codes neutres
// (sans préfixe F) : le genre est porté par la licence, d'où les mêmes valeurs
// déclarées pour H et F.
const CATEA_FFC_VALUES: Omit<CategoryAge, 'gender'>[] = [
  { label: 'Master', value: 'Master' },
  { label: 'Senior', value: 'Senior' },
  { label: 'Espoir', value: 'U23' },
  { label: 'Junior', value: 'U19' },
  { label: 'Cadet', value: 'U17' },
  { label: 'Minime', value: 'U15' },
  { label: 'Benjamin', value: 'U13' },
  { label: 'Pupille', value: 'U11' },
  { label: 'Poussin', value: 'U9' },
  { label: 'Pré-licencié', value: 'U7' },
  { label: 'NC', value: 'NC' },
];

const CATEA_FFC: CategoryAge[] = (['H', 'F'] as const).flatMap(gender =>
  CATEA_FFC_VALUES.map(cat => ({ ...cat, gender })),
);

export const FEDERATIONS: Record<FedeEnum, Federation> = {
  [FedeEnum.FSGT]: {
    name: { label: 'FSGT', value: FedeEnum.FSGT },
    // Puceron (3-4 ans) : catégorie FSGT uniquement, d'où l'ajout ici et non
    // dans CATEV_BASE (partagé avec FFTRI et FFVELO).
    catev: [
      ...CATEV_BASE,
      { label: 'Puceron', value: 'PUC', competitionTypes: ALL_COMPETITION_TYPES },
    ],
    catea: CATEA_FSGT,
  },
  [FedeEnum.UFOLEP]: {
    name: { label: 'UFOLEP', value: FedeEnum.UFOLEP },
    catev: [...CATEV_UFOLEP],
    catea: CATEA_UFOLEP,
  },
  [FedeEnum.FFC]: {
    name: { label: 'FFC', value: FedeEnum.FFC },
    catev: [
      { label: 'Elite', value: 'ELITE', competitionTypes: ALL_COMPETITION_TYPES },
      { label: 'Open 1', value: 'OPEN1', competitionTypes: ALL_COMPETITION_TYPES },
      { label: 'Open 1 (VTT/CX)', value: 'OPEN1VTT', competitionTypes: ALL_COMPETITION_TYPES },
      { label: 'Open 2', value: 'OPEN2', competitionTypes: ALL_COMPETITION_TYPES },
      { label: 'Open 3', value: 'OPEN3', competitionTypes: ALL_COMPETITION_TYPES },
      { label: 'Junior (U19)', value: 'U19', competitionTypes: ALL_COMPETITION_TYPES },
      { label: 'Cadet (U17)', value: 'U17', competitionTypes: ALL_COMPETITION_TYPES },
      { label: 'Minimes (U15)', value: 'U15', competitionTypes: ALL_COMPETITION_TYPES },
      { label: 'Benjamin (U13)', value: 'U13', competitionTypes: ALL_COMPETITION_TYPES },
      { label: 'Pupille (U11)', value: 'U11', competitionTypes: ALL_COMPETITION_TYPES },
      { label: 'Poussin (U9)', value: 'U9', competitionTypes: ALL_COMPETITION_TYPES },
      { label: 'Pré-licencié (U7)', value: 'U7', competitionTypes: ALL_COMPETITION_TYPES },
      { label: 'Access 1', value: 'ACCESS1', competitionTypes: ALL_COMPETITION_TYPES },
      { label: 'Access 2', value: 'ACCESS2', competitionTypes: ALL_COMPETITION_TYPES },
      { label: 'Access 3', value: 'ACCESS3', competitionTypes: ALL_COMPETITION_TYPES },
      { label: 'Access 4', value: 'ACCESS4', competitionTypes: ALL_COMPETITION_TYPES },
      { label: 'Epreuve de masse', value: 'MASSE', competitionTypes: ALL_COMPETITION_TYPES },
    ],
    catea: CATEA_FFC,
  },
  [FedeEnum.FFTRI]: {
    name: { label: 'Fédération Triathlon', value: FedeEnum.FFTRI },
    catev: [...CATEV_BASE],
    catea: CATEA_FSGT,
  },
  [FedeEnum.FFVELO]: {
    name: { label: 'FF Vélo', value: FedeEnum.FFVELO },
    catev: [...CATEV_BASE],
    catea: CATEA_FSGT,
  },
  [FedeEnum.CYCLOS]: {
    name: { label: 'Cyclos', value: FedeEnum.CYCLOS },
    catev: [...CATEV_BASE],
    catea: CATEA_FSGT,
  },
  // Pas de catégorie de valeur pour un non licencié (réglementée par une fédé) ;
  // la catégorie d'âge reste calculée sur le barème FSGT.
  [FedeEnum.NL]: {
    name: { label: 'Non Licencié', value: FedeEnum.NL },
    catev: [],
    catea: CATEA_FSGT,
  },
};

export const FEDERATION_OPTIONS = Object.values(FedeEnum).map(fede => ({
  value: FEDERATIONS[fede].name.value,
  label: FEDERATIONS[fede].name.label,
}));

/**
 * Récupère les catégories de valeur pour une fédération
 * filtrées par type de compétition (ROUTE/VTT par défaut)
 */
export const getCatevOptions = (fede: string, competitionType: CompetitionType = 'ROUTE') => {
  const federation = FEDERATIONS[fede as FedeEnum];
  if (!federation) {
    return [];
  }

  return federation.catev
    .filter(cat => cat.competitionTypes.includes(competitionType))
    .map(cat => ({ value: cat.value, label: cat.label }));
};

/**
 * Récupère les catégories de valeur CX pour une fédération
 */
export const getCatevCXOptions = (fede: string) => {
  const federation = FEDERATIONS[fede as FedeEnum];
  if (!federation) {
    return [];
  }

  return federation.catev
    .filter(cat => cat.competitionTypes.includes('CX'))
    .map(cat => ({ value: cat.value, label: cat.label }));
};

/**
 * Récupère les catégories d'âge pour une fédération filtrées par genre
 */
export const getCateaOptions = (fede: string, gender: string) => {
  const federation = FEDERATIONS[fede as FedeEnum];
  if (!federation) {
    return [];
  }

  return federation.catea
    .filter(cat => cat.gender === gender)
    .map(cat => ({
      value: cat.value,
      label: cat.label === cat.value ? cat.label : `${cat.label} (${cat.value})`,
    }));
};

/**
 * Libellés dynamiques pour info1/info2 selon la fédération (et le type
 * d'épreuve : en cyclo-cross, la 2e info est une distance ou une durée).
 */
export const getCompetitionInfoLabels = (
  fede: string,
  competitionType?: string,
): {
  info1Label: string;
  info1Placeholder: string;
  info2Label: string;
  info2Placeholder: string;
} => {
  // Un cyclo-cross se court en tours, sur une distance ou une durée, quelle
  // que soit la fédération.
  if (competitionType === 'CX') {
    return {
      info1Label: 'Tours',
      info1Placeholder: 'ex: 6',
      info2Label: 'Distance/Temps',
      info2Placeholder: 'ex: 40 min',
    };
  }
  switch (fede) {
    case FedeEnum.FSGT:
    case FedeEnum.UFOLEP:
      return {
        info1Label: 'Tours',
        info1Placeholder: 'ex: 10',
        info2Label: 'Distance',
        info2Placeholder: 'ex: 58kms',
      };
    case FedeEnum.FFC:
    case FedeEnum.FFVELO:
    case FedeEnum.CYCLOS:
      return {
        info1Label: 'Distance',
        info1Placeholder: 'ex: 150 Kms',
        info2Label: 'Dénivelé',
        info2Placeholder: 'ex: 1500m de D+',
      };
    default:
      return {
        info1Label: 'Info 1',
        info1Placeholder: '',
        info2Label: 'Info 2',
        info2Placeholder: '',
      };
  }
};

/**
 * Helper texts pour les champs du formulaire
 */
export const FIELD_HELPER_TEXTS = {
  name: 'En majuscule, ne pas utiliser de caractères accentués. Pour les noms composés, mettre un tiret sans espace.',
  firstName: {
    FSGT: 'Première lettre en majuscule, puis le reste en minuscule (Ex: Jean-Paul)',
    default: 'Tout en majuscule, ne pas utiliser les caractères accentués (Ex: JEAN-PAUL)',
  },
  club: {
    UFOLEP: 'En majuscule, ne pas utiliser de caractères accentués',
    FFC: 'En majuscule, ne pas utiliser de caractères accentués',
    default: 'Première lettre en majuscule, puis le reste en minuscule',
  },
  birthYear: `Année entre ${new Date().getFullYear() - 130} et ${new Date().getFullYear() - 3}`,
  dept: '',
  saison: 'Année de la saison sportive (ex: 2025)',
  catea: "Sélectionnez d'abord un genre et une année de naissance",
};

/**
 * Vérifie si une fédération est "Non Licencié"
 */
export const isNonLicencie = (fede: string | undefined) => fede === FedeEnum.NL;

/**
 * Options multi-select pour le filtre par département (tous les départements français)
 */
export const DEPT_FILTER_OPTIONS: { value: string; label: string }[] = [
  ...Array.from({ length: 19 }, (_, i) => {
    const code = String(i + 1).padStart(2, '0');
    return { value: code, label: code };
  }),
  { value: '2A', label: '2A' },
  { value: '2B', label: '2B' },
  ...Array.from({ length: 75 }, (_, i) => {
    const code = String(i + 21).padStart(2, '0');
    return { value: code, label: code };
  }),
  ...['971', '972', '973', '974', '976'].map(c => ({ value: c, label: c })),
];

/**
 * Options multi-select pour le filtre par fédération
 */
export const FEDE_FILTER_OPTIONS: { value: string; label: string }[] = Object.values(FedeEnum).map(
  f => ({
    value: f,
    label: f,
  }),
);
