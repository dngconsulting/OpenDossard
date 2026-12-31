import { BadRequestException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { FsgtImportService } from './fsgt-import.service';
import { LicenceEntity } from './entities/licence.entity';
import { ClubEntity } from '../clubs/entities/club.entity';
import { Federation } from '../common/enums';

const CSV = [
  'Code adhérent;Nom;Prénom;Genre;Saison;Nom Club;DDN',
  '123456;DUPONT;Léo;M;2026-2027;VC TEST;14/03/2012',
].join('\n');

describe('FsgtImportService — catégorie d’âge selon la saison de la licence', () => {
  let saved: LicenceEntity[];
  let stored: LicenceEntity[];
  let clubs: ClubEntity[];
  let service: FsgtImportService;

  beforeEach(() => {
    // On est encore en 2026 : l'année en cours donnerait Minime (14 ans).
    jest.useFakeTimers().setSystemTime(new Date('2026-12-12'));
    saved = [];
    stored = [];
    clubs = [
      {
        elicenceName: 'VC TEST',
        longName: 'Vélo Club Test',
        dept: '31',
        fede: Federation.FSGT,
      } as ClubEntity,
    ];
    const licenceRepository = {
      find: jest.fn(() => Promise.resolve(stored)),
      // Repli par nom + année de naissance : personne d'autre en base.
      createQueryBuilder: jest.fn(() => ({
        where: jest.fn().mockReturnThis(),
        getOne: jest.fn(() => Promise.resolve(null)),
      })),
      create: jest.fn((data: Partial<LicenceEntity>) => data as LicenceEntity),
      save: jest.fn((licence: LicenceEntity) => {
        saved.push(licence);
        return Promise.resolve(licence);
      }),
    } as unknown as Repository<LicenceEntity>;
    const clubRepository = {
      find: jest.fn(() => Promise.resolve(clubs)),
    } as unknown as Repository<ClubEntity>;
    service = new FsgtImportService(licenceRepository, clubRepository);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('création : né en 2012, saison 2027 → Cadet', async () => {
    const { summary } = await service.importFromCsv(Buffer.from(CSV));

    expect(summary.created).toBe(1);
    expect(saved[0]).toMatchObject({ catea: 'C', saison: '2027', birthYear: '2012' });
  });

  it('réimport du même fichier : une licence restée en Minime passe en Cadet', async () => {
    stored = [
      {
        licenceNumber: '123456',
        name: 'DUPONT',
        firstName: 'Léo',
        gender: 'H',
        club: 'Vélo Club Test',
        birthYear: '2012',
        saison: '2027',
        catea: 'M',
        fede: Federation.FSGT,
      } as LicenceEntity,
    ];

    const { summary } = await service.importFromCsv(Buffer.from(CSV));

    expect(summary.updated).toBe(1);
    expect(saved).toHaveLength(1);
    expect(saved[0].catea).toBe('C');
  });

  it('réimport d’une licence déjà correcte : aucune écriture', async () => {
    stored = [
      {
        licenceNumber: '123456',
        name: 'DUPONT',
        firstName: 'Léo',
        gender: 'H',
        club: 'Vélo Club Test',
        birthYear: '2012',
        saison: '2027',
        catea: 'C',
        fede: Federation.FSGT,
      } as LicenceEntity,
    ];

    await service.importFromCsv(Buffer.from(CSV));

    expect(saved).toHaveLength(0);
  });

  it('rapport : département du club OD, à défaut celui du comité départemental du fichier', async () => {
    const csv = [
      'Code adhérent;Nom;Prénom;Genre;Saison;Nom Club;Code Comité Départemental',
      '1;CONNU;Léo;M;2027;VC TEST;82',
      '2;INCONNU;Léa;F;2027;CLUB ABSENT;9',
    ].join('\n');

    const { report } = await service.importFromCsv(Buffer.from(csv));

    expect(report).toContain('"Vélo Club Test";"31";"CONNU";"Léo"');
    expect(report).toContain('"CLUB ABSENT";"09";"INCONNU";"Léa"');
  });

  it('rapport : licence existante dont le club du fichier est inconnu, département de son club OD', async () => {
    stored = [
      {
        licenceNumber: '1',
        name: 'CONNU',
        firstName: 'Léo',
        club: 'Vélo Club Test',
      } as LicenceEntity,
    ];
    const csv = [
      'Code adhérent;Nom;Prénom;Genre;Saison;Nom Club;Code Comité Départemental',
      '1;CONNU;Léo;M;2027;CLUB ABSENT;82',
    ].join('\n');

    const { report } = await service.importFromCsv(Buffer.from(csv));

    expect(report).toContain('"Vélo Club Test";"31";"CONNU";"Léo"');
  });

  it('rapport : une ligne ignorée porte le nom OD du club connu, comme les autres lignes du club', async () => {
    const csv = [
      'Code adhérent;Nom;Prénom;Genre;Saison;Nom Club',
      ';SANS;Numéro;M;2027;VC TEST',
    ].join('\n');

    const { report } = await service.importFromCsv(Buffer.from(csv));

    expect(report).toContain('"ignorée";"Vélo Club Test";"31";"SANS"');
  });

  it('rapport : club OD sans département, celui du fichier est conservé', async () => {
    clubs = [{ longName: 'Vélo Club Test', fede: Federation.FSGT } as ClubEntity];
    stored = [
      {
        licenceNumber: '1',
        name: 'CONNU',
        firstName: 'Léo',
        club: 'Vélo Club Test',
      } as LicenceEntity,
    ];
    const csv = [
      'Code adhérent;Nom;Prénom;Genre;Saison;Nom Club;Code Comité Départemental',
      '1;CONNU;Léo;M;2027;CLUB ABSENT;82',
    ].join('\n');

    const { report } = await service.importFromCsv(Buffer.from(csv));

    expect(report).toContain('"Vélo Club Test";"82";"CONNU";"Léo"');
  });

  it('lit un export Windows-1252 : accents des en-têtes et des noms conservés', async () => {
    // latin1 = Windows-1252 pour ces caractères (é = octet 0xE9).
    const { summary } = await service.importFromCsv(Buffer.from(CSV, 'latin1'));

    expect(summary).toMatchObject({ created: 1, skipped: 0 });
    expect(saved[0]).toMatchObject({ licenceNumber: '123456', firstName: 'Léo' });
  });

  it('lit un export UTF-8 avec BOM', async () => {
    const { summary } = await service.importFromCsv(Buffer.from('\u{FEFF}' + CSV));

    expect(summary.created).toBe(1);
    expect(saved[0].firstName).toBe('Léo');
  });

  it('refuse en bloc un fichier à l’encodage non reconnu (Mac Roman)', async () => {
    // é = octet 0x8E en Mac Roman.
    const macRoman = Buffer.from(CSV, 'latin1').map(byte => (byte === 0xe9 ? 0x8e : byte));

    const refused = service.importFromCsv(Buffer.from(macRoman));

    await expect(refused).rejects.toThrow(BadRequestException);
    await expect(refused).rejects.toThrow('colonnes manquantes : Code adhérent, Prénom');
    await expect(refused).rejects.toThrow('Enregistrez-le en « CSV UTF-8 »');
    expect(saved).toHaveLength(0);
  });

  it('refuse en bloc un fichier UTF-16 (« Texte Unicode » d’Excel)', async () => {
    const refused = service.importFromCsv(Buffer.from('\u{FEFF}' + CSV, 'utf16le'));

    await expect(refused).rejects.toThrow(BadRequestException);
    await expect(refused).rejects.toThrow("encodage n'est pas reconnu (UTF-16, Macintosh…)");
    expect(saved).toHaveLength(0);
  });
});
