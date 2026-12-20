import * as clusterModule from 'node:cluster';
import type { Cluster } from 'node:cluster';

/**
 * Le projet compile en CommonJS sans `esModuleInterop` : l'import par défaut
 * de `node:cluster` vaudrait `undefined` à l'exécution. L'import en espace de
 * noms donne bien l'objet cluster, que ses types décrivent comme `Cluster`.
 */
export const nodeCluster = clusterModule as unknown as Cluster;

/**
 * Variable posée par le processus principal sur UNE seule copie : celle qui
 * applique les migrations au démarrage et exécute les tâches planifiées.
 */
export const LEADER_ENV = 'OD_CLUSTER_LEADER';

/**
 * Nombre de copies de l'API demandé par `API_WORKERS`.
 * Absent ou vide → 1 (processus unique, comportement historique).
 * Plafonné au nombre de cœurs disponibles ; toute autre valeur fait échouer
 * le démarrage plutôt que de tourner en silence avec un réglage inattendu.
 */
export function parseWorkerCount(raw: string | undefined, availableCores: number): number {
  const value = raw?.trim();
  if (!value) return 1;
  if (!/^[1-9]\d*$/.test(value)) {
    throw new Error(`API_WORKERS doit être un entier positif (reçu : « ${value} »).`);
  }
  return Math.min(Number(value), Math.max(1, availableCores));
}

/**
 * Vrai pour le processus qui porte les traitements à n'exécuter qu'une fois :
 * migrations au démarrage et tâches `@Cron`. Hors cluster, c'est le seul
 * processus ; en cluster, c'est la copie désignée par `LEADER_ENV`.
 */
export function isLeaderWorker(
  isWorker: boolean = nodeCluster.isWorker,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return !isWorker || env[LEADER_ENV] === '1';
}
