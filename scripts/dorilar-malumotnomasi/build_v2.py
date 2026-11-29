"""POS_Med dorilar bazasi v2 (v1 + harf shakli bo'yicha kanonik nom tekshiruvi + dastur uchun fayl): Milliy katalog (classifier.xlsx, 030) + Davlat reyestri N30 (22.10.2026).
Kalit: tasnif.soliq.uz /mxik/search/dv-cert-number (ro'yxat raqami -> MXIK) + savdo nomi tekshiruvi.
"""
import sys, re, json, hashlib
sys.path.insert(0, '.')
import pandas as pd
from norm import name_match, canon_match, brand_name, sk, lat
import difflib
STOP=set('LTD LLC MCHJ OOO AO OAO ZAO PVT PRIVATE LIMITED INC GMBH SA SPA CO KG AG PHARMA PHARMACEUTICALS PHARMACEUTICAL FARM FARMA LABORATORIES IKS QK MAS ULIYATI CHEKLANGAN JAMIYAT XK INDUSTRIES MEDICAL OF THE AND'.split())
def _mt(s): return {t for t in lat(s).split() if len(t)>=3 and t not in STOP}
def man_ok(brend, ich, eg):
    m=re.search(r'\((.*)',str(brend)); x=_mt(m[1] if m else '')
    if not x: return 'katalogda_korsatilmagan'
    y=_mt(str(ich)+' '+str(eg))
    if x&y: return 'ha'
    return 'ha' if max((difflib.SequenceMatcher(None,p,q).ratio() for p in x for q in y),default=0)>=0.8 else 'yoq'

OUT = sys.argv[1]
C = pd.read_pickle('cls.pkl').reset_index(drop=True)
C = C.rename(columns={'qatiy_olchov_guruhi': 'olchov_birligi', 'qatiy_olchov_birligi': 'olchov_guruhi',
                      'qatiy_qadoqlar': 'qadoqlar'})
for c in C.columns:
    C[c] = C[c].map(lambda x: x.strip() if isinstance(x, str) else x)
R = pd.read_pickle('reg.pkl')
for c in R.columns:
    R[c] = R[c].map(lambda x: re.sub(r'\s+', ' ', x).strip() if isinstance(x, str) else x)
L = json.load(open('cert2mxik.json'))
ann = pd.read_excel('n30/x/N30-22.10.2026/6. Аннул.лек.срва .xls', header=None, dtype=str).iloc[2:, 8].dropna().str.strip()
ANN = set(ann)

def gtin_ok(g):
    if not isinstance(g, str) or not g.isdigit() or len(g) not in (8, 12, 13, 14): return False
    s = sum(int(c) * (3 if i % 2 == 0 else 1) for i, c in enumerate(reversed(g[:-1])))
    return (10 - s % 10) % 10 == int(g[-1])

def norm_reg(r):
    m = re.fullmatch(r'(DV/[XM])/?\s*(\d{5})/(\d{2})/(\d{2,4})', r)
    return f'{m[1]} {m[2]}/{m[3]}/{m[4][-2:]}' if m else None

Cidx = C.set_index('mxik')
links = []
for reg in R.index:
    cands = L.get(reg, [])
    src = 'raqam_aynan'
    if not cands:
        nr = norm_reg(reg)
        if nr and nr != reg and L.get(nr):
            cands, src = L[nr], 'raqam_normallashtirilgan'
    for m in dict.fromkeys(cands):
        if m not in Cidx.index:
            links.append(dict(reg=reg, mxik=m, kalit_manba=src, nom_mosligi='mxik_classifierda_yoq', nom_ball=0.0, nom_usul='', atx_mos=0)); continue
        k, sc = name_match(R.at[reg, 'savdo_nomi'], Cidx.at[m, 'brend'])
        if k is None:
            k2, sc2 = name_match(R.at[reg, 'savdo_nomi'], str(Cidx.at[m, 'mxik_nomi']).split(':', 1)[-1])
            if k2 == 'strict': k, sc = k2, sc2
        usul = 'translit' if k == 'strict' else ''
        if k != 'strict' and canon_match(R.at[reg, 'savdo_nomi'], Cidx.at[m, 'brend']):
            # faqat harf shakli (lotin/kirill egizak harflar) yoki (R)/TM belgisi bilan farq qiladi -> aynan bir nom
            k, usul = 'strict', 'kanonik_harf'
        atx = str(R.at[reg, 'atx']).strip().upper()
        ctext = ' '.join(str(Cidx.at[m, c]) for c in ('subpozitsiya', 'pozitsiya', 'mxik_nomi')).upper()
        links.append(dict(reg=reg, mxik=m, kalit_manba=src, nom_mosligi={'strict': 'aniq', 'fuzzy': 'oxshash'}.get(k, 'mos_emas'),
                          nom_ball=sc, nom_usul=usul, atx_mos=int(len(atx) >= 5 and atx[:7] in ctext)))
Lk = pd.DataFrame(links)
Lk['ishlab_chiqaruvchi_mos'] = [man_ok(Cidx.at[m,'brend'], R.at[r,'ishlab_chiqaruvchi'], R.at[r,'egasi']) if m in Cidx.index else '' for r,m in zip(Lk.reg,Lk.mxik)]
acc = Lk[Lk.nom_mosligi == 'aniq']

# primary cert per MXIK: if several accepted certs -> latest berilgan_sana, then reg string
R['_dt'] = pd.to_datetime(R.berilgan_sana, format='%d.%m.%Y', errors='coerce')
acc = acc.assign(_dt=acc.reg.map(R._dt), _mo=(acc.ishlab_chiqaruvchi_mos=='yoq').astype(int)).sort_values(['mxik', '_mo', '_dt', 'reg'], ascending=[True, True, False, True])
prim = acc.drop_duplicates('mxik').set_index('mxik')
others = acc.groupby('mxik').reg.apply(lambda s: '; '.join(sorted(set(s))) if s.nunique() > 1 else '')

RCOLS = ['savdo_nomi', 'mnn', 'atx', 'doza', 'tur', 'farm_guruh', 'ishlab_chiqaruvchi', 'mamlakat', 'egasi',
         'substansiya', 'retsept', 'qadoqlar', 'berilgan_sana', 'amal_muddati', 'muddatsiz', 'oxirgi_sana']
db = C.copy()
db.insert(0, 'katalog_tartib', range(1, len(db) + 1))
db['shtrix_kod_tekshiruv'] = db.shtrix_kod.map(lambda g: '' if pd.isna(g) else ('togri' if gtin_ok(g) else 'nazorat_raqami_xato'))
db['reg_raqami'] = db.mxik.map(prim.reg)
db['boglanish'] = db.mxik.map(lambda m: '' if m not in prim.index else ('tekshirish_kerak_ishlab_chiqaruvchi' if prim.at[m,'ishlab_chiqaruvchi_mos']=='yoq' else ('aniq_bir_nechta_guvohnoma' if others.get(m) else 'aniq')))
db['ishlab_chiqaruvchi_mos'] = db.mxik.map(prim.ishlab_chiqaruvchi_mos).fillna('')
db.loc[db.boglanish == '', 'boglanish'] = 'reestr_bilan_boglanmagan'
db['barcha_guvohnomalar'] = db.mxik.map(others).fillna('')
db['kalit_manba'] = db.mxik.map(prim.kalit_manba).fillna('')
db['atx_mos'] = db.mxik.map(prim.atx_mos)
for c in RCOLS:
    db['reestr_' + c] = db.reg_raqami.map(R[c])
db['reestr_bekor_qilingan'] = db.reg_raqami.map(lambda r: 'ha' if isinstance(r, str) and r in ANN else '')
db = db.rename(columns={'mxik': 'mxik_kodi'})

# registry-side status
reg_acc = set(acc.reg)
reg_any = set(Lk.reg)
def rstat(r):
    if r in reg_acc: return 'katalog_bilan_boglangan'
    sub = Lk[Lk.reg == r]
    if (sub.nom_mosligi == 'oxshash').any(): return 'faqat_oxshash_nom_tekshirish_kerak'
    if len(sub): return 'faqat_rad_etilgan_boglanishlar'
    return 'katalogda_topilmadi'
Rs = R.drop(columns=['_dt']).copy()
Rs['holat'] = [rstat(r) for r in Rs.index]
Rs['boglangan_mxik_soni'] = Rs.index.map(acc.groupby('reg').mxik.nunique()).fillna(0).astype(int)
Rs['bekor_qilingan'] = ['ha' if r in ANN else '' for r in Rs.index]
Rs = Rs.reset_index().rename(columns={'reg': 'reg_raqami'})

# review / rejected lists with context
def ctx(df):
    df = df.copy()
    df['reestr_savdo_nomi'] = df.reg.map(R.savdo_nomi); df['reestr_atx'] = df.reg.map(R.atx); df['reestr_mnn'] = df.reg.map(R.mnn)
    df['reestr_ishlab_chiqaruvchi'] = df.reg.map(R.ishlab_chiqaruvchi)
    df['katalog_brend'] = df.mxik.map(Cidx.brend); df['katalog_mxik_nomi'] = df.mxik.map(Cidx.mxik_nomi)
    df['katalog_shtrix_kod'] = df.mxik.map(Cidx.shtrix_kod)
    return df.rename(columns={'reg': 'reg_raqami', 'mxik': 'mxik_kodi'})
rev = ctx(Lk[Lk.nom_mosligi == 'oxshash']).sort_values(['reg_raqami', 'mxik_kodi'])
rej = ctx(Lk[Lk.nom_mosligi.isin(['mos_emas', 'mxik_classifierda_yoq'])]).sort_values(['reg_raqami', 'mxik_kodi'])

# --- self checks ---
assert len(db) == len(C) == db.mxik_kodi.nunique() == 42796
assert len(Rs) == len(R) == Rs.reg_raqami.nunique()
assert set(db.reg_raqami.dropna()) <= set(R.index)
assert (db.boglanish != 'reestr_bilan_boglanmagan').sum() == acc.mxik.nunique()
for m, r in prim.reg.items():  # every accepted link really passed strict name check
    assert Lk[(Lk.mxik == m) & (Lk.reg == r)].nom_mosligi.iloc[0] == 'aniq'
# source values untouched
assert (db.set_index('mxik_kodi').shtrix_kod.fillna('') == Cidx.shtrix_kod.fillna('')).all()

import os
os.makedirs(OUT, exist_ok=True)
def w(df, name):
    df.to_csv(f'{OUT}/{name}.csv', index=False, encoding='utf-8-sig')
w(db, 'dorilar_bazasi')
w(Rs, 'reestr_guvohnomalar_holati')
w(rev, 'tekshirish_kerak_oxshash_nomlar')
w(rej, 'rad_etilgan_boglanishlar')
w(Lk.rename(columns={'reg': 'reg_raqami', 'mxik': 'mxik_kodi'}), 'barcha_boglanishlar_xom')
with pd.ExcelWriter(f'{OUT}/dorilar_bazasi.xlsx') as xw:
    db.to_excel(xw, sheet_name='dorilar_bazasi', index=False)
    Rs.to_excel(xw, sheet_name='reestr_holati', index=False)
    rev.to_excel(xw, sheet_name='tekshirish_kerak', index=False)
    rej.to_excel(xw, sheet_name='rad_etilgan', index=False)

st = {
    'katalog_mxik': len(db),
    'mxik_aniq': int((db.boglanish == 'aniq').sum()),
    'mxik_aniq_bir_nechta': int((db.boglanish == 'aniq_bir_nechta_guvohnoma').sum()),
    'mxik_tekshirish_ishlab_chiqaruvchi': int((db.boglanish == 'tekshirish_kerak_ishlab_chiqaruvchi').sum()),
    'mxik_boglanmagan': int((db.boglanish == 'reestr_bilan_boglanmagan').sum()),
    'mxik_aniq_shtrixli': int(((db.boglanish != 'reestr_bilan_boglanmagan') & db.shtrix_kod.notna()).sum()),
    'shtrix_kod_jami': int(db.shtrix_kod.notna().sum()),
    'shtrix_kod_xato': int((db.shtrix_kod_tekshiruv == 'nazorat_raqami_xato').sum()),
    'reestr_guvohnoma': len(Rs),
    'reestr_holat': Rs.holat.value_counts().to_dict(),
    'boglanishlar_jami': len(Lk),
    'boglanish_nom': Lk.nom_mosligi.value_counts().to_dict(),
    'aniq_atx_mos': int(acc.atx_mos.sum()), 'aniq_jami': len(acc),
    'kalit_normallashtirilgan': int((acc.kalit_manba == 'raqam_normallashtirilgan').sum()),
    'bekor_qilingan_mxik': int((db.reestr_bekor_qilingan == 'ha').sum()),
    'bekor_qilingan_reestrda': int(Rs.bekor_qilingan.eq('ha').sum()),
    'aniq_kanonik_harf': int((acc.nom_usul=='kanonik_harf').sum()),
    'retsept': db[db.boglanish != 'reestr_bilan_boglanmagan'].reestr_retsept.value_counts().to_dict(),
}
json.dump(st, open(f'{OUT}/_statistika.json', 'w'), ensure_ascii=False, indent=1)
print(json.dumps(st, ensure_ascii=False, indent=1))
