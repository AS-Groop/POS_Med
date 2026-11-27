/** Baza qatlami umumiy paketda (`@pos-med/db`); bu yerda faqat shu ilovaning migratsiyalar papkasi bog'lanadi. */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Db, migrate as runMigrations } from '@pos-med/db';

export * from '@pos-med/db';

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
export const migrate = (db: Db): Promise<string[]> => runMigrations(db, MIGRATIONS_DIR);
