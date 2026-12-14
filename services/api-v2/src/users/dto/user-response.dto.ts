import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

import { DelegationScope } from '../../auth/types/user-management-scope';
import { Federation } from '../../common/enums';
import { UserEntity } from '../entities/user.entity';
import { ManagementLevel } from '../user-management.policy';

/**
 * Utilisateur tel qu'exposé par `/users`. Liste blanche explicite : un champ
 * ajouté à `UserEntity` (hash du mot de passe, secret…) ne sort pas tant
 * qu'il n'est pas recopié ici.
 */
export class UserResponseDto {
  @ApiProperty() id: number;
  @ApiPropertyOptional() firstName: string;
  @ApiPropertyOptional() lastName: string;
  @ApiPropertyOptional() email: string | null;
  @ApiPropertyOptional() roles: string;
  @ApiPropertyOptional() phone: string;
  @ApiPropertyOptional() organisation: string | null;
  @ApiProperty({ enum: Federation, isArray: true }) federations: Federation[];
  @ApiPropertyOptional() firebaseUid?: string | null;
  @ApiPropertyOptional() signInProvider?: string | null;
  @ApiPropertyOptional() createdAt?: Date | null;
  @ApiPropertyOptional() lastLoginAt?: Date | null;
  @ApiPropertyOptional() creationTime?: string | null;
  @ApiPropertyOptional() lastSignInTime?: string | null;
  @ApiPropertyOptional({
    description: 'Périmètres de délégation du compte (renseigné pour un super admin).',
  })
  delegations?: DelegationScope[];
  @ApiPropertyOptional({
    enum: ['full', 'clubs'],
    description:
      'Renseigné pour un délégué : `full` = gestion complète, `clubs` = rattachements de son périmètre seulement.',
  })
  management?: ManagementLevel;
}

/** Champs calculés, hors entité, ajoutés à la réponse. */
export type UserResponseExtras = Pick<UserResponseDto, 'delegations' | 'management'>;

export function toUserResponse(user: UserEntity, extras: UserResponseExtras = {}): UserResponseDto {
  return {
    id: user.id,
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email,
    roles: user.roles,
    phone: user.phone,
    organisation: user.organisation,
    federations: user.federations,
    firebaseUid: user.firebaseUid,
    signInProvider: user.signInProvider,
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt,
    creationTime: user.creationTime,
    lastSignInTime: user.lastSignInTime,
    ...extras,
  };
}

/**
 * Réponse destinée à un délégué : du compte, il ne connaît que les
 * fédérations qu'il a lui-même en délégation.
 */
export function toDelegateUserResponse(
  user: UserEntity,
  scope: DelegationScope[],
  extras: UserResponseExtras = {},
): UserResponseDto {
  return {
    ...toUserResponse(user, extras),
    federations: (user.federations ?? []).filter(f => scope.some(d => d.fede === f)),
  };
}
