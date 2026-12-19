/**
 * Telefon va planshet uchun umumiy yordamchilar (kassa va boshqaruv paneli). Qoidalar: docs/DESIGN.md 8-bo'lim.
 * O'lcham chegaralari base.css dagi @media bilan bir xil bo'lishi shart.
 */
import { useEffect, useRef, useState } from 'react';

/** Telefon (≤ 640) va planshet (≤ 1024). */
export const PHONE = '(max-width: 640px)';
export const COMPACT = '(max-width: 1024px)';
/** Asosiy ko'rsatkich — barmoq (sensorli ekran). Sichqonchali noutbuk bunga kirmaydi. */
export const TOUCH = '(pointer: coarse) and (max-width: 1280px)';

/**
 * Sensorli qurilmada maydonga o'zicha fokus berilmaydi: ekran klaviaturasi chiqib, oynaning yarmini yopib qo'yadi.
 *
 * `TOUCH` dagi kenglik chegarasi (1280) katta sensorli kassa monitorlarini (Windows, klaviatura va skaner bilan) kompyuter deb
 * hisoblash uchun. Lekin yirik planshetlar ham undan keng bo'ladi: Samsung Tab A7 — 1333 px (2026-12-19 da aynan shu planshetda
 * qidiruv maydoni doim fokusda qolib, ekran klaviaturasi yopilmagan). Shuning uchun Android va iOS da kenglikka qaralmaydi —
 * ularda jismoniy klaviatura yo'q deb olinadi; faqat ko'rsatkich barmoq bo'lishi yetarli.
 */
export const isTouch = (): boolean =>
  window.matchMedia(TOUCH).matches || (window.matchMedia('(pointer: coarse)').matches && /Android|iPhone|iPad|iPod/.test(navigator.userAgent));

export function useMedia(query: string): boolean {
  const [on, setOn] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const update = () => setOn(m.matches);
    update();
    m.addEventListener('change', update);
    return () => m.removeEventListener('change', update);
  }, [query]);
  return on;
}

/**
 * Foydalanuvchi harakatini (klaviatura, sichqoncha, sensor) `everyMs` da ko'pi bilan bir marta bildiradi. Server sessiyasi
 * harakatsizlikda tugaydi; uzun shaklni to'ldirayotgan odamning sessiyasi esa tugab qolmasligi kerak.
 */
export function useActivity(report: () => void, everyMs = 60_000): void {
  const ref = useRef(report);
  ref.current = report;
  useEffect(() => {
    let last = Date.now();
    const on = () => {
      if (Date.now() - last < everyMs) return;
      last = Date.now();
      ref.current();
    };
    const events = ['keydown', 'pointerdown', 'wheel'] as const;
    for (const e of events) window.addEventListener(e, on, { capture: true, passive: true });
    return () => { for (const e of events) window.removeEventListener(e, on, { capture: true }); };
  }, [everyMs]);
}

const setAttr = (el: Element, name: string, value: string) => {
  if (el.getAttribute(name) !== value) el.setAttribute(name, value);
};

/** Bitta jadval: har bir katakka ustun nomi (`data-label`) va vazifasi (`data-cell`) yoziladi. */
export function labelTable(table: HTMLTableElement): void {
  const head = table.tHead?.rows[0];
  // Sarlavhasiz ("nom — qiymat") jadval va o'z tor ko'rinishi bor jadval (`no-cards`, masalan kassadagi savat) o'z holicha qoladi.
  if (!head || table.classList.contains('no-cards')) return;
  const labels: string[] = [];
  for (const th of head.cells) for (let k = 0; k < th.colSpan; k += 1) labels.push(th.textContent?.trim() ?? '');
  setAttr(table, 'data-cards', '');
  const titleAt = labels[0] === '#' ? 1 : 0;
  for (const body of table.tBodies) {
    for (const row of body.rows) {
      let col = 0;
      for (const td of row.cells) {
        const label = labels[col] ?? '';
        const kind = td.colSpan > 1 ? 'full' : col < titleAt ? 'skip' : col === titleAt ? 'title' : label === '' ? 'action' : 'value';
        setAttr(td, 'data-cell', kind);
        setAttr(td, 'data-label', label);
        col += td.colSpan;
      }
    }
  }
}

/**
 * Planshet: jadval o'z qutisiga sig'masa `data-wide` qo'yiladi va qatorlari kartochkaga aylanadi; sig'gani jadval holicha qoladi.
 * Bir marta kengligi aniqlangan jadval ekran o'lchami o'zgargunicha qayta o'lchanmaydi — aks holda sahifa aylanishi sakrab ketadi.
 */
function markWide(table: HTMLTableElement): void {
  const box = table.parentElement;
  if (!box || !table.hasAttribute('data-cards') || table.classList.contains('lines') || table.hasAttribute('data-wide')) return;
  if (window.matchMedia(PHONE).matches) return;
  const pad = getComputedStyle(box);
  if (table.offsetWidth > box.clientWidth - parseFloat(pad.paddingLeft) - parseFloat(pad.paddingRight) + 1) table.setAttribute('data-wide', '');
}

/**
 * Tor ekranda jadval qatorlari kartochkaga aylanadi (CSS: base.css, `table[data-cards]`). Ustun nomlari jadvalning o'z
 * sarlavhasidan olinadi, shuning uchun sahifalarda qo'shimcha kod yozilmaydi va yangi jadval ham o'zi moslashadi.
 * Ilova ildizida bir marta chaqiriladi; keng ekranda hech narsa qilmaydi.
 */
export function useTableCards(): void {
  const compact = useMedia(COMPACT);
  useEffect(() => {
    if (!compact) return;
    const dirty = new Set<HTMLTableElement>();
    let frame = 0;
    const flush = () => {
      frame = 0;
      for (const t of dirty) {
        if (!t.isConnected) continue;
        labelTable(t);
        markWide(t);
        // Ichki jadval (akkordeon) ochilsa, uni o'z ichiga olgan jadval ham kengayadi.
        const outer = t.parentElement?.closest('table');
        if (outer) markWide(outer);
      }
      dirty.clear();
    };
    const collect = (node: Node) => {
      if (!(node instanceof Element)) return;
      const own = node.closest('table');
      if (own) dirty.add(own);
      node.querySelectorAll('table').forEach((t) => dirty.add(t));
    };
    collect(document.body);
    flush();
    const observer = new MutationObserver((records) => {
      for (const r of records) {
        const own = (r.target instanceof Element ? r.target : r.target.parentElement)?.closest('table');
        if (own) dirty.add(own);
        r.addedNodes.forEach(collect);
      }
      if (dirty.size > 0 && frame === 0) frame = requestAnimationFrame(flush);
    });
    observer.observe(document.body, { childList: true, characterData: true, subtree: true });
    let width = window.innerWidth;
    const onResize = () => {
      if (window.innerWidth === width) return; // faqat balandlik o'zgardi (ekran klaviaturasi)
      width = window.innerWidth;
      document.querySelectorAll('table[data-wide]').forEach((t) => t.removeAttribute('data-wide'));
      collect(document.body);
      if (frame === 0) frame = requestAnimationFrame(flush);
    };
    window.addEventListener('resize', onResize);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', onResize);
      document.querySelectorAll('table[data-wide]').forEach((t) => t.removeAttribute('data-wide'));
      cancelAnimationFrame(frame);
    };
  }, [compact]);
}
