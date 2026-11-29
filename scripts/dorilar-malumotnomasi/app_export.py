"""Dastur (POS_Med) uchun dorilar ma'lumotnomasi fayli: v2 bazadan faqat kerakli ustunlar.
Hosil qilingan qiymatlar (birlik, qadoqdagi son, MNN/ATX) faqat qat'iy andozaga tushganda to'ldiriladi, aks holda bo'sh."""
import sys, re, json, gzip, hashlib
import pandas as pd
SRC, OUT = sys.argv[1], sys.argv[2]
d = pd.read_csv(f'{SRC}/dorilar_bazasi.csv', dtype=str, keep_default_na=False)

def gtin14(g, chk):
    return g.zfill(14) if g and chk == 'togri' else ''
def trade(b):
    b = re.sub(r'^\d{14}-', '', b)
    return re.split(r'\s*\(', b, maxsplit=1)[0].strip() or b.strip()
def maker(b):
    m = re.search(r'\((.*)\)\s*$', re.sub(r'^\d{14}-', '', b))
    return m[1].strip() if m else ''
def inn_atc(sub):
    m = re.fullmatch(r'\d{11}-(.*?)\s*-\s*([A-Za-z]\d{2}[A-Za-z0-9]{0,5})', sub.strip())
    if m: return m[1].strip(), m[2].upper()
    m = re.fullmatch(r'\d{11}-(.*)', sub.strip())
    return (m[1].strip() if m else ''), ''
UNITS = {'таблетка': 'tabletka', 'флакон': 'flakon', 'ампула': 'ampula', 'капсула': 'kapsula', 'туба': 'tuba', 'пакетча': 'paketcha',
         'пачка': 'pachka', 'пакет': 'paket', 'шамча': 'shamcha', 'шприц': 'shprits', 'юнидоз': 'yunidoz', 'пастила': 'pastila',
         'саше': 'sashe', 'картридж': 'kartrij', 'тюбик': 'tyubik', 'пакетик': 'paketcha', 'қадоқ': 'qadoq', 'банка': 'banka',
         'бутилка': 'butilka', 'контейнер': 'konteyner', 'драже': 'draje', 'доза': 'doza', 'баллон': 'ballon', 'пластир': 'plastir',
         'тюбик-томизғич': 'tyubik-tomizgich', 'шприц-ручка': 'shprits-ruchka', 'стик': 'stik', 'пипетка': 'pipetka'}
def unit(u):
    m = re.search(r'дона \(([^ ()]+)', u)
    return UNITS.get(m[1].lower(), '') if m else ''
def clean_inn(x):
    # reyestrdagi "MNN tasdiqlanmagan" yozuvi ma'lumot emas
    return '' if re.match(r'\s*отсутствует', x, re.I) else x
P2 = re.compile(r'қадоқ \* (\d+) (?:блистер|флакон|банка|контейнер|туба|пакет|пенал|стрип) [(*] (\d+) дона \(')
P1 = re.compile(r'қадоқ \* (\d+) дона \(')
P0 = re.compile(r'дона \(')
def pack(q):
    q = q.strip()
    m = P2.match(q)
    if m: return int(m[1]) * int(m[2])
    m = P1.match(q)
    if m: return int(m[1])
    if P0.match(q): return 1
    return None
RX = {'По рецепту': 'rx', 'Без рецепта': 'otc'}
def iso(s):
    m = re.fullmatch(r'(\d\d)\.(\d\d)\.(\d{4})', s or '')
    return f'{m[3]}-{m[2]}-{m[1]}' if m else ''

rows = []
for r in d.to_dict('records'):
    linked = r['boglanish'] != 'reestr_bilan_boglanmagan'
    inn_c, atc_c = inn_atc(r['subpozitsiya'])
    ps = pack(r['qadoqlar'])
    # atributdagi "№28" bilan solishtirish: farq qilsa ishonchsiz -> bo'sh
    m = re.search(r'№\s*(\d+)', r['atribut'])
    if ps is not None and m and int(m[1]) != ps: ps = None
    if ps is not None and not (1 <= ps <= 100000): ps = None
    rows.append({
        'mxik': r['mxik_kodi'],
        'name': trade(r['brend']),
        'maker': maker(r['brend']),
        'form': r['atribut'],
        'inn': inn_c, 'atc': atc_c,
        'cls': r['sinf'][:5],
        'gtin': gtin14(r['shtrix_kod'], r['shtrix_kod_tekshiruv']),
        'unit': unit(r['olchov_birligi']) or unit(r['qadoqlar']),
        'pack': ps,
        'packText': r['qadoqlar'],
        'benefit': r['imtiyoz_id'],
        # Davlat reyestri (faqat tasdiqlangan bog'lanish)
        'reg': r['reg_raqami'] if linked else '',
        'regCheck': {'aniq': 'ok', 'aniq_bir_nechta_guvohnoma': 'ok', 'tekshirish_kerak_ishlab_chiqaruvchi': 'maker'}.get(r['boglanish'], ''),
        'regName': r['reestr_savdo_nomi'] if linked else '',
        'regInn': clean_inn(r['reestr_mnn']) if linked else '',
        'regAtc': r['reestr_atx'] if linked else '',
        'regDosage': r['reestr_doza'] if linked else '',
        'regMaker': r['reestr_ishlab_chiqaruvchi'] if linked else '',
        'regCountry': r['reestr_mamlakat'] if linked else '',
        'rx': RX.get(r['reestr_retsept'], '') if linked else '',
        'regUntil': iso(r['reestr_amal_muddati']) if linked else '',
        'annulled': r['reestr_bekor_qilingan'] == 'ha',
    })
assert len(rows) == 42796 and len({x['mxik'] for x in rows}) == 42796
assert all(re.fullmatch(r'\d{17}', x['mxik']) for x in rows)
g = [x['gtin'] for x in rows if x['gtin']]
assert len(g) == len(set(g)) and all(re.fullmatch(r'\d{14}', x) for x in g)
assert all(x['name'] for x in rows)
body = '\n'.join(json.dumps(x, ensure_ascii=False, separators=(',', ':')) for x in rows) + '\n'
ver = '2026-11-29.v2-' + hashlib.sha256(body.encode()).hexdigest()[:12]
meta = {'version': ver, 'rows': len(rows), 'sources': {'catalog': 'tasnif.soliq.uz 030 guruhi (classifier.xlsx, 2026-11-29)', 'registry': 'Davlat reyestri N30 (2026-10-22)'}}
with gzip.GzipFile(f'{OUT}/drug-catalog.jsonl.gz', 'wb', mtime=0) as f: f.write(body.encode())
json.dump(meta, open(f'{OUT}/drug-catalog.meta.json', 'w'), ensure_ascii=False, indent=1)
pd.DataFrame(rows).to_csv(f'{OUT}/dastur_uchun_malumotnoma.csv', index=False, encoding='utf-8-sig')
df = pd.DataFrame(rows)
print(meta)
print({c: int((df[c].astype(str) != '').sum()) for c in df.columns})
print('pack filled', int(df['pack'].notna().sum()), 'rx', df.rx.value_counts().to_dict(), 'annulled', int(df.annulled.sum()), 'regCheck', df.regCheck.value_counts().to_dict())
print(df.sample(5, random_state=7).T.to_string())
