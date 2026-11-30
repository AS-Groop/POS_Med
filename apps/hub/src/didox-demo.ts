/**
 * Didox NAMOYISH rejimi: markaziy server ichidagi soxta Didox.
 *
 * Hamkorlik tokeni hali yo'q paytda butun oqimni (kirish, hisob-fakturalar ro'yxati, ko'rish, PDF, kirim, qabul qilish va rad etish)
 * ko'rsatish uchun. Hech qanday tashqi so'rov yuborilmaydi: `didoxRequest` shu funksiyani `fetch` o'rnida chaqiradi.
 * Imzo va parol TEKSHIRILMAYDI va SAQLANMAYDI. Ma'lumot xotirada — markaz qayta ishga tushsa namunalar boshlang'ich holatga qaytadi.
 * Har bir hujjat raqami "NAMOYISH-" bilan boshlanadi va PDF da "HAQIQIY HUJJAT EMAS" deb yoziladi.
 *
 * Yo'llar va javob shakllari soxta Didox testidagi (test/didox.test.ts) bilan bir xil — rasmiy hujjat namunalari bo'yicha.
 * Tovarlar namoyish tugunidagi (apps/server/src/seed.ts) MXIK, qadoq kodi va shtrix-kodlarga mos: kirimda avtomatik bog'lanadi.
 */
import { randomBytes } from 'node:crypto';

/** 13 xonali asosga GS1 nazorat raqamini qo'shadi (namoyish tugunidagi `gtin14` bilan bir xil). */
function gtin14(base13: string): string {
  const digits = base13.split('').map(Number).reverse();
  const total = digits.reduce((a, d, i) => a + d * (i % 2 === 0 ? 3 : 1), 0);
  return base13 + String((10 - (total % 10)) % 10);
}

/** Namoyish tugunidagi tovar: indeks (seed.ts dagi PRODUCTS tartibi), nomi, baza narxi (so'm, 1 qadoq). */
const ITEMS: Record<number, { name: string; base: number; rx: boolean }> = {
  0: { name: 'Amoksiklav 625 mg №14', base: 62000, rx: true },
  1: { name: 'Amoksitsillin 500 mg №20', base: 14000, rx: true },
  9: { name: 'Enalapril 10 mg №20', base: 7500, rx: true },
  23: { name: 'Paratsetamol 500 mg №10', base: 2500, rx: false },
  25: { name: 'Ibuprofen 400 mg №20', base: 9000, rx: false },
  29: { name: 'No-shpa 40 mg №24', base: 21000, rx: false },
  31: { name: 'Omeprazol 20 mg №30', base: 13500, rx: false },
  33: { name: 'Smekta 3 g №10', base: 24000, rx: false },
  36: { name: 'Loratadin 10 mg №10', base: 4200, rx: false },
};

const fmt = (tiyin: number) => `${Math.trunc(tiyin / 100)}.${String(Math.abs(tiyin % 100)).padStart(2, '0')}`;

function line(ord: number, idx: number, packs: number, series: string) {
  const item = ITEMS[idx]!;
  const base = item.base * 100;
  const profitBp = 1500; // 15 %
  const unit = Math.round((base * (10_000 + profitBp)) / 10_000);
  const sum = unit * packs;
  const vat = Math.round((sum * 1200) / 10_000);
  return {
    OrdNo: ord, Serial: series, BaseSumma: fmt(base), ProfitRate: '15.00', DispenseType: item.rx ? 1 : 2,
    Name: `${item.name} (namoyish)`, CatalogCode: `0300400${String(idx + 1).padStart(4, '0')}000000`, CatalogName: item.name, Marks: null,
    Barcode: gtin14(`047800010${String(idx + 1).padStart(4, '0')}`).slice(1), PackageCode: String(1500000 + idx), PackageName: 'qadoq',
    Count: packs, Summa: fmt(unit), DeliverySum: fmt(sum), VatRate: '12', VatSum: fmt(vat), ExciseRate: 0, ExciseSum: 0,
    DeliverySumWithVat: fmt(sum + vat), WithoutVat: false, Origin: 2,
  };
}

const SELLERS: Record<string, string> = {
  '300000002': 'Namuna Farm Savdo MChJ',
  '300000003': 'Sinov Pharm Distribyutsiya MChJ',
  '300000004': 'Misol Healthcare Trade MChJ',
  '300000005': "Namuna Med Ta'minot MChJ",
};

interface DemoDoc { id: string; doctype: string; status: number; updated: number; date: string; sellerTin: string; json: Record<string, unknown> }

const dayIso = (offset: number) => new Date(Date.now() + 5 * 3_600_000 + offset * 86_400_000).toISOString().slice(0, 10);

function sampleDocs(buyerTin: string): DemoDoc[] {
  let n = 0;
  const id = () => `DE${buyerTin.padStart(14, '0')}${String((n += 1)).padStart(16, '0')}`;
  const invoice = (no: string, date: string, sellerTin: string, products: unknown[], medical = true) => ({
    Version: 1, WaybillLocalIds: [], HasMarking: false, HasRent: false, FacturaRentDoc: null, FacturaType: 0,
    ProductList: { HasMedical: medical, HasCommittent: false, HasLgota: false, Tin: sellerTin, HasExcise: false, HasVat: true, Products: products },
    FacturaDoc: { FacturaNo: no, FacturaDate: date }, ContractDoc: { ContractNo: 'NAMOYISH-SH-1', ContractDate: '2026-01-10' },
    SellerTin: sellerTin, Seller: { Name: SELLERS[sellerTin] ?? 'Namoyish yetkazib beruvchi' },
    BuyerTin: buyerTin, Buyer: { Name: 'Namoyish dorixonasi' },
  });
  const docs: DemoDoc[] = [];
  const add = (doctype: string, status: number, offset: number, sellerTin: string, json: Record<string, unknown>) => {
    docs.push({ id: id(), doctype, status, updated: 1_000 + docs.length, date: dayIso(offset), sellerTin, json });
  };
  add('008', 2, -1, '300000003', invoice('NAMOYISH-001', dayIso(-1), '300000003', [line(1, 23, 20, 'D2301'), line(2, 25, 10, 'D2501'), line(3, 36, 15, 'D3601')]));
  add('008', 2, -2, '300000002', invoice('NAMOYISH-002', dayIso(-2), '300000002', [line(1, 0, 5, 'D0001'), line(2, 9, 8, 'D0901'), line(3, 31, 6, 'D3101')]));
  add('008', 3, -6, '300000004', invoice('NAMOYISH-003', dayIso(-6), '300000004', [line(1, 29, 10, 'D2901'), line(2, 33, 8, 'D3301')]));
  add('008', 4, -9, '300000003', invoice('NAMOYISH-004', dayIso(-9), '300000003', [line(1, 1, 10, 'D0101')]));
  add('002', 2, 0, '300000005', invoice('NAMOYISH-005', dayIso(0), '300000005', [{
    OrdNo: 1, Name: 'Dori vositalarini yetkazib berish xizmati (namoyish)', CatalogCode: '10112006001000000', CatalogName: 'Yetkazib berish xizmati',
    PackageCode: '1209782', PackageName: 'xizmat', Barcode: '', Marks: null, Count: 1, Summa: '150000.00', DeliverySum: '150000.00', VatRate: '12',
    VatSum: '18000.00', DeliverySumWithVat: '168000.00', WithoutVat: false, Origin: 4,
  }], false));
  // TTN — ro'yxatda bor, lekin kirim sifatida olinmaydi (tugun uni o'tkazib yuboradi).
  add('041', 2, -1, '300000003', {});
  return docs;
}

/** Faqat lotin harflari bilan oddiy bir sahifali PDF ("HAQIQIY HUJJAT EMAS"). */
function demoPdf(lines: string[]): Buffer {
  const esc = (s: string) => s.normalize('NFKD').replace(/[^\x20-\x7e]/g, '').replace(/[\\()]/g, (c) => `\\${c}`);
  const content = ['BT /F1 18 Tf 50 790 Td (NAMOYISH - HAQIQIY HUJJAT EMAS) Tj ET', ...lines.map((l, i) => `BT /F1 11 Tf 50 ${750 - i * 18} Td (${esc(l)}) Tj ET`)].join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(Buffer.byteLength(out));
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const b64 = (s: string) => Buffer.from(s).toString('base64');

/** Namoyish Didox: `fetch` bilan bir xil imzo. Holat xotirada, STIR bo'yicha alohida. */
export function createDemoDidox(): typeof fetch {
  const tokens = new Map<string, { tin: string; person: boolean }>();
  const byTin = new Map<string, Map<string, DemoDoc>>();
  const docsOf = (tin: string) => {
    let docs = byTin.get(tin);
    if (!docs) {
      docs = new Map(sampleDocs(tin).map((d) => [d.id, d]));
      byTin.set(tin, docs);
    }
    return docs;
  };
  const issue = (tin: string, person: boolean) => {
    const token = `demo-${randomBytes(12).toString('hex')}`;
    tokens.set(token, { tin, person });
    return token;
  };

  return async (input, init) => {
    const url = new URL(String(input));
    const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, any>) : {};
    const method = init?.method ?? 'GET';
    const p = url.pathname;
    let m: RegExpMatchArray | null;

    // Imzo tekshirilmaydi: namoyish.
    if (p === '/v1/dsvs/timestamp') return reply(200, { timeStampTokenB64: b64(`NAMOYISH-VAQT-BELGISI:${String(body.pkcs7 ?? '').slice(0, 24)}`), success: true });
    if ((m = p.match(/^\/v1\/auth\/(\d+)\/(token|password)\/(ru|uz)$/))) return reply(200, { token: issue(m[1]!, m[1]!.length === 14), related_companies: null });

    const user = tokens.get(headers['user-key'] ?? '');
    if (!user) return reply(401, headers['user-key'] ? 'Unauthorized. Invalid user key' : 'Unauthorized. No user key passed');
    if ((m = p.match(/^\/v1\/auth\/company\/(\d+)\/login\/(ru|uz)$/))) return reply(200, { token: issue(m[1]!, false) });
    if (user.person) return reply(403, 'Kompaniyaga kirilmagan');
    const docs = docsOf(user.tin);

    if (p === '/v2/documents') {
      const types = (url.searchParams.get('doctype') ?? '').split(',').filter(Boolean);
      const limit = Number(url.searchParams.get('limit') ?? 20);
      const page = Number(url.searchParams.get('page') ?? 1);
      const from = url.searchParams.get('dateFromCreated');
      const to = url.searchParams.get('dateToCreated');
      // Haqiqiy Didox doctype filtrini qo'llaydi; namoyishda TTN ham ko'rsatiladi — tugun uni o'zi o'tkazib yuborishi ko'rinsin.
      const all = [...docs.values()].filter((d) => (!types.length || types.includes(d.doctype) || d.doctype === '041') && (!from || d.date >= from) && (!to || d.date <= to));
      const data = all.slice((page - 1) * limit, page * limit).map((d) => ({
        doc_id: d.id, name: (d.json.FacturaDoc as { FacturaNo?: string } | undefined)?.FacturaNo ?? `NAMOYISH-TTN-${d.id.slice(-3)}`, doc_date: d.date, doc_status: d.status,
        doctype: d.doctype, owner: 0, partnerTin: d.sellerTin, partnerCompany: SELLERS[d.sellerTin] ?? '', updated_unix: d.updated,
      }));
      return reply(200, { data, total: all.length, next_page_url: null, source: 'namoyish' });
    }
    const doc = (id: string) => docs.get(id);
    if ((m = p.match(/^\/v1\/documents\/([0-9A-F]{32})$/)) && method === 'GET') {
      const d = doc(m[1]!);
      if (!d) return reply(404, 'Not found');
      return reply(200, { data: { json: d.json, document: { doc_id: d.id, doc_status: d.status, doctype: d.doctype }, toSign: b64(`NAMOYISH-YETKAZIB-BERUVCHI-IMZOSI-${d.id}`), relatedDocuments: [] } });
    }
    if ((m = p.match(/^\/v1\/documents\/([0-9A-F]{32})\/documentBase64$/))) {
      const d = doc(m[1]!);
      return d ? reply(200, { data: b64(JSON.stringify(d.json)) }) : reply(404, 'Not found');
    }
    if ((m = p.match(/^\/v1\/documents\/([0-9A-F]{32})\/tosign$/))) return reply(200, { data: { action: body.action, Notes: body.comment ?? '', DocumentId: m[1], Namoyish: true } });
    if (p === '/v1/dsvs/signature/join') return reply(200, { pkcs7B64: b64(`NAMOYISH-BIRLASHTIRILGAN-IMZO:${String(body.signature2 ?? '').slice(0, 24)}`) });
    if ((m = p.match(/^\/v1\/documents\/([0-9A-F]{32})\/(sign|reject)$/))) {
      const d = doc(m[1]!);
      if (!d) return reply(404, 'Not found');
      if (d.status !== 2) return reply(422, 'Hujjat imzo kutmayapti');
      d.status = m[2] === 'sign' ? 3 : 4;
      d.updated += 1;
      return reply(200, { data: true });
    }
    if ((m = p.match(/^\/v1\/documents\/view\/([0-9A-F]{32})\/pdf\/(ru|uz)$/))) {
      const d = doc(m[1]!);
      if (!d) return reply(404, 'Not found');
      const f = d.json as { FacturaDoc?: { FacturaNo?: string; FacturaDate?: string }; Seller?: { Name?: string }; ProductList?: { Products?: { Name: string; Count: number; DeliverySumWithVat: string }[] } };
      const pdf = demoPdf([
        `Hisob-faktura ${f.FacturaDoc?.FacturaNo ?? ''} (${f.FacturaDoc?.FacturaDate ?? ''})`,
        `Yetkazib beruvchi: ${f.Seller?.Name ?? ''} (STIR ${d.sellerTin})`,
        `Xaridor STIR: ${user.tin}`,
        `Didox holati: ${d.status}`,
        '',
        ...(f.ProductList?.Products ?? []).map((x, i) => `${i + 1}. ${x.Name} - ${x.Count} x  jami ${x.DeliverySumWithVat} so'm (QQS bilan)`),
        '',
        'Bu hujjat POS_Med namoyish rejimida yaratilgan. Didox ga hech narsa yuborilmagan.',
      ]);
      return new Response(new Uint8Array(pdf), { status: 200, headers: { 'content-type': 'application/pdf' } });
    }
    return reply(404, 'Not found');
  };
}
