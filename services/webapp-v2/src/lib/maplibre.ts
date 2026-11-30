/**
 * Point d'entrée unique de MapLibre GL pour la webapp.
 *
 * Depuis la v6, MapLibre est livré en ESM et son worker est un fichier séparé
 * que le bundler ne détecte pas tout seul : sans `setWorkerUrl`, la carte
 * cherche `maplibre-gl-worker.mjs` à côté du bundle, reçoit un 404 et reste
 * grise. `?worker&url` demande à Vite d'embarquer ce worker dans le build.
 *
 * Toujours importer MapLibre depuis ce module, jamais depuis 'maplibre-gl'.
 */
import { setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';

import 'maplibre-gl/dist/maplibre-gl.css';

setWorkerUrl(workerUrl);

export * from 'maplibre-gl';
