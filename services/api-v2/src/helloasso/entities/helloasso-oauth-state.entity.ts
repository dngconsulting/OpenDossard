import { Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * Liaison HelloAsso en cours : une ligne entre l'ouverture de la mire et le
 * retour de HelloAsso (cf. `HelloAssoStateStore`, seul à lire et écrire cette
 * table). En base et non en mémoire : le retour peut arriver sur une autre
 * copie de l'API que celle qui a ouvert la mire.
 */
@Entity('helloasso_oauth_state')
export class HelloAssoOAuthStateEntity {
  /** SHA-256 (hex) du `state` : la valeur elle-même n'est jamais stockée. */
  @PrimaryColumn({ name: 'state_hash', type: 'varchar', length: 64 })
  stateHash: string;

  @Column({ name: 'user_id', type: 'int' })
  userId: number;

  /** Vérificateur PKCE chiffré (AES-256-GCM, `util/token-crypto.util`). */
  @Column({ name: 'code_verifier_encrypted', type: 'text' })
  codeVerifierEncrypted: string;

  @Column({ name: 'origin_club_id', type: 'int', nullable: true })
  originClubId: number | null;

  @Column({ name: 'created_at', type: 'timestamptz', default: () => 'now()' })
  createdAt: Date;
}
