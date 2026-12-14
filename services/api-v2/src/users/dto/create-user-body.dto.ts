import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayUnique,
  IsArray,
  IsEmail,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';

import { Federation } from '../../common/enums';

/**
 * Body de `POST /users`, contrôlé par le ValidationPipe.
 *
 * L'e-mail et le mot de passe sont obligatoires : sans cela, une création sans
 * e-mail lançait une recherche sans critère, qui renvoyait le premier compte de
 * la table (et, pour un délégué, le rattachait à ses clubs).
 *
 * Les valeurs de `roles` et de `federations` restent validées par
 * `UsersService` (messages d'erreur métier).
 */
export class CreateUserBodyDto {
  @ApiProperty()
  @IsEmail({}, { message: 'Adresse e-mail invalide' })
  email: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty({ message: 'Le mot de passe est obligatoire' })
  password: string;

  @ApiPropertyOptional() @IsOptional() @IsString() firstName?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() lastName?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() phone?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() organisation?: string | null;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  roles?: string[];

  @ApiPropertyOptional({ enum: Federation, isArray: true })
  @IsOptional()
  @IsArray()
  federations?: Federation[];

  @ApiPropertyOptional({
    type: [Number],
    description:
      'Clubs à rattacher dès la création. Obligatoire pour un délégué (au moins un club de son périmètre), ignoré pour un super admin.',
  })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  clubIds?: number[];
}
