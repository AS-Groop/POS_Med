import { createPgDb, migrate } from './db.ts';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL ko\'rsatilmagan');
const db = await createPgDb(databaseUrl);
const ran = await migrate(db);
console.log(ran.length ? `Qo'llandi: ${ran.join(', ')}` : 'Yangi migratsiya yo\'q');
await db.close();
