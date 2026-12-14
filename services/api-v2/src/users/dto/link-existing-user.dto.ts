import { ApiProperty } from '@nestjs/swagger';
import { ArrayNotEmpty, ArrayUnique, IsArray, IsEmail, IsInt, Min } from 'class-validator';

/**
 * Ce qu'un gestionnaire de comptes peut faire d'une adresse e-mail :
 * - `new` : aucun compte ne la porte, il peut en créer un ;
 * - `linkable` : un Organisateur la porte, un délégué peut le rattacher à ses clubs ;
 * - `unavailable` : elle est prise par un compte qu'il ne peut ni créer ni rattacher.
 */
export type EmailStatus = 'new' | 'linkable' | 'unavailable';

/** Body de `POST /users/email-status`. */
export class EmailStatusDto {
  @ApiProperty()
  @IsEmail({}, { message: 'Adresse e-mail invalide' })
  email: string;
}

export class EmailStatusResponseDto {
  @ApiProperty({ enum: ['new', 'linkable', 'unavailable'] })
  status: EmailStatus;
}

/** Body de `POST /users/link` : rattacher un compte existant à des clubs du périmètre. */
export class LinkExistingUserDto {
  @ApiProperty()
  @IsEmail({}, { message: 'Adresse e-mail invalide' })
  email: string;

  @ApiProperty({ type: [Number], description: 'Clubs du périmètre du délégué (au moins un).' })
  @IsArray()
  @ArrayNotEmpty({ message: 'Choisissez au moins un club de votre périmètre' })
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  clubIds: number[];
}
