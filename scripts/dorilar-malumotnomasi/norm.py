import re,unicodedata,difflib
CYR2LAT={'А':'A','Б':'B','В':'V','Г':'G','Д':'D','Е':'E','Ж':'J','З':'Z','И':'I','Й':'Y','К':'K','Л':'L','М':'M','Н':'N','О':'O','П':'P','Р':'R','С':'S','Т':'T','У':'U','Ф':'F','Х':'X','Ц':'TS','Ч':'CH','Ш':'SH','Щ':'SH','Ъ':'','Ы':'Y','Ь':'','Э':'E','Ю':'YU','Я':'YA','Ў':'O','Қ':'K','Ғ':'G','Ҳ':'X','Ё':'E','І':'I'}
def norm(s):
    if s is None or isinstance(s,float): return ''
    s=unicodedata.normalize('NFKC',str(s)).upper()
    s=re.sub(r'[®™©°*"\'«»“”„`´’‘]','',s)
    s=re.sub(r'[^0-9A-ZА-ЯЁЎҚҒҲІ]+',' ',s).strip()
    return re.sub(r'\s+',' ',s)
def lat(s):
    s=norm(s); o=''.join(CYR2LAT.get(c,c) for c in s)
    # unify common transliteration variants
    for a,b in (('KS','X'),('H','X'),('C','K'),('Q','K'),('W','V'),('PH','F'),('Y','I'),('J','I')):
        o=o.replace(a,b)
    o=re.sub(r'(.)\1+',r'\1',o)  # collapse doubles
    return o
def toks(s): return frozenset(t for t in lat(s).split() if t)
def sk(s): return lat(s).replace(' ','')
def brand_name(b):
    b=re.sub(r'^\d{14}[\s\-–]*','',str(b))
    return re.split(r'\(',b,1)[0].strip()
def reg_variants(n):
    n=str(n); v={n}
    v.add(re.split(r'\(',n,1)[0])
    v.update(re.findall(r'\(([^)]*)\)',n))
    return [x for x in v if len(sk(x))>=3]
HOMO=str.maketrans({'A':'А','B':'В','C':'С','E':'Е','H':'Н','K':'К','M':'М','O':'О','P':'Р','T':'Т','X':'Х','Y':'У'})
def canon(s, strip_tm=False):
    """Deterministik kanonik shakl: faqat belgi/harf shakli farqlarini yo'qotadi (ma'no o'zgarmaydi)."""
    s=unicodedata.normalize('NFKC',str(s)).upper().replace('Ё','Е')
    s=re.sub(r'[®™©℗]','',s)
    if strip_tm: s=re.sub(r'(?<=[A-ZА-Я])(ТМ|TM)\b','',s)
    if re.search(r'[А-Я]',s): s=s.translate(HOMO)   # aralash yozuvda lotin "egizak" harflar -> kirill
    return re.sub(r'[^0-9A-ZА-ЯЎҚҒҲІ]+','',s)
def canon_match(regname, brand):
    b=brand_name(brand)
    for v in reg_variants(regname):
        for tm in (False,True):
            x,y=canon(v,tm),canon(b,tm)
            if x and y and (x==y or (len(x)>=4 and len(y)>=4 and (x in y or y in x))): return True
    return False
def name_match(regname, brand):
    """returns ('strict'|'fuzzy'|None, score)"""
    b=brand_name(brand); bs=sk(b); bt=toks(b); best=0
    for v in reg_variants(regname):
        vs=sk(v); vt=toks(v)
        if not vs or not bs: continue
        if vs==bs or vt==bt: return 'strict',1.0
        if len(vs)>=4 and len(bs)>=4 and (vs in bs or bs in vs): return 'strict',0.99
        best=max(best,difflib.SequenceMatcher(None,vs,bs).ratio())
    return ('fuzzy' if best>=0.85 else None), round(best,3)
