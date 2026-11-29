/** Qidiruv matnini yagona ko'rinishga keltirish — kassa (lokal qidiruv) va tugun (dorilar ma'lumotnomasi) bir xil qoidani ishlatadi. */

const CYR: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'j', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p',
  р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'x', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sh', ъ: '', ы: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya',
  ў: 'o', қ: 'q', ғ: 'g', ҳ: 'h',
};

/** Kichik harf, kirill → lotin, tinish belgilarisiz. «Плавикс» ham, «plaviks» ham bir xil `plaviks` bo'ladi. */
export function normalizeSearch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[Ѐ-ӿ]/g, (ch) => CYR[ch] ?? ch)
    .replace(/[‘’ʻʼ`']/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
