/**
 * Dorilar ma'lumotnomasining markazdagi nusxasi — prays-list qatorlarini dori (MXIK) bilan bog'lash uchun.
 *
 * Manba fayl tugunniki bilan bir xil (`apps/server/reference/drug-catalog.jsonl.gz`, docs/DORILAR-MALUMOTNOMASI.md).
 * Markazga faqat bog'lash uchun kerakli ustunlar olinadi. Jadval UPSERT bilan yangilanadi (to'liq o'chirib qayta yozilmaydi):
 * aks holda prays qatorlaridagi bog'lanishlar va operator tasdiqlagan bog'lanishlar yo'qolardi.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { type Db, type Queryable, json } from '@pos-med/db';
import { normalizeSearch } from '@pos-med/domain';

export const HUB_CATALOG_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'server', 'reference');

interface FileRow { mxik: string; name: string; maker: string; form: string; inn: string; gtin: string; pack: number | null; rx: string; annulled: boolean; regName: string; regInn: string; regMaker: string }

const orNull = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null);
const FORMAT = 'h1';

export async function loadHubCatalog(db: Db, dir: string = HUB_CATALOG_DIR): Promise<{ status: 'loaded' | 'current' | 'missing'; rows: number }> {
  const metaFile = join(dir, 'drug-catalog.meta.json');
  const dataFile = join(dir, 'drug-catalog.jsonl.gz');
  if (!existsSync(metaFile) || !existsSync(dataFile)) return { status: 'missing', rows: 0 };
  const meta = JSON.parse(readFileSync(metaFile, 'utf8')) as { version: string; rows: number };
  const stamp = `${meta.version}+${FORMAT}`;
  const current = (await db.query<{ value: string }>("select value from hub_meta where key = 'drug_catalog_version'")).rows[0]?.value;
  if (current === stamp) return { status: 'current', rows: meta.rows };
  const rows = gunzipSync(readFileSync(dataFile)).toString('utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as FileRow);
  if (rows.length !== meta.rows) throw new Error(`Dorilar ma'lumotnomasi fayli buzilgan: ${meta.rows} qator kutilgan, ${rows.length} ta o'qildi`);
  await db.tx(async (q) => {
    await q.query('create temporary table incoming (mxik_code text primary key) on commit drop');
    for (let i = 0; i < rows.length; i += 1000) {
      const batch = rows.slice(i, i + 1000).filter((r) => /^\d{17}$/.test(r.mxik)).map((r) => ({
        mxik_code: r.mxik, name: r.name.trim(), maker: orNull(r.maker), form: orNull(r.form), inn: orNull(r.inn),
        gtin: r.gtin && /^\d{14}$/.test(r.gtin) ? r.gtin : null, pack_size: r.pack ?? null, rx: orNull(r.rx), annulled: Boolean(r.annulled),
        search: normalizeSearch([r.name, r.regName, r.inn, r.regInn, r.maker, r.regMaker].filter(Boolean).join(' ')),
      }));
      // Shtrix-kod boshqa MXIK ga o'tgan bo'lsa unique indeks buzilmasligi uchun avval eski egasidan olinadi.
      await q.query(
        `update drug_catalog c set gtin = null from jsonb_to_recordset($1::jsonb) as x(mxik_code text, gtin text)
         where x.gtin is not null and c.gtin = x.gtin and c.mxik_code <> x.mxik_code`,
        [json(batch)],
      );
      await q.query(
        `insert into drug_catalog (mxik_code, name, maker, form, inn, gtin, pack_size, rx, annulled, search)
         select mxik_code, name, maker, form, inn, gtin, pack_size, rx, annulled, search
         from jsonb_to_recordset($1::jsonb) as x(mxik_code text, name text, maker text, form text, inn text, gtin text, pack_size integer, rx text, annulled boolean, search text)
         on conflict (mxik_code) do update set name = excluded.name, maker = excluded.maker, form = excluded.form, inn = excluded.inn, gtin = excluded.gtin,
           pack_size = excluded.pack_size, rx = excluded.rx, annulled = excluded.annulled, search = excluded.search`,
        [json(batch)],
      );
      await q.query('insert into incoming select mxik_code from jsonb_to_recordset($1::jsonb) as x(mxik_code text) on conflict do nothing', [json(batch)]);
    }
    // Ma'lumotnomadan chiqib ketgan MXIK lar (bog'lanishlar null bo'ladi / o'chadi — FK qoidalari).
    await q.query('delete from drug_catalog where mxik_code not in (select mxik_code from incoming)');
    await q.query(
      `insert into hub_meta (key, value) values ('drug_catalog_version', $1) on conflict (key) do update set value = excluded.value`,
      [stamp],
    );
  });
  return { status: 'loaded', rows: rows.length };
}

/**
 * Prays qatorlarini ma'lumotnomaga bog'lash (bitta prays bo'yicha, SQL bilan ommaviy):
 *  1) shtrix-kod (GTIN) → 2) fayldagi MXIK → 3) operator tasdiqlagan bog'lanish (distribyutor kodi) → 4) shu nom bo'yicha bog'lanish.
 * Nom bo'yicha taxmin AVTOMATIK bog'lanmaydi — u operatorga nomzod sifatida ko'rsatiladi (`candidates`).
 */
export async function matchPriceList(q: Queryable, priceListId: string): Promise<number> {
  await q.query(
    `update price_items p set match_mxik = c.mxik_code, match_method = 'gtin'
     from drug_catalog c where p.price_list_id = $1 and p.match_mxik is null and p.gtin is not null and c.gtin = p.gtin`,
    [priceListId],
  );
  await q.query(
    `update price_items p set match_mxik = p.mxik_code, match_method = 'mxik'
     where p.price_list_id = $1 and p.match_mxik is null and p.mxik_code is not null and exists (select 1 from drug_catalog c where c.mxik_code = p.mxik_code)`,
    [priceListId],
  );
  await q.query(
    `update price_items p set match_mxik = l.mxik_code, match_method = 'link'
     from price_links l where p.price_list_id = $1 and p.match_mxik is null and p.code is not null
       and l.distributor_id = p.distributor_id and l.match_key = 'code:' || p.code`,
    [priceListId],
  );
  await q.query(
    `update price_items p set match_mxik = l.mxik_code, match_method = 'link'
     from price_links l where p.price_list_id = $1 and p.match_mxik is null
       and l.distributor_id = p.distributor_id and l.match_key = 'name:' || p.search`,
    [priceListId],
  );
  const matched = (await q.query<{ n: number }>('select count(*)::int as n from price_items where price_list_id = $1 and match_mxik is not null', [priceListId])).rows[0]!.n;
  await q.query('update price_lists set matched = $2 where id = $1', [priceListId, matched]);
  return matched;
}

/** Bog'lanmagan prays qatori uchun ma'lumotnomadan nomzodlar: nomdagi so'zlar bo'yicha (birinchi so'z albatta). */
export async function catalogCandidates(q: Queryable, name: string, manufacturer: string | null, limit = 10): Promise<Record<string, unknown>[]> {
  const words = normalizeSearch(name).split(' ').filter((w) => w.length >= 2 && !/^\d+$/.test(w)).slice(0, 4);
  if (!words.length) return [];
  const maker = manufacturer ? normalizeSearch(manufacturer).split(' ').find((w) => w.length >= 3) ?? null : null;
  const numbers = normalizeSearch(name).split(' ').filter((w) => /^\d+$/.test(w)).slice(0, 3);
  const params: unknown[] = [`%${words[0]}%`];
  const score: string[] = [];
  for (const w of [...words.slice(1), ...numbers]) {
    params.push(`%${w}%`);
    score.push(`(c.search like $${params.length})::int`);
  }
  if (maker) {
    params.push(`%${maker}%`);
    score.push(`(c.search like $${params.length})::int * 2`);
  }
  params.push(limit);
  return (
    await q.query(
      `select c.mxik_code as "mxikCode", c.name, c.maker, c.form, c.inn, c.gtin, c.pack_size as "packSize", c.annulled,
              (${score.length ? score.join(' + ') : '0'}) as score
       from drug_catalog c where c.search like $1
       order by score desc, length(c.name), c.name limit $${params.length}`,
      params,
    )
  ).rows;
}
