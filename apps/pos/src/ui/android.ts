/**
 * Android ilovasidagi interfeys (docs/ANDROID.md). Kassir ekrani kompyuterdagi bilan bitta kod; farqi — yadroga so'rov HTTP emas,
 * ilova ko'prigi orqali boradi. `ANDROID` yig'ishda qotiriladi: kompyuter yig'masiga bu yerdagi kod va kamera tushmaydi.
 */
export const ANDROID = import.meta.env.MODE === 'android';

interface KassaUi { call(id: number, method: string, url: string, body: string | null): void }
const scope = window as unknown as { KassaUi: KassaUi; __kassaReply: (id: number, status: number, json: string) => void; __kassaBack: () => boolean };

const waiting = new Map<number, (r: Response) => void>();
let nextId = 1;

/** Yadroga so'rov: `fetch('/api/...')` o'rnida, xuddi shunday `Response` qaytaradi. */
export function bridgeFetch(url: string, init: { method: string; body?: string }): Promise<Response> {
  return new Promise((resolve) => {
    const id = nextId++;
    waiting.set(id, resolve);
    scope.KassaUi.call(id, init.method, url, init.body ?? null);
  });
}

export function installAndroid(): void {
  scope.__kassaReply = (id, status, json) => {
    waiting.get(id)?.(new Response(json, { status }));
    waiting.delete(id);
  };
  // Telefonning «orqaga» tugmasi: ochiq oyna yopiladi, savatdan ro'yxatga qaytiladi; boshqa holatda ilova fonga o'tadi.
  scope.__kassaBack = () => {
    if (document.querySelector('.modal, .camera')) {
      const esc = { key: 'Escape', bubbles: true };
      (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', esc));
      return true;
    }
    const back = document.querySelector<HTMLButtonElement>('[data-back]');
    back?.click();
    return Boolean(back);
  };
}
