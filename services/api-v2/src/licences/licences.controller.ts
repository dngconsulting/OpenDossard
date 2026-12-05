import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  UseInterceptors,
  UploadedFile,
  ParseIntPipe,
  ParseBoolPipe,
  HttpCode,
  HttpStatus,
  BadRequestException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiConsumes,
  ApiBody,
  ApiParam,
  ApiQuery,
} from '@nestjs/swagger';
import { LicencesService } from './licences.service';
import { FsgtImportService } from './fsgt-import.service';
import { UfolepImportService } from './ufolep-import.service';
import { LicenceEligibilityService } from './licence-eligibility.service';
import { LicenceEntity } from './entities/licence.entity';
import {
  CreateLicenceDto,
  UpdateLicenceDto,
  FilterLicenceDto,
  ImportResultDto,
  LicenceLookupResponseDto,
  LicenceSearchResultDto,
  UfolepImportResultDto,
} from './dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Federation, Role } from '../common/enums';
import { AuthorizationService } from '../auth/authorization.service';
import { AuthenticatedUser } from '../auth/types/authenticated-user';
import { PaginatedResponseDto } from '../common/dto';

@ApiTags('Licences')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('licences')
export class LicencesController {
  constructor(
    private readonly licencesService: LicencesService,
    private readonly fsgtImportService: FsgtImportService,
    private readonly authorizationService: AuthorizationService,
    private readonly ufolepImportService: UfolepImportService,
    private readonly licenceEligibilityService: LicenceEligibilityService,
  ) {}

  @Get()
  @Roles(Role.ADMIN, Role.ORGANISATEUR)
  @ApiOperation({ summary: 'Get all licences with pagination and filters' })
  @ApiResponse({ status: 200, description: 'Paginated list of licences' })
  async findAll(
    @Query() filterDto: FilterLicenceDto,
  ): Promise<PaginatedResponseDto<LicenceEntity>> {
    return this.licencesService.findAll(filterDto);
  }

  @Get('search')
  @Roles(Role.ADMIN, Role.ORGANISATEUR, Role.MOBILE)
  @ApiOperation({ summary: 'Search licences by name or number (autocomplete)' })
  @ApiQuery({ name: 'q', description: 'Search query' })
  @ApiQuery({ name: 'type', required: false, description: 'Competition type (CX, ROUTE)' })
  @ApiQuery({
    name: 'competitionId',
    required: false,
    type: Number,
    description: 'Épreuve visée : ajoute à chaque licence son éligibilité selon la fédération',
  })
  @ApiResponse({ status: 200, type: [LicenceSearchResultDto] })
  @ApiResponse({ status: 404, description: 'Compétition introuvable' })
  async search(
    @Query('q') query: string,
    @Query('type') competitionType?: string,
    @Query('competitionId', new ParseIntPipe({ optional: true })) competitionId?: number,
  ): Promise<LicenceSearchResultDto[]> {
    const licences = await this.licencesService.search(query, competitionType);
    if (competitionId === undefined) {
      return licences;
    }
    return this.licenceEligibilityService.annotate(licences, competitionId);
  }

  @Get('by-number/:licenceNumber')
  @Roles(Role.ADMIN, Role.ORGANISATEUR, Role.MOBILE)
  @ApiOperation({
    summary: "Lookup d'une licence par numéro (clé business)",
    description: `Utilisé par le flux de paiement HelloAsso côté mobile pour
confirmer l'identité du coureur avant engagement. Retourne un DTO restreint
(pas l'entité complète) — exclut author/comment/lastChanged. 404 si introuvable.`,
  })
  @ApiParam({ name: 'licenceNumber', description: 'Numéro de licence (alphanumérique)' })
  @ApiResponse({ status: 200, type: LicenceLookupResponseDto })
  @ApiResponse({ status: 404, description: 'Licence introuvable' })
  async findByLicenceNumber(
    @Param('licenceNumber') licenceNumber: string,
  ): Promise<LicenceLookupResponseDto> {
    return this.licencesService.findByLicenceNumber(licenceNumber);
  }

  @Get(':id')
  @Roles(Role.ADMIN, Role.ORGANISATEUR, Role.MOBILE)
  @ApiOperation({ summary: 'Get licence by ID' })
  @ApiParam({ name: 'id', description: 'Licence ID' })
  @ApiResponse({ status: 200, description: 'Licence details' })
  @ApiResponse({ status: 404, description: 'Licence not found' })
  async findOne(@Param('id', ParseIntPipe) id: number): Promise<LicenceEntity> {
    return this.licencesService.findOne(id);
  }

  @Post()
  @Roles(Role.ADMIN, Role.ORGANISATEUR)
  @ApiOperation({ summary: 'Create a new licence' })
  @ApiQuery({
    name: 'force',
    required: false,
    type: Boolean,
    description: 'Si true, ignore la vérification de doublon (nom + prénom + fédé + dept)',
  })
  @ApiResponse({ status: 201, description: 'Licence created' })
  @ApiResponse({
    status: 409,
    description:
      'Une licence identique existe déjà (body.code = LICENCE_DUPLICATE, body.existing = licence existante)',
  })
  async create(
    @Body() createLicenceDto: CreateLicenceDto,
    @CurrentUser('email') author: string,
    @Query('force', new ParseBoolPipe({ optional: true })) force?: boolean,
  ): Promise<LicenceEntity> {
    return this.licencesService.create(createLicenceDto, author, force);
  }

  @Patch(':id')
  @Roles(Role.ADMIN, Role.ORGANISATEUR)
  @ApiOperation({ summary: 'Update a licence' })
  @ApiParam({ name: 'id', description: 'Licence ID' })
  @ApiResponse({ status: 200, description: 'Licence updated' })
  @ApiResponse({ status: 404, description: 'Licence not found' })
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body() updateLicenceDto: UpdateLicenceDto,
    @CurrentUser('email') author: string,
  ): Promise<LicenceEntity> {
    return this.licencesService.update(id, updateLicenceDto, author);
  }

  @Delete(':id')
  @Roles(Role.ADMIN, Role.ORGANISATEUR)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Delete a licence' })
  @ApiParam({ name: 'id', description: 'Licence ID' })
  @ApiResponse({ status: 200, description: 'Licence deleted' })
  @ApiResponse({ status: 404, description: 'Licence not found' })
  async remove(@Param('id', ParseIntPipe) id: number): Promise<{ success: boolean }> {
    await this.licencesService.remove(id);
    return { success: true };
  }

  @Post('import-fsgt')
  @Roles(Role.ADMIN)
  @UseInterceptors(FileInterceptor('file'))
  @ApiOperation({ summary: 'Import des licences FSGT depuis un export e-licence (csv)' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        file: {
          type: 'string',
          format: 'binary',
        },
      },
    },
  })
  @ApiResponse({ status: 201, description: 'Import result' })
  async importFsgt(
    @UploadedFile() file: Express.Multer.File,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ImportResultDto> {
    await this.authorizationService.assertFederationAccess(user, Federation.FSGT);
    const content = file.buffer.toString('utf-8');
    return this.fsgtImportService.importFromCsv(content, user.email);
  }

  @Post('import-ufolep')
  @Roles(Role.ADMIN)
  @UseInterceptors(FileInterceptor('file'))
  @ApiOperation({
    summary: 'Import des licences UFOLEP depuis une extraction e-licence (xlsx ou csv)',
    description:
      'Lie ou crée les clubs, crée ou met à jour les licences « Active » (saison du fichier) et « Expirée » (saison précédente).',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: { type: 'string', format: 'binary' },
      },
    },
  })
  @ApiResponse({ status: 201, description: "Rapport d'import", type: UfolepImportResultDto })
  async importUfolep(
    @UploadedFile() file: Express.Multer.File,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<UfolepImportResultDto> {
    await this.authorizationService.assertFederationAccess(user, Federation.UFOLEP);
    if (!file) {
      throw new BadRequestException('Fichier manquant');
    }
    return this.ufolepImportService.importFromFile(file.buffer, user.email);
  }
}
