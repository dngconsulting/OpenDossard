import type { Worker } from 'node:cluster';

import { LEADER_ENV, nodeCluster as cluster } from './cluster.util';

/** Délai avant de relancer une copie tombée, pour ne pas boucler à vide. */
const RESPAWN_DELAY_MS = 1000;

function log(message: string): void {
  // Le processus principal ne charge pas Nest : même format JSON que l'API,
  // écrit à la main, pour rester lisible dans journald / Netdata.
  process.stdout.write(
    JSON.stringify({
      time: new Date().toISOString(),
      level: 'info',
      context: 'Cluster',
      msg: message,
    }) + '\n',
  );
}

/**
 * Processus principal du mode cluster : il ne sert aucune requête, il lance
 * `count` copies de l'API qui écoutent toutes sur le même port (répartition
 * par Node, à tour de rôle).
 *
 * - La première copie (« meneuse ») démarre seule : elle applique les
 *   migrations et porte les tâches planifiées. Les autres ne partent qu'une
 *   fois qu'elle écoute, donc sur un schéma à jour.
 * - Si la meneuse tombe avant d'avoir écouté (migration en échec…), le
 *   conteneur s'arrête en erreur : même état dégradé visible qu'en processus
 *   unique.
 * - Une copie qui tombe ensuite est relancée avec le même rôle.
 */
export function startCluster(count: number): void {
  let shuttingDown = false;
  let leaderReady = false;
  let leader: Worker | undefined;

  const forkLeader = (): void => {
    leader = cluster.fork({ [LEADER_ENV]: '1' });
    leader.once('listening', () => {
      if (leaderReady) return;
      leaderReady = true;
      log(`copie meneuse prête, lancement de ${count - 1} autre(s) copie(s)`);
      for (let i = 1; i < count; i++) cluster.fork();
    });
  };

  cluster.on('exit', (worker, code, signal) => {
    if (shuttingDown) {
      if (Object.keys(cluster.workers ?? {}).length === 0) process.exit(0);
      return;
    }
    const wasLeader = worker === leader;
    log(
      `copie ${worker.process.pid} arrêtée (code ${code ?? '-'}, signal ${signal ?? '-'})` +
        (wasLeader ? ' — meneuse' : ''),
    );
    if (wasLeader && !leaderReady) {
      process.exit(code || 1);
    }
    setTimeout(() => {
      if (shuttingDown) return;
      if (wasLeader) forkLeader();
      else cluster.fork();
    }, RESPAWN_DELAY_MS);
  });

  const shutdown = (signal: NodeJS.Signals): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    log(`${signal} reçu, arrêt des copies`);
    const workers = Object.values(cluster.workers ?? {});
    if (workers.length === 0) process.exit(0);
    for (const worker of workers) worker?.process.kill('SIGTERM');
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);

  log(`mode cluster : ${count} copies`);
  forkLeader();
}
