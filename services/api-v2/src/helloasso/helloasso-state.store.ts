import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { DataSource } from 'typeorm';

import { HelloAssoConfig } from './helloasso.config';
import { decryptToken, encryptToken } from './util/token-crypto.util';

export interface OAuthStateEntry {
  /**
   * ID du user OpenDossard qui a initié la liaison — conservé pour l'audit
   * `linked_by_user_id` à la persistance. Le callback n'authentifie PAS ce
   * userId (route PUBLIC) : c'est le `state` lui-même qui sert de preuve
   * d'identité (random 256-bit, single-use, TTL court, émis uniquement par
   * `prepareAuthorization` derrière JWT). Inforgeable et non-rejouable.
   *
   * Pas de `clubId` ici : c'est HelloAsso qui révèle l'organisation à laquelle
   * le user a accordé l'accès (via `organization_slug` retourné au token
   * exchange). Le matching slug → ClubEntity est fait par le caller en aval.
   */
  userId: number;
  /** PKCE verifier conservé jusqu'à l'échange code → tokens. */
  codeVerifier: string;
  /**
   * Club depuis lequel le user a initié la liaison — utilisé par le callback
   * pour rediriger le navigateur sur `/club/{originClubId}` plutôt que sur la
   * liste des clubs en cas d'erreur. Optionnel (legacy : un appel à
   * `prepareAuthorization` peut ne pas connaître le club d'origine).
   */
  originClubId: number | null;
  /** Epoch ms — pour expiration. */
  createdAt: number;
}

/** $1 empreinte du state, $2 user, $3 vérificateur chiffré, $4 club d'origine. */
const INSERT_SQL = `
  INSERT INTO helloasso_oauth_state
    (state_hash, user_id, code_verifier_encrypted, origin_club_id)
  VALUES ($1, $2, $3, $4)
`;

/** $1 durée de vie en secondes. */
const PURGE_SQL = `
  DELETE FROM helloasso_oauth_state
  WHERE created_at < now() - make_interval(secs => $1)
`;

/**
 * Retire la ligne et la rend dans la même instruction : deux copies de l'API
 * qui reçoivent le même state ne peuvent pas l'obtenir toutes les deux.
 *   $1 empreinte du state, $2 durée de vie en secondes
 */
const CONSUME_SQL = `
  DELETE FROM helloasso_oauth_state
  WHERE state_hash = $1
  RETURNING
    user_id,
    code_verifier_encrypted,
    origin_club_id,
    created_at,
    (created_at >= now() - make_interval(secs => $2)) AS valid
`;

interface ConsumedRow {
  user_id: number;
  code_verifier_encrypted: string;
  origin_club_id: number | null;
  created_at: Date;
  valid: boolean;
}

function hashState(state: string): string {
  return createHash('sha256').update(state).digest('hex');
}

/**
 * State OAuth HelloAsso en cours, stocké dans PostgreSQL
 * (`helloasso_oauth_state`).
 *
 * **Pourquoi en base** : l'API peut tourner en plusieurs copies (mode cluster,
 * `API_WORKERS`). Le retour de HelloAsso arrive sur n'importe laquelle : un
 * état gardé en mémoire par la copie qui a ouvert la mire serait introuvable
 * une fois sur deux ou plus.
 *
 * **Au repos** : le `state` (preuve d'identité du callback) n'est stocké que
 * sous forme d'empreinte SHA-256, le vérificateur PKCE est chiffré avec la clé
 * des tokens HelloAsso. Une lecture de la table ne permet pas de rejouer une
 * liaison.
 *
 * **Single-use** : `consume(state)` retire la ligne. Tout replay du callback
 * avec le même state échoue → protection anti-rejeu.
 *
 * **Expiration** : jugée avec l'heure de PostgreSQL, commune à toutes les
 * copies. Les lignes échues sont purgées à chaque nouvelle mire.
 */
@Injectable()
export class HelloAssoStateStore {
  private readonly logger = new Logger(HelloAssoStateStore.name);

  constructor(
    private readonly config: HelloAssoConfig,
    private readonly dataSource: DataSource,
  ) {}

  async put(state: string, entry: Omit<OAuthStateEntry, 'createdAt'>): Promise<void> {
    await this.dataSource.query(PURGE_SQL, [this.config.stateTtlSeconds]);
    await this.dataSource.query(INSERT_SQL, [
      hashState(state),
      entry.userId,
      encryptToken(entry.codeVerifier, this.config.tokenEncryptionKey),
      entry.originClubId,
    ]);
  }

  /**
   * Récupère l'entrée associée au state ET la retire (single-use).
   * Lance UnauthorizedException si state inconnu ou expiré.
   */
  async consume(state: string): Promise<OAuthStateEntry> {
    // TypeORM rend `[lignes, nombre]` pour un DELETE … RETURNING.
    const [rows]: [ConsumedRow[], number] = await this.dataSource.query(CONSUME_SQL, [
      hashState(state),
      this.config.stateTtlSeconds,
    ]);
    const row = rows[0];
    if (!row?.valid) {
      this.logger.warn(`consume: state not found or expired`);
      throw new UnauthorizedException('Invalid or expired OAuth state');
    }
    return {
      userId: row.user_id,
      codeVerifier: decryptToken(row.code_verifier_encrypted, this.config.tokenEncryptionKey),
      originClubId: row.origin_club_id,
      createdAt: new Date(row.created_at).getTime(),
    };
  }
}
