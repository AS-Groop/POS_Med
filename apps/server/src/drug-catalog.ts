/**
 * Dorilar ma'lumotnomasini bazaga yuklash (umumiy `drug_catalog` jadvali).
 *
 * Manba fayl repozitoriyda: `apps/server/reference/drug-catalog.jsonl.gz` (+ `.meta.json` — versiya va qatorlar soni).
 * Ishga tushishda fayl versiyasi bazadagi versiya (`app_meta.drug_catalog_version`) bilan solishtiriladi; farq qilsa
 * jadval BITTA tranzaksiyada to'liq almashtiriladi (yarim yuklangan holat bo'lmaydi). Tovar kartochkalari, qoldiq va
 * hujjatlarga tegilmaydi. Faylni qayta yaratish tartibi: docs/DORILAR-MALUMOTNOMASI.md.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { gtinFromScan, isValidGtin, normalizeSearch } from '@pos-med/domain';
import { type Db, type Queryable, json } from './db.ts';

export const DRUG_CATALOG_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'reference');

/** Fayldagi qator (qisqa kalitlar — fayl hajmi uchun). */
interface FileRow {
  mxik: string; name: string; maker: string; form: string; inn: string; atc: string; cls: string; gtin: string; unit: string;
  pack: number | null; packText: string; benefit: string; reg: string; regCheck: string; regName: string; regInn: string;
  regAtc: string; regDosage: string; regMaker: string; regCountry: string; rx: string; regUntil: string; annulled: boolean;
}

export interface DrugCatalogLoadResult {
  /** 'loaded' — jadval yangilandi; 'current' — bazadagi versiya fayl bilan bir xil; 'missing' — fayl yo'q. */
  status: 'loaded' | 'current' | 'missing';
  version: string | null;
  rows: number;
}

const BATCH = 1000;
const orNull = (value: string | null | undefined): string | null => (value && value.trim() ? value.trim() : null);

function validate(row: FileRow, line: number): void {
  const fail = (what: string): never => {
    throw new Error(`Dorilar ma'lumotnomasi fayli, ${line}-qator: ${what}`);
  };
  if (!/^\d{17}$/.test(row.mxik ?? '')) fail('MXIK kodi 17 raqam emas');
  if (!row.name?.trim()) fail('savdo nomi bo\'sh');
  if (row.gtin && !(/^\d{14}$/.test(row.gtin) && isValidGtin(row.gtin))) fail(`shtrix-kod noto'g'ri: ${row.gtin}`);
  if (row.pack !== null && row.pack !== undefined && !(Number.isInteger(row.pack) && row.pack >= 1)) fail('qadoq hajmi noto\'g\'ri');
  if (row.rx && row.rx !== 'rx' && row.rx !== 'otc') fail('retsept belgisi noto\'g\'ri');
  if (row.regCheck && row.regCheck !== 'ok' && row.regCheck !== 'maker') fail('reyestr tekshiruvi belgisi noto\'g\'ri');
  if (row.regUntil && !/^\d{4}-\d{2}-\d{2}$/.test(row.regUntil)) fail('guvohnoma muddati sanasi noto\'g\'ri');
}

/**
 * Qidiruv ustuni: savdo nomi, MNN (katalog va reyestr), reyestrdagi nom, ishlab chiqaruvchi — `normalizeSearch` bilan
 * (kichik harf, kirill → lotin). Shu sababli «плавикс» ham, «plaviks» ham topadi. Qoida o'zgarsa `SEARCH_FORMAT` ni oshiring:
 * jadval keyingi ishga tushishda qayta yuklanadi.
 */
export const catalogSearchText = (row: Pick<FileRow, 'name' | 'inn' | 'regName' | 'regInn' | 'maker' | 'regMaker'>): string =>
  normalizeSearch([row.name, row.regName, row.inn, row.regInn, row.maker, row.regMaker].filter(Boolean).join(' '));
const SEARCH_FORMAT = 's2';

export async function loadDrugCatalog(db: Db, dir: string = DRUG_CATALOG_DIR): Promise<DrugCatalogLoadResult> {
  const metaFile = join(dir, 'drug-catalog.meta.json');
  const dataFile = join(dir, 'drug-catalog.jsonl.gz');
  if (!existsSync(metaFile) || !existsSync(dataFile)) return { status: 'missing', version: null, rows: 0 };
  const meta = JSON.parse(readFileSync(metaFile, 'utf8')) as { version: string; rows: number };
  // Bazadagi belgi: fayl versiyasi + qidiruv ustuni formati (format o'zgarsa ham qayta yuklanadi).
  const stamp = `${meta.version}+${SEARCH_FORMAT}`;
  const current = (await db.query<{ value: string }>("select value from app_meta where key = 'drug_catalog_version'")).rows[0]?.value ?? null;
  if (current === stamp) return { status: 'current', version: meta.version, rows: meta.rows };

  const rows = gunzipSync(readFileSync(dataFile)).toString('utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as FileRow);
  if (rows.length !== meta.rows) throw new Error(`Dorilar ma'lumotnomasi fayli buzilgan: ${meta.rows} qator kutilgan, ${rows.length} ta o'qildi`);
  const seen = new Set<string>();
  rows.forEach((row, i) => {
    validate(row, i + 1);
    if (seen.has(row.mxik)) throw new Error(`Dorilar ma'lumotnomasi fayli: MXIK ${row.mxik} takrorlangan`);
    seen.add(row.mxik);
  });

  await db.tx(async (q) => {
    await q.query('delete from drug_catalog');
    for (let i = 0; i < rows.length; i += BATCH) {
      const batch = rows.slice(i, i + BATCH).map((r) => ({
        mxik_code: r.mxik, name: r.name.trim(), maker: orNull(r.maker), form: orNull(r.form), inn: orNull(r.inn), atc: orNull(r.atc), cls: orNull(r.cls),
        gtin: orNull(r.gtin), unit_name: orNull(r.unit), pack_size: r.pack ?? null, pack_text: orNull(r.packText), benefit_id: orNull(r.benefit),
        reg_number: orNull(r.reg), reg_check: orNull(r.regCheck), reg_name: orNull(r.regName), reg_inn: orNull(r.regInn), reg_atc: orNull(r.regAtc),
        reg_dosage: orNull(r.regDosage), reg_maker: orNull(r.regMaker), reg_country: orNull(r.regCountry), rx: orNull(r.rx),
        reg_valid_until: orNull(r.regUntil), annulled: Boolean(r.annulled), search: catalogSearchText(r),
      }));
      await q.query(
        `insert into drug_catalog (mxik_code, name, maker, form, inn, atc, cls, gtin, unit_name, pack_size, pack_text, benefit_id, reg_number, reg_check,
                                   reg_name, reg_inn, reg_atc, reg_dosage, reg_maker, reg_country, rx, reg_valid_until, annulled, search)
         select mxik_code, name, maker, form, inn, atc, cls, gtin, unit_name, pack_size, pack_text, benefit_id, reg_number, reg_check,
                reg_name, reg_inn, reg_atc, reg_dosage, reg_maker, reg_country, rx, reg_valid_until, annulled, search
         from jsonb_to_recordset($1::jsonb) as x(
           mxik_code text, name text, maker text, form text, inn text, atc text, cls text, gtin text, unit_name text, pack_size integer, pack_text text,
           benefit_id text, reg_number text, reg_check text, reg_name text, reg_inn text, reg_atc text, reg_dosage text, reg_maker text, reg_country text,
           rx text, reg_valid_until date, annulled boolean, search text)`,
        [json(batch)],
      );
    }
    await q.query(
      `insert into app_meta (key, value) values ('drug_catalog_version', $1), ('drug_catalog_rows', $2)
       on conflict (key) do update set value = excluded.value`,
      [stamp, String(rows.length)],
    );
  });
  return { status: 'loaded', version: meta.version, rows: rows.length };
}

export const DRUG_CATALOG_COLUMNS = `
  c.mxik_code as "mxikCode", c.name, c.maker, c.form, c.inn, c.atc, c.gtin, c.unit_name as "unitName", c.pack_size as "packSize",
  c.pack_text as "packText", c.benefit_id as "benefitId", c.reg_number as "regNumber", c.reg_check as "regCheck", c.reg_name as "regName",
  c.reg_inn as "regInn", c.reg_atc as "regAtc", c.reg_dosage as "regDosage", c.reg_maker as "regMaker", c.reg_country as "regCountry", c.rx,
  c.reg_valid_until as "regValidUntil", c.annulled`;

/**
 * Ma'lumotnomadan qidiruv (tashkilot kontekstida chaqiriladi): so'zlar (hammasi uchrashi kerak), MXIK kodi boshi yoki shtrix-kod.
 * `productId` — shu tashkilotda shu MXIK yoki shtrix-kod bilan kartochka bor bo'lsa. `onlyWithoutProduct` — faqat kartochkasi yo'qlar.
 */
export async function searchDrugCatalog(q: Queryable, term: string, limit: number, onlyWithoutProduct = false): Promise<Record<string, unknown>[]> {
  // Markirovka kodi skanerlansa undagi GTIN bo'yicha qidiriladi.
  const raw = gtinFromScan(term) ?? term.trim();
  const digits = /^\d+$/.test(raw) ? raw : null;
  const gtin = digits && digits.length >= 8 && digits.length <= 14 ? digits.padStart(14, '0') : null;
  const words = digits ? [] : normalizeSearch(raw).split(' ').filter(Boolean).slice(0, 6);
  if (!digits && words.length === 0) return [];
  const params: unknown[] = [];
  let where: string;
  let order = '';
  if (digits) {
    params.push(`${digits}%`, gtin);
    where = '(c.mxik_code like $1 or ($2::text is not null and c.gtin = $2))';
  } else {
    // So'zlar normallashtirilgan: faqat [a-z0-9], LIKE maxsus belgilari bo'lmaydi.
    where = words.map((w) => { params.push(`%${w}%`); return `c.search like $${params.length}`; }).join(' and ');
    // Nomi so'rov bilan boshlanadiganlar birinchi (qidiruv ustuni savdo nomi bilan boshlanadi).
    params.push(`${words[0]!}%`);
    order = `(c.search like $${params.length}) desc, `;
  }
  params.push(limit);
  const productId = `coalesce(
      (select p.id from products p where p.mxik_code = c.mxik_code order by p.active desc, p.created_at limit 1),
      (select b.product_id from product_barcodes b where c.gtin is not null and b.gtin = c.gtin and b.active limit 1))`;
  return (
    await q.query(
      `select ${DRUG_CATALOG_COLUMNS}, ${productId} as "productId"
       from drug_catalog c
       where ${where}${onlyWithoutProduct ? ` and ${productId} is null` : ''}
       order by ${order}(c.reg_number is not null) desc, lower(c.name), c.mxik_code
       limit $${params.length}`,
      params,
    )
  ).rows;
}
