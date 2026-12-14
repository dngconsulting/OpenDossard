import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/**
 * Un gestionnaire d'un club, tel que renvoyé par `GET /clubs/:id/managers` :
 * un compte rattaché au club, ou un délégué dont le périmètre couvre le club.
 * Liste blanche volontaire : de quoi l'identifier et le contacter, rien d'autre
 * (la route est ouverte à tout organisateur).
 */
export class ClubManagerDto {
  @ApiProperty() id: number;
  @ApiPropertyOptional() firstName: string | null;
  @ApiPropertyOptional() lastName: string | null;
  @ApiPropertyOptional() email: string | null;
  @ApiProperty({
    description: 'true = délégué dont le périmètre (fédération, départements) couvre ce club.',
  })
  delegate: boolean;
  @ApiProperty({ description: 'true = compte rattaché directement au club (`user_club`).' })
  linked: boolean;
}
