import { DataSource } from 'typeorm';

import { getApp, getSeedHelper } from './setup-e2e';
import { NormalizeUfolepLicenceNumbers1797000000000 } from '../src/migrations/1797000000000-NormalizeUfolepLicenceNumbers';

/**
 * Les numéros UFOLEP saisis à la main (`08296600063`) passent au format
 * e-licence (`082_96600063`), uniquement quand la conversion est sans ambiguïté.
 */
describe('Migration normalisation des numéros de licence UFOLEP (e2e)', () => {
  let dataSource: DataSource;

  async function runUp(): Promise<void> {
    const qr = dataSource.createQueryRunner();
    try {
      await new NormalizeUfolepLicenceNumbers1797000000000().up(qr);
    } finally {
      await qr.release();
    }
  }

  async function insertLicence(fede: string, licenceNumber: string, dept: string): Promise<number> {
    const rows: { id: number }[] = await dataSource.query(
      `INSERT INTO licence (name, first_name, fede, gender, licence_number, dept)
       VALUES ('TEST', 'Test', $1, 'H', $2, $3) RETURNING id`,
      [fede, licenceNumber, dept],
    );
    return rows[0].id;
  }

  async function readNumber(id: number): Promise<string> {
    const rows: { licence_number: string }[] = await dataSource.query(
      'SELECT licence_number FROM licence WHERE id = $1',
      [id],
    );
    return rows[0].licence_number;
  }

  beforeAll(() => {
    dataSource = getApp().get(DataSource);
  });

  afterEach(async () => {
    await getSeedHelper().cleanLicences();
  });

  it.each([
    ['08296600063', '82', '082_96600063'],
    ['00296600063', '02', '002_96600063'],
    ['97196600063', '971', '971_96600063'],
  ])('normalise %s (département %s) en %s', async (number, dept, expected) => {
    const id = await insertLicence('UFOLEP', number, dept);
    await runUp();
    expect(await readNumber(id)).toBe(expected);
  });

  it.each([
    ['0829660006', '82', 'trop court'],
    ['082966000631', '82', 'trop long'],
    ['082TA100008', '82', 'avec des lettres'],
    ['08296600063', '31', 'd’un autre département'],
    ['082_96600063', '82', 'déjà au format'],
    ['082 96600063', '82', 'avec un espace'],
  ])('laisse tel quel le numéro %s (département %s) : %s', async (number, dept) => {
    const id = await insertLicence('UFOLEP', number, dept);
    await runUp();
    expect(await readNumber(id)).toBe(number);
  });

  it('ne touche pas aux autres fédérations', async () => {
    const id = await insertLicence('FSGT', '08296600063', '82');
    await runUp();
    expect(await readNumber(id)).toBe('08296600063');
  });

  it('ne crée pas de doublon quand le numéro normalisé existe déjà', async () => {
    const raw = await insertLicence('UFOLEP', '08296600063', '82');
    const normalized = await insertLicence('UFOLEP', '082_96600063', '82');
    await runUp();
    expect(await readNumber(raw)).toBe('08296600063');
    expect(await readNumber(normalized)).toBe('082_96600063');
  });
});
