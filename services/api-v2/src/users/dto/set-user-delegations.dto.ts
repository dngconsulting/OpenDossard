import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayUnique, IsArray, IsIn, Matches, ValidateNested } from 'class-validator';

import { DEPT_CODE_PATTERN } from '../../common/dept-code';
import { Federation } from '../../common/enums';

/** Fédérations qu'un compte peut porter, donc déléguer. */
const DELEGABLE_FEDERATIONS = [Federation.FSGT, Federation.UFOLEP, Federation.FFC];

export class UserDelegationDto {
  @ApiProperty({ enum: DELEGABLE_FEDERATIONS })
  @IsIn(DELEGABLE_FEDERATIONS)
  fede: Federation;

  @ApiProperty({
    type: [String],
    description: 'Codes de département. Liste vide = toute la fédération.',
    example: ['31', '32'],
  })
  @IsArray()
  @ArrayUnique()
  @Matches(DEPT_CODE_PATTERN, { each: true, message: 'Code de département invalide' })
  depts: string[];
}

/**
 * Body de `PUT /users/:id/delegations` — set complet des délégations du
 * compte. Liste vide = le compte n'est plus délégué.
 */
export class SetUserDelegationsDto {
  @ApiProperty({ type: [UserDelegationDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => UserDelegationDto)
  delegations: UserDelegationDto[];
}
