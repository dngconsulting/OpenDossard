import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MulterModule } from '@nestjs/platform-express';
import { LicencesService } from './licences.service';
import { FsgtImportService } from './fsgt-import.service';
import { UfolepImportService } from './ufolep-import.service';
import { LicenceEligibilityService } from './licence-eligibility.service';
import { LicencesController } from './licences.controller';
import { LicenceEntity } from './entities/licence.entity';
import { ClubEntity } from '../clubs/entities/club.entity';
import { RaceEntity } from '../races/entities/race.entity';
import { CompetitionEntity } from '../competitions/entities/competition.entity';
import { AuthModule } from '../auth/auth.module';
import { ChallengeArchiveRiderEntity } from '../challenges/entities/challenge-archive-rider.entity';
import { HelloAssoPaymentEntity } from '../helloasso/entities/helloasso-payment.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      LicenceEntity,
      ClubEntity,
      RaceEntity,
      ChallengeArchiveRiderEntity,
      CompetitionEntity,
      HelloAssoPaymentEntity,
    ]),
    AuthModule,
    MulterModule.register({
      limits: {
        fileSize: 10 * 1024 * 1024, // 10MB
      },
    }),
  ],
  controllers: [LicencesController],
  providers: [LicencesService, FsgtImportService, UfolepImportService, LicenceEligibilityService],
  exports: [LicencesService],
})
export class LicencesModule {}
