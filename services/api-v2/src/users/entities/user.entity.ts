import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

import { Federation } from '../../common/enums';

@Entity('user')
export class UserEntity {
  @ApiProperty()
  @PrimaryGeneratedColumn()
  id: number;

  @ApiPropertyOptional()
  @Column({ name: 'first_name', nullable: true })
  firstName: string;

  @ApiPropertyOptional()
  @Column({ name: 'last_name', nullable: true })
  lastName: string;

  // Nullable depuis la v3 auth-firebase : pour les users mode firebase, l'email
  // n'est PAS persisté côté backend (source de vérité = Firebase Auth).
  // Reste obligatoire pour les users legacy backoffice (ADMIN/ORGANIZER) et
  // mobile pré-firebase, qui s'authentifient via /auth/login (email/password).
  // `type: 'varchar'` explicite — sans ça TypeORM voit `string | null` comme
  // `Object` via la reflection métadata et lève DataTypeNotSupportedError.
  @ApiPropertyOptional()
  @Column({ type: 'varchar', nullable: true })
  email: string | null;

  // Hash bcrypt, jamais chargé par défaut : seules la connexion et le changement
  // de mot de passe le demandent explicitement (`addSelect`). Les réponses
  // d'API passent par des DTO en liste blanche (`UserResponseDto`, profils).
  @Column({ nullable: true, select: false })
  password: string;

  @ApiPropertyOptional()
  @Column('text', { nullable: true })
  roles: string;

  @ApiPropertyOptional()
  @Column({ nullable: true })
  phone: string;

  // Club ou comité d'appartenance, en texte libre (pas de FK vers `club` :
  // les comités et cas particuliers n'y figurent pas). Distinct de `user_club`,
  // qui porte le scope d'autorisation. Séparé de `phone` par la migration 1788.
  @ApiPropertyOptional()
  @Column({ type: 'varchar', nullable: true })
  organisation: string | null;

  // Fédérations de rattachement d'un Organisateur ou d'un Admin (jamais d'un
  // super admin ni d'un compte mobile). Tableau vide = aucune restriction.
  // Valeurs contrôlées par `UsersService` (`USER_FEDERATIONS`).
  @ApiProperty({ enum: Federation, isArray: true })
  @Column('text', { array: true, default: () => "'{}'" })
  federations: Federation[];

  @ApiPropertyOptional()
  @Column({ type: 'varchar', name: 'firebase_uid', length: 128, nullable: true, unique: true })
  @Index()
  firebaseUid?: string | null;

  @ApiPropertyOptional()
  @Column({ type: 'varchar', name: 'sign_in_provider', length: 32, nullable: true })
  signInProvider?: string | null;

  // Dates persistées, exploitées dans le backoffice pour les users Open Dossard.
  // `created_at` est rempli par le `DEFAULT now()` de la colonne en base
  // (migration 1785), PAS par TypeORM : `@CreateDateColumn` envoie le mot-clé
  // `DEFAULT` à l'INSERT et s'en remet au schéma. Non-NULL pour tout compte créé
  // après cette migration (y compris un signup Firebase via auth-firebase) ;
  // NULL pour les comptes antérieurs. L'onglet Dossardeur n'affiche toutefois
  // pas ces colonnes : il utilise les métadonnées Firebase transientes
  // ci-dessous (creationTime/lastSignInTime).
  @ApiPropertyOptional()
  @CreateDateColumn({ name: 'created_at', type: 'timestamp', nullable: true })
  createdAt?: Date | null;

  @ApiPropertyOptional()
  @Column({ name: 'last_login_at', type: 'timestamp', nullable: true })
  lastLoginAt?: Date | null;

  // Métadonnées Firebase Auth (users Dossardeur) — NON persistées, enrichies à
  // la volée par UsersService. Chaînes de date UTC.
  @ApiPropertyOptional()
  creationTime?: string | null;

  @ApiPropertyOptional()
  lastSignInTime?: string | null;

  // Helper to get roles as array
  getRolesArray(): string[] {
    return this.roles ? this.roles.split(',') : [];
  }

  // Helper to check if user has a specific role
  hasRole(role: string): boolean {
    return this.getRolesArray().includes(role);
  }
}
