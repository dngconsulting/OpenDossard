import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';

import { Federation } from '../../common/enums';
import { UserEntity } from '../../users/entities/user.entity';

/**
 * Périmètre de délégation d'un user : « ce compte gère les comptes Organisateur
 * des clubs de cette fédération, dans ces départements ».
 *
 * - Une ligne par couple (user, fédération).
 * - `depts` vide = toute la fédération (délégué national).
 * - La fédération doit figurer dans `user.federations` (contrôlé par
 *   `UserDelegationsService`, pas par une contrainte SQL).
 * - Seul un super admin écrit dans cette table.
 *
 * La relation `user` n'est jamais lue par le code : elle existe pour que
 * `synchronize` (schéma e2e) génère la même FK CASCADE que la migration.
 */
@Entity('user_delegation')
export class UserDelegationEntity {
  @PrimaryColumn({ name: 'user_id', type: 'integer' })
  userId: number;

  @PrimaryColumn({ type: 'varchar', length: 16 })
  fede: Federation;

  @Column('text', { array: true, default: () => "'{}'" })
  depts: string[];

  @ManyToOne(() => UserEntity, { eager: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user?: UserEntity;
}
