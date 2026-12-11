/**
 * Yo'l × rol jadvali: har bir API yo'liga har bir rol bilan haqiqiy so'rov yuboriladi va javobdan huquq aniqlanadi.
 * `roles.test.ts` shu jadvalni tekshiradi, `scripts/rollar-jadvali.mts` undan docs/XAVFSIZLIK-ROLLAR.md ni yozadi.
 * Yo'llar Fastify ning `onRoute` hodisasidan olinadi — yangi yo'l qo'lda ro'yxatga yozilmaydi.
 */
import { ROLES } from '@pos-med/domain';
import { buildHub, migrateHub } from '../../hub/src/app.ts';
import { buildApp } from '../src/app.ts';
import { createPgliteDb, migrate } from '../src/db.ts';

/** `yes` — huquq bor; `no` — 403; `open` — kirishsiz; `device` — faqat kassa yoki tugun tokeni bilan. */
export type Access = 'yes' | 'no' | 'open' | 'device';
export interface RouteAccess {
  method: string;
  url: string;
  /** Tokensiz so'rov holati. */
  anonymous: number;
  roles: Record<string, Access>;
}

/** Kirishsiz ochiq yo'llar va ularning o'z himoyasi. Bu yerda yo'q har qanday yo'l tokensiz 401 qaytarishi shart. */
export const OPEN_ROUTES = {
  tugun: {
    'GET /health': 'holat (versiyasiz)',
    'POST /setup': "kalit yoki faqat shu kompyuterdan; IP bo'yicha cheklov",
    'POST /auth/login': "IP bo'yicha cheklov, hisob bloki",
    'POST /pos/activate': "bir martalik kod, IP bo'yicha cheklov",
  },
  markaz: {
    'GET /health': 'holat (versiyasiz)',
    'POST /setup': "kalit yoki faqat shu kompyuterdan; IP bo'yicha cheklov",
    'POST /auth/login': "IP bo'yicha cheklov, hisob bloki",
    'POST /node/enroll': "bir martalik kod, IP bo'yicha cheklov",
    'POST /telegram/webhook': "Telegram maxfiy sarlavhasi bilan",
  },
} as const;

export const HUB_ROLES = ['admin', 'billing', 'support'] as const;
export type Target = keyof typeof OPEN_ROUTES;
export const TARGET_ROLES: Record<Target, readonly string[]> = { tugun: ROLES, markaz: HUB_ROLES };

const CONFIG = { jwtSecret: 'test-secret-test-secret-test-secret-1234', secretsKey: 'a'.repeat(64), tokenTtlSeconds: 3600, corsOrigins: [] };
const PASSWORD = 'Tekshiruv-7788';
const noNetwork: typeof fetch = async () => {
  throw new Error('tarmoq yo\'q');
};
const PARAMS: Record<string, string> = { tin: '301234567', table: 'products', op: 'sinov' };
const concrete = (url: string) => url.replace(/:(\w+)/g, (_, name: string) => PARAMS[name] ?? '00000000-0000-4000-8000-000000000000');

export async function accessMatrix(target: Target): Promise<RouteAccess[]> {
  const found = new Set<string>();
  const onRoute = (method: string, url: string) => {
    if (method !== 'HEAD' && method !== 'OPTIONS') found.add(`${method} ${url}`);
  };
  const db = await createPgliteDb();
  let http;
  if (target === 'tugun') {
    await migrate(db);
    http = (await buildApp(db, { ...CONFIG, onRoute, hubFetch: noNetwork, aslFetch: noNetwork })).http;
  } else {
    await migrateHub(db);
    http = (await buildHub(db, { ...CONFIG, onRoute, didoxFetch: noNetwork, telegramFetch: noNetwork })).http;
  }
  try {
    let n = 0;
    const send = async (method: string, url: string, token?: string, payload?: object) => {
      // Har so'rov alohida manzildan: jadval huquqni tekshiradi, urinishlar cheklovini emas.
      n += 1;
      const res = await http.inject({
        method: method as 'GET', url: concrete(url), remoteAddress: url === '/setup' ? '127.0.0.1' : `10.${n >> 8}.${n & 255}.1`,
        headers: token ? { authorization: `Bearer ${token}` } : {}, ...(method === 'GET' ? {} : { payload: payload ?? {} }),
      });
      return { status: res.statusCode, body: res.body };
    };
    const must = async (method: string, url: string, token: string | undefined, payload: object) => {
      const r = await send(method, url, token, payload);
      if (r.status !== 200) throw new Error(`${method} ${url} → ${r.status}: ${r.body}`);
      return JSON.parse(r.body) as { token: string };
    };

    const [first, ...others] = TARGET_ROLES[target] as [string, ...string[]];
    if (target === 'tugun') await must('POST', '/setup', undefined, { orgName: 'Shifo', tin: '301234567', branchName: 'F', branchAddress: 'Toshkent', ownerLogin: `r-${first}`, ownerName: 'Egasi', ownerPassword: PASSWORD });
    else await must('POST', '/setup', undefined, { login: `r-${first}`, fullName: 'Administrator', password: PASSWORD });
    const tokens: Record<string, string> = { [first]: (await must('POST', '/auth/login', undefined, { login: `r-${first}`, password: PASSWORD })).token };
    for (const role of others) {
      await must('POST', target === 'tugun' ? '/users' : '/operators', tokens[first], { login: `r-${role}`, fullName: role, password: PASSWORD, role });
      tokens[role] = (await must('POST', '/auth/login', undefined, { login: `r-${role}`, password: PASSWORD })).token;
    }

    const rows: RouteAccess[] = [];
    // «Chiqish» sessiyani yopadi, shuning uchun u oxirida sinaladi.
    const routes = [...found].sort((a, b) => Number(a.endsWith('/auth/logout')) - Number(b.endsWith('/auth/logout')));
    for (const route of routes) {
      const [method, url] = route.split(' ') as [string, string];
      const anonymous = (await send(method, url)).status;
      const roles: Record<string, Access> = {};
      for (const role of TARGET_ROLES[target]) {
        if (route in OPEN_ROUTES[target]) {
          roles[role] = 'open';
          continue;
        }
        const { status } = await send(method, url, tokens[role]);
        roles[role] = status === 401 ? 'device' : status === 403 ? 'no' : 'yes';
      }
      rows.push({ method, url, anonymous, roles });
    }
    return rows.sort((a, b) => a.url.localeCompare(b.url, 'en') || a.method.localeCompare(b.method, 'en'));
  } finally {
    await http.close();
    await db.close();
  }
}

const SIGN: Record<Access, string> = { yes: '✓', no: '—', open: 'ochiq', device: 'qurilma' };
const TITLES: Record<Target, string> = { tugun: 'Dorixona tuguni (`apps/server`)', markaz: 'Markaziy server (`apps/hub`)' };

export function renderMatrix(matrix: Record<Target, RouteAccess[]>): string {
  const parts = [
    "# Yo'llar va rollar jadvali",
    '',
    '> Bu fayl avtomatik yaratiladi: `npx tsx scripts/rollar-jadvali.mts`. Qo\'lda tahrirlanmaydi — `apps/server/test/roles.test.ts` uni har safar',
    '> haqiqiy javoblar bilan solishtiradi, shuning uchun yangi yo\'l yoki o\'zgargan huquq jadval yangilanmasa testdan o\'tmaydi (docs/XAVFSIZLIK.md, X3).',
    '',
    '`✓` — huquq bor; `—` — 403; `ochiq` — kirishsiz ishlaydi (o\'z himoyasi pastda); `qurilma` — foydalanuvchi tokeni o\'tmaydi (401), faqat kassa',
    '(`Register`) yoki tugun (`Node`) tokeni. `ochiq` dan boshqa har bir yo\'l tokensiz 401 qaytaradi. Filial cheklovi (`assertBranch`) jadvalga kirmaydi.',
  ];
  for (const target of Object.keys(TITLES) as Target[]) {
    const roles = TARGET_ROLES[target];
    parts.push('', `## ${TITLES[target]}`, '', `| Yo'l | ${roles.join(' | ')} |`, `|---|${roles.map(() => '---').join('|')}|`);
    for (const r of matrix[target]) parts.push(`| \`${r.method} ${r.url}\` | ${roles.map((role) => SIGN[r.roles[role]!]).join(' | ')} |`);
    parts.push('', 'Ochiq yo\'llarning himoyasi:', '', ...Object.entries(OPEN_ROUTES[target]).map(([route, why]) => `- \`${route}\` — ${why}`));
  }
  return `${parts.join('\n')}\n`;
}
