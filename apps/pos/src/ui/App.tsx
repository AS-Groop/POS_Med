import { formatUnits, looksLikeMarkingCode } from '@pos-med/domain';
import { Field, MoneyInput, dateUz, isTouch, money, useAction, useActivity, useMedia, useTableCards, useToast } from '@pos-med/ui';
import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { ANDROID } from './android.ts';
import { type CartLine, type CatalogPage, type ProductView, type Quote, type ReferenceItem, type ScanResult, type Status, api, setUnauthenticatedHandler } from './api.ts';
import { Icon, PHONE_UI, PhoneBar, PhoneCart, PhoneCartBar, PhoneCartButton, PhoneMenu, PhoneProduct } from './phone.tsx';
import { useScannerWedge } from './scanner.ts';
import { HeldDialog, PaymentDialog, PrescriptionDialog, type PrintResult, ReceiptDialog, type ReceiptView, RefundDialog } from './dialogs.tsx';
import { CashDialog, CashHistoryDialog, CloseShiftDialog, type MenuItem, SalesJournalDialog, PrinterSettingsDialog, ScannerTestDialog, ServerAddressDialog, ShiftReportDialog, ShiftsDialog, TopMenu } from './menus.tsx';

// Kamera faqat Android ilovasida: shart shu yerda to'g'ridan-to'g'ri yozilgani uchun kompyuter yig'masiga modul umuman tushmaydi.
const CameraScanner = import.meta.env.MODE === 'android' ? lazy(() => import('./camera.tsx').then((m) => ({ default: m.CameraScanner }))) : null;

export function App() {
  const [status, setStatus] = useState<Status | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  useTableCards();

  const refresh = useCallback(async (first = false) => {
    try {
      setStatus(await api<Status>('GET', first ? '/bootstrap' : '/status'));
      setFatal(null);
    } catch (err) {
      setFatal(err instanceof Error ? err.message : 'Xato');
    }
  }, []);

  useEffect(() => {
    setUnauthenticatedHandler(() => void refresh());
    void refresh(true);
    const timer = setInterval(() => void refresh(), 10_000);
    return () => clearInterval(timer);
  }, [refresh]);
  const working = Boolean(status?.cashier);
  useActivity(() => { if (working) void api('POST', '/activity').catch(() => undefined); }, 30_000);

  if (fatal && !status) return <Centered title="Kassa ishga tushmadi"><div className="alert danger">{fatal}</div></Centered>;
  if (!status) return <Centered title="Yuklanmoqda…" />;
  if (status.lock?.code === 'TAMPERED') return <Centered title="Kassa bloklangan"><div className="alert danger">{status.lock.message}</div><p className="muted">Tugunga hali yuborilmagan hodisalar: {status.pendingEvents}{status.registerSerial ? ` · Kassa ${status.registerSerial}` : ''}</p></Centered>;
  if (!status.activated) return <Activation onDone={refresh} />;
  if (!status.cashier && !status.idleLocked) return <Login status={status} onDone={refresh} />;
  // Qulflanganda ish joyi yopilmaydi, faqat yashiriladi: savat va ochiq oyna kassir qaytganda o'z joyida turadi.
  const locked = !status.cashier;
  return (
    <>
      {locked && <Login status={status} onDone={refresh} />}
      <div style={{ display: locked ? 'none' : 'contents' }}><Workplace status={status} refresh={refresh} locked={locked} /></div>
    </>
  );
}

function Centered(props: { title: string; children?: React.ReactNode }) {
  return (
    <div className="center-screen">
      <div className="card stack">
        <h1>{props.title}</h1>
        {props.children}
      </div>
    </div>
  );
}

function Activation(props: { onDone: () => void }) {
  const [serverUrl, setServerUrl] = useState(ANDROID ? '' : 'http://127.0.0.1:3000');
  const [code, setCode] = useState('');
  const [busy, run] = useAction();
  const submit = () => run(async () => {
    await api('POST', '/activate', { serverUrl, code });
    props.onDone();
  }, 'Kassa faollashtirildi');
  return (
    <Centered title="Kassani faollashtirish">
      <p className="muted">Boshqaruv panelidagi «Kassalar» bo'limidan bir martalik faollashtirish kodini oling.</p>
      <Field label="Server manzili"><input className="input" value={serverUrl} inputMode={ANDROID ? 'url' : undefined} placeholder={ANDROID ? 'http://192.168.1.10:3000' : undefined} onChange={(e) => setServerUrl(e.target.value)} /></Field>
      <Field label="Faollashtirish kodi"><input className="input" value={code} maxLength={8} autoFocus={!isTouch()} style={{ letterSpacing: '0.2em', textTransform: 'uppercase' }} onChange={(e) => setCode(e.target.value.toUpperCase())} onKeyDown={(e) => e.key === 'Enter' && submit()} /></Field>
      <button className="btn primary lg" disabled={busy || code.length !== 8} onClick={submit}>Faollashtirish</button>
    </Centered>
  );
}

function Login(props: { status: Status; onDone: () => void }) {
  const idle = props.status.idleLocked;
  const [login, setLogin] = useState(idle?.login ?? '');
  const [password, setPassword] = useState('');
  const [busy, run] = useAction();
  const submit = () => run(async () => {
    await api('POST', '/login', { login, password });
    props.onDone();
  });
  return (
    <Centered title={idle ? 'Kassa qulflangan' : 'Kassaga kirish'}>
      {idle && <div className="alert info small">Bir muddat harakat bo'lmagani uchun ekran qulflandi ({idle.fullName}). Savat va smena saqlangan — davom etish uchun parolni kiriting.</div>}
      <p className="muted">{props.status.config?.orgName} · {props.status.config?.branchName} · {props.status.config?.registerName}{props.status.registerSerial ? ` (${props.status.registerSerial})` : ''} · POS_Med {props.status.appVersion}</p>
      <Field label="Login"><input className="input" value={login} autoFocus={!isTouch() && (!idle)} autoComplete="username" onChange={(e) => setLogin(e.target.value)} /></Field>
      <Field label="Parol"><input className="input" type="password" value={password} autoFocus={!isTouch() && (Boolean(idle))} autoComplete="current-password" onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} /></Field>
      <button className="btn primary lg" disabled={busy || !login || !password} onClick={submit}>Kirish</button>
    </Centered>
  );
}

function offlineLabel(status: Status): { cls: string; text: string; short: string } {
  const o = status.offline;
  if (o.status === 'online') return { cls: 'on', text: 'Onlayn', short: 'Onlayn' };
  if (o.status === 'locked') return { cls: 'lock', text: 'Bloklangan', short: 'Blok' };
  const hours = Math.floor(o.remainingMs / 3_600_000);
  const minutes = Math.floor((o.remainingMs % 3_600_000) / 60_000);
  return { cls: 'off', text: `Oflayn · bloklashgacha ${hours} soat ${minutes} daqiqa`, short: `Oflayn ${hours} soat` };
}

type Dialog =
  | null
  | 'menu' | 'camera' | 'pay' | 'held' | 'journal' | 'cashIn' | 'cashOut' | 'cashHistory' | 'xreport' | 'closeShift' | 'shifts' | 'scannerTest' | 'printer' | 'server'
  | { rx: number }
  | { receipt: ReceiptView }
  | { refund: number | undefined }
  | { shiftReport: string };

const CATALOG_PAGE = 60;

/** Tovarning sotuvga yaroqli eng yaqin yaroqlilik muddati (FEFO bo'yicha birinchi ketadigan partiya). */
function nearestExpiry(p: ProductView): string | null {
  return p.batches.find((b) => !b.blocked && !b.expired && b.available > 0)?.expiryDate ?? null;
}

function Workplace(props: { status: Status; refresh: () => Promise<void>; locked: boolean }) {
  const { status, refresh, locked } = props;
  const toast = useToast();
  const [busy, run] = useAction();
  const [cart, setCart] = useState<CartLine[]>([]);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<ProductView[]>([]);
  // Qidiruvga qo'shimcha: dorilar ma'lumotnomasida bor, lekin dorixonada kirim qilinmagan dorilar (faqat ma'lumot).
  const [reference, setReference] = useState<ReferenceItem[]>([]);
  const [catalog, setCatalog] = useState<CatalogPage | null>(null);
  const [active, setActive] = useState(0);
  const [dialog, setDialog] = useState<Dialog>(null);
  // Defektura: xaridor so'radi, dori yo'q — tugunga ma'lumot (buyurtma taklifi uchun). Bir chek davomida bitta dori bir marta.
  const [asked, setAsked] = useState<Set<string>>(new Set());
  const recordAsked = (key: string, body: { productId?: string; mxikCode?: string; name: string }) => (e?: { stopPropagation: () => void }) => {
    e?.stopPropagation();
    if (asked.has(key)) return;
    void api('POST', '/defectura', body)
      .then(() => { setAsked(new Set(asked).add(key)); toast(`«${body.name}» defekturaga yozildi`); })
      .catch((err: Error) => toast(err.message, true));
  };
  const [openingCash, setOpeningCash] = useState<number | null>(0);
  // 943-son qaror, 1-ilova 29-band: ish boshlanishidan oldin kassa sanasi va vaqti tekshiriladi.
  const [timeConfirmed, setTimeConfirmed] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  // Sensorli ekranda fokus berilmaydi: har bir bosishdan keyin ekran klaviaturasi chiqib turardi. Bluetooth/USB skanerga
  // fokus kerak emas — `useScannerWedge` tugmalarni butun oynada ushlaydi.
  const focusScan = () => { if (!isTouch()) setTimeout(() => inputRef.current?.focus(), 0); };
  // Telefonda boshqa tartib (phone.tsx): dorilar va savat alohida ekran. Keng ekranda ikkalasi birga — `pane` ning ta'siri yo'q.
  const phone = useMedia(PHONE_UI);
  const [pane, setPane] = useState<'catalog' | 'cart'>('catalog');
  // Planshet (tik) va telefonda jami bloki pastki yo'lakka aylanadi; tafsilot va amallar shu tugma bilan ochiladi.
  const [sideOpen, setSideOpen] = useState(false);
  const hasShift = Boolean(status.shift);

  // Savat o'zgarganda yadrodan qayta hisob so'raladi. Skaner ketma-ket tez kiritishi mumkin,
  // shuning uchun savatning joriy holati ref'da saqlanadi (render kutilmaydi) va faqat eng
  // oxirgi so'rov javobi qo'llanadi; xato bo'lsa savat oldingi holatiga qaytadi.
  const cartRef = useRef<CartLine[]>([]);
  const quoteSeq = useRef(0);
  const aslErrorShownAt = useRef(0);
  const applyCart = useCallback(async (next: CartLine[]) => {
    const previous = cartRef.current;
    const seq = (quoteSeq.current += 1);
    cartRef.current = next;
    if (next.length === 0) {
      setCart([]);
      setQuote(null);
      setPane('catalog');
      setSideOpen(false);
      return;
    }
    try {
      const q = await api<Quote>('POST', '/quote', { lines: next });
      if (seq !== quoteSeq.current) return;
      setCart(next);
      setQuote(q);
    } catch (err) {
      if (seq === quoteSeq.current) cartRef.current = previous;
      toast(err instanceof Error ? err.message : 'Xato', true);
    }
  }, [toast]);
  const clearCart = () => void applyCart([]);

  // Dorilar ro'yxati (qidiruv bo'sh paytda ko'rinadi): sahifalab yuklanadi; sinxrondan va har bir chekdan keyin
  // yangilanadi, chunki qoldiq o'zgaradi.
  const catalogSeq = useRef(0);
  const loadCatalog = useCallback(async (more = false) => {
    const seq = (catalogSeq.current += 1);
    try {
      const offset = more ? (catalogRef.current?.items.length ?? 0) : 0;
      // Yangilashda foydalanuvchi ochib ulgurgan sahifalar soni saqlanadi.
      const limit = more ? CATALOG_PAGE : Math.max(CATALOG_PAGE, catalogRef.current?.items.length ?? 0);
      const page = await api<CatalogPage>('GET', `/catalog?offset=${offset}&limit=${Math.min(200, limit)}`);
      if (seq !== catalogSeq.current) return;
      const next = more && catalogRef.current ? { total: page.total, items: [...catalogRef.current.items, ...page.items] } : page;
      catalogRef.current = next;
      setCatalog(next);
    } catch {
      /* ro'yxat yuklanmasa qidiruv baribir ishlaydi */
    }
  }, []);
  const catalogRef = useRef<CatalogPage | null>(null);
  useEffect(() => {
    if (hasShift && !locked) void loadCatalog();
  }, [hasShift, locked, status.lastSyncAt, loadCatalog]);

  const addProduct = (product: ProductView, scan?: ScanResult['code']) => {
    const next = cartRef.current.map((l) => ({ ...l }));
    if (scan) {
      if (next.some((l) => l.markingCodes?.includes(scan.raw))) return toast('Bu kod savatda bor', true);
      const units = scan.status === 'opened' ? scan.unitsLeft : product.packSize;
      const existing = next.find((l) => l.productId === product.id && (l.batchId ?? scan.batchId) === scan.batchId);
      if (existing) {
        const had = existing.markingCodes?.length ?? 0;
        existing.markingCodes = [...(existing.markingCodes ?? []), scan.raw];
        // Qidiruvdan kodsiz qo'shilgan qatorga birinchi kod skanerlanganda miqdor oshirilmaydi:
        // kod o'sha qadoqniki. Keyingi har bir kod yana bitta qadoq qo'shadi.
        if (had > 0) existing.units += units;
        if (scan.batchId) existing.batchId = scan.batchId;
      } else {
        next.push({ productId: product.id, units, markingCodes: [scan.raw], ...(scan.batchId ? { batchId: scan.batchId } : {}) });
      }
    } else {
      const existing = next.find((l) => l.productId === product.id && !l.batchId);
      if (existing) existing.units += product.packSize;
      else next.push({ productId: product.id, units: product.packSize });
    }
    void applyCart(next);
  };

  const searching = query.trim().length >= 2;
  const list = searching ? results : (catalog?.items ?? []);

  const submitQuery = async (scanned?: string) => {
    const text = (scanned ?? query).trim();
    if (!text) return;
    if (looksLikeMarkingCode(text) || /^\d{8,14}$/.test(text)) {
      const result = await run(() => api<ScanResult>('POST', '/scan', { input: text }));
      if (result) {
        if (result.code && result.code.status !== 'in_stock' && result.code.status !== 'opened') {
          // "unknown" — kod kassada yo'q. Tovar boshqa joyda (zaxira omborda) tursa, sabab shu: kod kirim qilingan, lekin qadoq savdo zalida emas.
          const elsewhere = result.product.elsewhere ?? [];
          toast(
            result.code.status !== 'unknown' ? 'Bu kod avval sotilgan yoki muomaladan chiqarilgan'
              : elsewhere.length > 0 ? `Bu qadoq savdo zalida emas: ${elsewhere.map((e) => `«${e.locationName}»`).join(', ')}da turibdi. Savdo zaliga ko'chirish kerak`
              : 'Bu kod kirim qilinmagan',
            true,
          );
        }
        if (result.asl?.verdict === 'negative') {
          // Aniq salbiy javob har doim ko'rsatiladi (kod kassada topilmagan bo'lsa ham — sababini bilish foydali).
          toast(`Asl Belgisi: ${result.asl.message}${result.asl.mode === 'block' ? " — sotib bo'lmaydi" : ''}`, true);
        } else if (result.asl?.error && Date.now() - aslErrorShownAt.current > 10 * 60_000) {
          // Tekshiruv umuman ishlamayapti (kalit xato, internet yo'q): kassir bilsin, lekin har skanerda emas — 10 daqiqada bir marta.
          aslErrorShownAt.current = Date.now();
          toast(`Asl Belgisi tekshiruvi ishlamayapti: ${result.asl.error}. Sotuv ichki tekshiruv bilan davom etadi`, true);
        }
        addProduct(result.product, result.code ?? undefined);
        setPane('cart'); // skanerlangan dori darhol ko'rinsin (telefonda)
      }
      setQuery('');
      setResults([]);
      return;
    }
    if (scanned !== undefined) {
      // Skaner kodi bo'lmagan narsa o'qidi (masalan, QR dagi havola): qidiruvga qo'yamiz.
      setQuery(text);
      setPane('catalog');
      focusScan();
      return;
    }
    const chosen = results[active];
    if (chosen) {
      addProduct(chosen);
      setQuery('');
      setResults([]);
    } else {
      toast('Hech narsa topilmadi', true);
    }
  };

  useEffect(() => {
    const text = query.trim();
    if (text.length < 2 || looksLikeMarkingCode(text) || /^\d{8,}$/.test(text)) {
      setResults([]);
      setReference([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        setResults((await api<{ items: ProductView[] }>('GET', `/search?q=${encodeURIComponent(text)}`)).items);
        setActive(0);
      } catch {
        setResults([]);
      }
    }, 120);
    // Ma'lumotnoma tugundan so'raladi: sekinroq va ixtiyoriy — lokal natijani kutdirmaydi, xato bo'lsa jim o'tadi.
    const refTimer = setTimeout(async () => {
      try {
        const items = (await api<{ items: ReferenceItem[] }>('GET', `/reference?q=${encodeURIComponent(text)}`)).items;
        if (!cancelled) setReference(items);
      } catch {
        if (!cancelled) setReference([]);
      }
    }, 350);
    return () => { cancelled = true; clearTimeout(timer); clearTimeout(refTimer); };
  }, [query]);

  // Skaner: kursor qayerda bo'lmasin va klaviatura qaysi tilda bo'lmasin, kod savatga tushadi.
  useScannerWedge({
    scanInput: inputRef,
    enabled: !dialog && hasShift && !locked,
    onScan: (code) => {
      void submitQuery(code);
      focusScan();
    },
  });

  const canPay = Boolean(quote) && !quote!.blocking && !status.lock && status.fiscal.ready;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (dialog || locked) return;
      if (e.key === 'F9' && canPay) {
        e.preventDefault();
        setDialog('pay');
      } else if (e.key === 'F2') {
        e.preventDefault();
        inputRef.current?.focus();
      } else if (e.key === 'F6') {
        e.preventDefault();
        setDialog('journal');
      } else if (e.key === 'F8' && hasShift) {
        e.preventDefault();
        setDialog('xreport');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dialog, canPay, hasShift, locked]);

  const closeDialog = () => {
    setDialog(null);
    focusScan();
  };
  /** Pul yoki qoldiqqa ta'sir qilgan amaldan keyin: holat va dorilar ro'yxati yangilanadi. */
  const afterChange = async () => {
    await refresh();
    void loadCatalog();
  };

  const updateLine = (index: number, patch: Partial<CartLine>) => void applyCart(cartRef.current.map((l, i) => (i === index ? { ...l, ...patch } : l)));
  /** Ro'yxatdagi −/+ : qator o'z o'rnidan topiladi; miqdor tugasa qator savatdan chiqadi. */
  const setLineUnits = (line: CartLine, units: number) => void applyCart(cartRef.current.flatMap((l) => (l.productId !== line.productId || l.batchId !== line.batchId ? [l] : units > 0 ? [{ ...l, units }] : [])));
  const holdCart = () => void run(async () => { await api('POST', '/held', { cart: { lines: cart }, label: '' }); clearCart(); }, 'Chek kechiktirildi');
  const removeLine = (index: number) => void applyCart(cartRef.current.filter((_, i) => i !== index));

  const needShift = hasShift ? undefined : 'Avval smenani oching';
  const receiptsMenu: MenuItem[] = [
    { label: 'Cheklar jurnali', kbd: 'F6', onClick: () => setDialog('journal') },
    { label: 'Chek raqami bo\'yicha qaytarish', disabled: !hasShift, hint: needShift, onClick: () => setDialog({ refund: undefined }) },
    'sep',
    { label: 'Joriy chekni kechiktirish', disabled: !quote || busy, onClick: holdCart },
    { label: 'Kechiktirilgan cheklar', disabled: !hasShift, hint: needShift, onClick: () => setDialog('held') },
  ];
  const cashMenu: MenuItem[] = [
    { label: 'Naqd pul kiritish', disabled: !hasShift, hint: needShift, onClick: () => setDialog('cashIn') },
    { label: 'Naqd pul chiqarish (inkassatsiya)', disabled: !hasShift, hint: needShift, onClick: () => setDialog('cashOut') },
    { label: 'Kassa amallari tarixi', disabled: !hasShift, hint: needShift, onClick: () => setDialog('cashHistory') },
    'sep',
    { label: 'Skaner sinovi', onClick: () => setDialog('scannerTest') },
    { label: 'Printer sozlamalari', hint: 'Chek printerini tanlash va sinash', onClick: () => setDialog('printer') },
    { label: 'Server manzili', hint: status.serverUrl ?? undefined, onClick: () => setDialog('server') },
  ];
  const shiftMenu: MenuItem[] = [
    { label: 'Smena hisoboti (X-hisobot)', kbd: 'F8', disabled: !hasShift, hint: needShift, onClick: () => setDialog('xreport') },
    { label: 'Smenalar tarixi', onClick: () => setDialog('shifts') },
    'sep',
    { label: 'Smenani yopish…', danger: true, disabled: !hasShift, hint: needShift, onClick: () => setDialog('closeShift') },
  ];

  const off = offlineLabel(status);
  const openCamera = CameraScanner ? () => setDialog('camera') : undefined;
  const syncNow = () => run(async () => { const r = await api<{ ok: boolean; error?: string }>('POST', '/sync'); await afterChange(); if (!r.ok) throw new Error(r.error ?? 'Sinxronlab bo\'lmadi'); }, 'Sinxronlandi');
  const logout = () => run(async () => { await api('POST', '/logout'); await refresh(); });
  // Tor ekranda yuqori qatorga sig'maydigan narsalar (holat, joy, kassir, sinxron, chiqish) bitta menyuda.
  const statusMenu: MenuItem[] = [
    { info: off.text, hint: status.lastSyncError ?? undefined },
    ...(status.pendingEvents > 0 ? [{ info: `Navbatda: ${status.pendingEvents}`, hint: 'Serverga hali yuborilmagan hodisalar' }] : []),
    ...(status.rejectedEvents > 0 ? [{ info: `Rad etilgan: ${status.rejectedEvents}`, hint: 'Server rad etgan hodisalar' }] : []),
    { info: status.cashier?.fullName ?? '', hint: `${status.config?.branchName ?? ''} · ${status.config?.registerName ?? ''}` },
    'sep',
    { label: 'Server bilan sinxronlash', disabled: busy, onClick: () => void syncNow() },
    { label: 'Chiqish', onClick: () => void logout() },
  ];
  const topbar = (
    <div className="topbar">
      <span className="brand">POS Med</span>
      <span className="sep" />
      <nav className="menus">
        <TopMenu label="Cheklar" items={receiptsMenu} />
        <TopMenu label="Kassa" items={cashMenu} />
        <TopMenu label="Smena" items={shiftMenu} />
      </nav>
      <span className="grow" />
      <span className="small place wide-only">{status.config?.branchName} · {status.config?.registerName}</span>
      <span className="sep wide-only" />
      <span className="wide-only" title={status.lastSyncError ?? ''}><span className={`dot ${off.cls}`} />{off.text}</span>
      {status.pendingEvents > 0 && <span className="badge warn" title="Serverga yuborilmagan hodisalar"><span className="wide-only">Navbatda:&nbsp;</span>{status.pendingEvents}</span>}
      {status.rejectedEvents > 0 && <span className="badge danger" title="Server rad etgan hodisalar"><span className="wide-only">Rad etilgan:&nbsp;</span>{status.rejectedEvents}</span>}
      <button className="btn sm wide-only" disabled={busy} onClick={syncNow}>Sinxronlash</button>
      <span className="sep wide-only" />
      <span className="wide-only">{status.cashier?.fullName}</span>
      <button className="btn sm wide-only" onClick={logout}>Chiqish</button>
      <div className="compact-only"><TopMenu label={<><span className={`dot ${off.cls}`} />{off.short}</>} items={statusMenu} /></div>
    </div>
  );

  const strips = (
    <div>
      {status.lock && <div className="strip lock">{status.lock.message}</div>}
      {!status.fiscal.ready && status.lock?.message !== status.fiscal.reason && <div className="strip lock">{status.fiscal.reason}</div>}
      {status.clockNotice && <div className="strip warn">{status.clockNotice}</div>}
      {status.fiscal.ready && status.fiscal.mode === 'test' && <div className="strip test">SINOV REJIMI — fiskal modul ulanmagan. Bu kassada urilgan cheklar FISKAL CHEK EMAS va haqiqiy savdoda ishlatilmaydi.</div>}
      {!status.lock && status.license?.warning && <div className="strip warn">{status.license.message}</div>}
      {phone && status.offline.status === 'offline' && !status.offline.warning && <div className="strip offline">{off.text}</div>}
      {status.offline.status === 'offline' && status.offline.warning && <div className="strip warn">Internet uzilgan. Kassa bloklanishiga oz vaqt qoldi — aloqani tiklang.</div>}
    </div>
  );

  const openShiftScreen = (
    <div className="center-screen">
      <div className="card stack">
        <h1>Smenani ochish</h1>
        <Field label="Kassadagi boshlang'ich naqd pul (so'm)"><MoneyInput value={openingCash} onChange={setOpeningCash} autoFocus /></Field>
        <div className="alert info small">
          Kassa vaqti: <b>{status.time.slice(0, 10)} {status.time.slice(11, 16)}</b> (Toshkent, UTC+05:00). Ish boshlashdan oldin sana va vaqt
          to'g'riligini, printer va skaner ishlayotganini tekshiring.
        </div>
        <label className="row small"><input type="checkbox" checked={timeConfirmed} onChange={(e) => setTimeConfirmed(e.target.checked)} /> Sana va vaqt to'g'ri, kassa soz</label>
        <button className="btn primary lg" disabled={busy || Boolean(status.lock) || !timeConfirmed} onClick={() => run(async () => { await api('POST', '/shift/open', { openingCash: openingCash ?? 0, timeConfirmed: true }); setTimeConfirmed(false); await refresh(); }, 'Smena ochildi')}>Smenani ochish</button>
      </div>
    </div>
  );

  const scanInput = (
    <input
      ref={inputRef}
      className="input"
      autoFocus={!isTouch()}
      enterKeyHint="search"
      autoComplete={phone ? 'off' : undefined}
      placeholder={phone ? 'Dori nomi yoki skaner' : `Skanerlang yoki nom / MNN bo'yicha qidiring${isTouch() ? '' : '  (F2)'}`}
      value={query}
      onChange={(e) => { setQuery(e.target.value); setPane('catalog'); }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') void submitQuery();
        else if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, results.length - 1)); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
        else if (e.key === 'Escape') { setQuery(''); setResults([]); }
      }}
    />
  );
  const stockText = (p: ProductView) => (p.available > 0 ? formatUnits(p.available, p.packSize, p.unitName)
      : (p.elsewhere?.length ?? 0) > 0 ? <span className="elsewhere" title="Kassa faqat savdo zalidan sotadi. Boshqaruv panelida «Ko'chirish» orqali savdo zaliga o'tkazing">{p.elsewhere!.map((e) => `${e.locationName}: ${formatUnits(e.units, p.packSize, p.unitName)}`).join(', ')}</span>
      : <span className="muted">Qoldiq yo'q <button className="btn sm" title="Xaridor so'radi — buyurtma taklifiga qo'shiladi" disabled={asked.has(p.id)} onClick={recordAsked(p.id, { productId: p.id, name: p.tradeName })}>{asked.has(p.id) ? 'Yozildi' : "So'raldi"}</button></span>);
  const emptyNote = (
    <div className="empty">{searching ? (reference.length > 0 ? 'Dorixonada bunday tovar yo\'q (kirim qilinmagan).' : 'Hech narsa topilmadi. Nomini boshqacha yozib ko\'ring.') : catalog ? 'Tovarlar hali kelmagan. ' + (phone ? '«Menyu → Server bilan sinxronlash» ni bosing.' : '«Kassa → Server bilan sinxronlash» ni bosing.') : 'Yuklanmoqda…'}
      {searching && query.trim().length >= 3 && reference.length === 0 && (
        <div style={{ marginTop: 8 }}>
          <button className="btn sm" disabled={asked.has(`q:${query.trim().toLowerCase()}`)} onClick={recordAsked(`q:${query.trim().toLowerCase()}`, { name: query.trim() })}>
            «{query.trim()}» so'raldi — defekturaga yozish
          </button>
        </div>
      )}
    </div>
  );
  const referenceRows = searching && reference.length > 0 && (
    <>
      <div className="result head reference-head"><div className="grow">Dorilar ma'lumotnomasida bor · dorixonada kirim qilinmagan (sotib bo'lmaydi)</div></div>
      {reference.map((r) => (
        <div key={r.mxikCode} className="result reference" title="Sotish uchun boshqaruv panelida kirim qiling">
          <div className="grow">
            <div><span className="name">{r.name}</span> {r.rx === 'rx' && <span className="badge danger">Rx</span>} {r.annulled && <span className="badge danger">Guvohnoma bekor qilingan</span>}</div>
            <div className="small muted">{[r.regInn ?? r.inn, r.form, r.regMaker ?? r.maker].filter(Boolean).join(' · ')}</div>
          </div>
          <div className="col-qty small muted">Kirim qilinmagan <button className="btn sm" title="Xaridor so'radi — buyurtma taklifiga qo'shiladi" disabled={asked.has(r.mxikCode)} onClick={recordAsked(r.mxikCode, { mxikCode: r.mxikCode, name: r.name })}>{asked.has(r.mxikCode) ? 'Yozildi' : "So'raldi"}</button></div>
        </div>
      ))}
    </>
  );
  const moreNote = !searching && catalog && catalog.items.length < catalog.total && <div className="empty small">Yana {catalog.total - catalog.items.length} ta tovar — pastga suring yoki qidiruvdan foydalaning.</div>;
  const loadMoreOnScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    if (!searching && catalog && catalog.items.length < catalog.total && el.scrollTop + el.clientHeight > el.scrollHeight - 200) void loadCatalog(true);
  };

  const saleScreen = (
    <div className="sale">
      <div className="sale-main" onClickCapture={() => sideOpen && setSideOpen(false)}>
        <div className="scanbox">
          {scanInput}
          {openCamera && <button className="scan-btn" aria-label="Kamera bilan skanerlash" onClick={openCamera}><Icon name="scan" /></button>}
        </div>

        {quote && (
          <div className="card flush cart">
            <div className="list-head"><b>Savat</b><span className="small">{cart.length} ta tovar</span></div>
            <table className="table cart-lines no-cards">
              <thead><tr><th>Tovar</th><th>Seriya · muddat</th><th>Miqdor</th><th className="num">Narx</th><th className="num">Summa</th><th /></tr></thead>
              <tbody>
                {quote.lines.map((l, i) => {
                  const source = cart[l.cartIndex]!;
                  const first = quote.lines.findIndex((x) => x.cartIndex === l.cartIndex) === i;
                  const product = { packSize: l.packSize };
                  const packs = Math.floor(source.units / product.packSize);
                  const loose = source.units % product.packSize;
                  return (
                    <tr key={`${l.cartIndex}-${l.batchId}`}>
                      <td>
                        <b>{l.productName}</b> {l.rx && <span className="badge danger">Rx</span>}
                        {l.marked && <div className="small muted">Kodlar: {l.markingCodes.length}</div>}
                        {l.rx && first && (
                          <div className="small">
                            <a href="#" onClick={(e) => { e.preventDefault(); setDialog({ rx: l.cartIndex }); }}>{source.prescription ? `Retsept № ${source.prescription.number}` : 'Retsept ma\'lumotini kiritish'}</a>
                          </div>
                        )}
                        {l.issues.map((issue, k) => <div key={k} className={`issue ${issue.blocking ? 'block' : 'warn'}`}>{issue.blocking ? '⛔' : '⚠'} {issue.message}</div>)}
                      </td>
                      <td className="small">{l.series}<br /><span className="muted">{dateUz(l.expiryDate)}</span></td>
                      <td>
                        {first ? (
                          <div className="qty">
                            <button className="btn sm step" aria-label="Bitta qadoq kamaytirish" disabled={source.units - product.packSize <= 0} onClick={() => updateLine(l.cartIndex, { units: source.units - product.packSize })}>−</button>
                            <input className="input sm num" type="number" min={0} value={packs} aria-label="Qadoq" onChange={(e) => { const v = Math.max(0, Number(e.target.value) || 0) * product.packSize + loose; if (v > 0) updateLine(l.cartIndex, { units: v }); }} />
                            <button className="btn sm step" aria-label="Bitta qadoq qo'shish" onClick={() => updateLine(l.cartIndex, { units: source.units + product.packSize })}>+</button>
                            <span className="small muted">qadoq</span>
                            {l.divisible && l.packSize > 1 && (
                              <>
                                <input className="input sm num" type="number" min={0} max={l.packSize - 1} value={loose} aria-label={l.unitName} onChange={(e) => { const v = packs * product.packSize + Math.min(l.packSize - 1, Math.max(0, Number(e.target.value) || 0)); if (v > 0) updateLine(l.cartIndex, { units: v }); }} />
                                <span className="small muted">{l.unitName}</span>
                              </>
                            )}
                          </div>
                        ) : <span className="small muted">{formatUnits(l.units, l.packSize, l.unitName)} (keyingi partiya)</span>}
                      </td>
                      <td className="num">{money(l.packPrice)}</td>
                      <td className="num"><b>{money(l.total)}</b>{l.discount > 0 && <div className="small muted">−{money(l.discount)}</div>}</td>
                      <td>{first && <button className="btn ghost sm" aria-label="O'chirish" onClick={() => removeLine(l.cartIndex)}>✕</button>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="card flush catalog" onScroll={loadMoreOnScroll}>
          <div className="list-head">
            <b>{searching ? 'Qidiruv natijalari' : 'Dorilar ro\'yxati'}</b>
            <span className="muted small">{searching ? `${results.length} ta topildi` : catalog ? `${catalog.total} ta tovar · qo'shish uchun qatorni bosing` : 'Yuklanmoqda…'}</span>
          </div>
          <div className="result head">
            <div className="grow">Nomi</div>
            <div className="col-exp">Yaroqlilik</div>
            <div className="col-qty">Qoldiq</div>
            <div className="col-price">Narx</div>
          </div>
          {list.length === 0 ? (
            emptyNote
          ) : list.map((p, i) => {
            const expiry = nearestExpiry(p);
            return (
              <div key={p.id} className={`result${searching && i === active ? ' active' : ''}${p.available <= 0 ? ' out' : ''}`} onMouseEnter={() => searching && setActive(i)} onClick={() => { addProduct(p); if (searching) { setQuery(''); setResults([]); } focusScan(); }}>
                <div className="grow">
                  <div><span className="name">{p.tradeName}</span> {p.rx && <span className="badge danger">Rx</span>} {p.marked && <span className="badge info">Markirovka</span>}</div>
                  <div className="small muted">{[p.inn, p.form, p.dosage, p.manufacturer].filter(Boolean).join(' · ')}</div>
                </div>
                <div className="col-exp small muted">{expiry ? dateUz(expiry) : '—'}</div>
                <div className="col-qty small">
                  {stockText(p)}
                </div>
                <div className="col-price"><b>{money(p.price)}</b></div>
              </div>
            );
          })}
          {referenceRows}
          {moreNote}
        </div>
      </div>

      <div className={`side${sideOpen ? ' open' : ''}`}>
        <div className="card stack">
          <button className="side-toggle" aria-expanded={sideOpen} aria-label="Jami tafsiloti va amallar" onClick={() => setSideOpen(!sideOpen)}>
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 11.5l5-5 5 5" /></svg>
          </button>
          <div className="muted small total-label">To'lanadigan summa</div>
          <div className="total">{money(quote?.total ?? 0)} <span className="small muted">so'm</span></div>
          <div className="totals-row small muted"><span>Chegirmasiz</span><span>{money(quote?.subtotal ?? 0)}</span></div>
          <div className="totals-row small muted"><span>Chegirma</span><span>{money(quote?.discountTotal ?? 0)}</span></div>
          <div className="totals-row small muted"><span>Shu jumladan QQS</span><span>{money(quote?.vatTotal ?? 0)}</span></div>
          <button className="btn primary lg block" disabled={!canPay} onClick={() => { setSideOpen(false); setDialog('pay'); }}>To'lov <span className="kbd">F9</span></button>
          {quote?.blocking && <div className="alert danger small blocking-note">Chekni urishga to'sqinlik qiluvchi qatorlar bor.</div>}
        </div>
        <div className="actions">
          <button className="btn" disabled={!quote || busy} onClick={holdCart}>Kechiktirish</button>
          <button className="btn" onClick={() => setDialog('held')}>Kechiktirilganlar</button>
          <button className="btn" onClick={() => setDialog({ refund: undefined })}>Qaytarish</button>
          <button className="btn" onClick={() => setDialog('journal')}>Cheklar <span className="kbd">F6</span></button>
          <button className="btn danger" style={{ gridColumn: '1 / -1' }} disabled={!quote} onClick={() => { clearCart(); focusScan(); }}>Savatni tozalash</button>
        </div>
      </div>
    </div>
  );

  // ---- Telefon: dorilar → savat → to'lov (phone.tsx). Qidiruv maydoni yuqori qatorda, pastda bitta asosiy tugma.
  const inCart = pane === 'cart' && quote !== null;
  const phoneBar = inCart ? <PhoneCartBar onBack={() => setPane('catalog')} onClear={clearCart} /> : (
    <PhoneBar dot={off.cls} alert={status.rejectedEvents > 0} onMenu={() => setDialog('menu')}>
      {hasShift ? (
        <div className="phone-search">{scanInput}{query && <button aria-label="Qidiruvni tozalash" onClick={() => { setQuery(''); setResults([]); }}><Icon name="close" size={18} /></button>}{openCamera && !query && <button aria-label="Kamera bilan skanerlash" onClick={openCamera}><Icon name="scan" /></button>}</div>
      ) : <b className="grow phone-title">{status.config?.registerName ?? 'POS Med'}</b>}
    </PhoneBar>
  );
  // Ro'yxat savat ochilganda ham o'chirilmaydi (yashiriladi): qaytganda kassir o'sha joyida davom etadi.
  const phoneSale = (
    <>
      {inCart && <PhoneCart quote={quote} cart={cart} busy={busy} canPay={canPay} onUnits={(i, units) => updateLine(i, { units })} onRemove={removeLine} onRx={(i) => setDialog({ rx: i })} onScan={openCamera} onMore={() => { setQuery(''); setPane('catalog'); }} onHold={holdCart} onPay={() => setDialog('pay')} />}
      <div className="phone-scroll" hidden={inCart} onScroll={loadMoreOnScroll}>
        {list.length === 0 ? emptyNote : list.map((p) => (
          <PhoneProduct key={p.id} product={p} expiry={nearestExpiry(p)} lines={cart.filter((l) => l.productId === p.id)} detailed={searching} stock={stockText(p)} onAdd={() => addProduct(p)} onUnits={setLineUnits} />
        ))}
        {referenceRows}
        {moreNote}
      </div>
      {quote && !inCart && <PhoneCartButton count={cart.length} total={quote.total} blocking={quote.blocking} onClick={() => setPane('cart')} />}
    </>
  );
  const phoneMenu = (
    <PhoneMenu
      onClose={closeDialog}
      head={(
        <div className="phone-who">
          <div className="grow"><b>{status.cashier?.fullName}</b><div className="small muted">{status.config?.branchName} · {status.config?.registerName}</div></div>
          <div className="small"><span className={`dot ${off.cls}`} />{off.short}{status.pendingEvents > 0 && <div className="muted">navbatda: {status.pendingEvents}</div>}{status.rejectedEvents > 0 && <div className="phone-rejected">rad etilgan: {status.rejectedEvents}</div>}</div>
          {status.lastSyncError && <div className="small phone-rejected full">{status.lastSyncError}</div>}
        </div>
      )}
      quick={[
        { icon: 'receipt', label: 'Cheklar', onClick: () => setDialog('journal') },
        { icon: 'refund', label: 'Qaytarish', disabled: !hasShift, onClick: () => setDialog({ refund: undefined }) },
        { icon: 'pause', label: 'Kechiktirilgan', disabled: !hasShift, onClick: () => setDialog('held') },
        { icon: 'chart', label: 'X-hisobot', disabled: !hasShift, onClick: () => setDialog('xreport') },
      ]}
      sections={[
        { title: 'Naqd pul', items: cashMenu.slice(0, 3) },
        { title: 'Smena', items: shiftMenu.slice(1) },
        { title: 'Boshqa', items: [...cashMenu.slice(4), ...statusMenu.slice(-2)] },
      ]}
    />
  );

  const isObj = dialog !== null && typeof dialog === 'object';
  return (
    <div className={phone ? 'pos phone' : 'pos'}>
      {phone ? phoneBar : topbar}
      {strips}
      {!hasShift ? openShiftScreen : phone ? phoneSale : saleScreen}
      {dialog === 'menu' && phoneMenu}
      {dialog === 'camera' && CameraScanner && <Suspense fallback={null}><CameraScanner onClose={closeDialog} onScan={(code) => { closeDialog(); void submitQuery(code); }} /></Suspense>}

      {dialog === 'pay' && quote && (
        <PaymentDialog total={quote.total} connections={status.payments ?? null} onClose={closeDialog} onPaid={async (payments, correction) => {
          const result = await api<{ sale: { id: string }; receiptText: string; print: PrintResult | null }>('POST', '/checkout', { cart: { lines: cart }, payments, correction });
          clearCart();
          if (phone) setQuery(''); // telefonda «Yangi sotuv» bo'sh ro'yxatdan boshlanadi; keng ekranda qidiruv avvalgidek qoladi
          setDialog({ receipt: { saleId: result.sale.id, text: result.receiptText, print: result.print, done: { title: 'Chek urildi', total: quote.total, change: payments.reduce((a, p) => a + p.amount, 0) - quote.total, test: status.fiscal.ready && status.fiscal.mode === 'test' } } });
          void afterChange();
        }} />
      )}
      {isObj && 'receipt' in dialog && <ReceiptDialog receipt={dialog.receipt} onClose={closeDialog} />}
      {isObj && 'rx' in dialog && (
        <PrescriptionDialog value={cart[dialog.rx]?.prescription ?? null} onClose={closeDialog} onSave={(p) => { updateLine(dialog.rx, { prescription: p }); closeDialog(); }} />
      )}
      {isObj && 'refund' in dialog && <RefundDialog initialNumber={dialog.refund} onClose={closeDialog} onDone={(receipt) => { setDialog({ receipt }); void afterChange(); }} />}
      {dialog === 'held' && <HeldDialog onClose={closeDialog} onResume={(lines) => { void applyCart(lines); closeDialog(); }} hasCart={cart.length > 0} />}
      {dialog === 'journal' && <SalesJournalDialog hasShift={hasShift} onClose={closeDialog} onRefund={(number) => setDialog({ refund: number })} />}
      {(dialog === 'cashIn' || dialog === 'cashOut') && <CashDialog direction={dialog === 'cashIn' ? 'in' : 'out'} onClose={closeDialog} onChanged={refresh} />}
      {dialog === 'cashHistory' && <CashHistoryDialog onClose={closeDialog} onAdd={(d) => setDialog(d === 'in' ? 'cashIn' : 'cashOut')} />}
      {dialog === 'xreport' && <ShiftReportDialog onClose={closeDialog} onCloseShift={() => setDialog('closeShift')} />}
      {dialog === 'closeShift' && <CloseShiftDialog onClose={closeDialog} onChanged={refresh} />}
      {dialog === 'scannerTest' && <ScannerTestDialog onClose={closeDialog} />}
      {dialog === 'printer' && <PrinterSettingsDialog onClose={closeDialog} />}
      {dialog === 'server' && <ServerAddressDialog current={status.serverUrl ?? null} onClose={closeDialog} onChanged={afterChange} />}
      {dialog === 'shifts' && <ShiftsDialog onClose={closeDialog} onOpen={(shiftId) => setDialog({ shiftReport: shiftId })} />}
      {isObj && 'shiftReport' in dialog && <ShiftReportDialog shiftId={dialog.shiftReport} onClose={closeDialog} onBack={() => setDialog('shifts')} />}
    </div>
  );
}
