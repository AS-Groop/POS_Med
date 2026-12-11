/** Qolgan `node:` modullarining kerakli qismi. Fayllar faqat ilovaning yopiq papkasida, papkasiz nom bilan. */
import { native } from '../native.ts';

const name = (path: string): string => path.split('/').pop()!;
export const existsSync = (path: string): boolean => native().fileExists(name(path));
export const mkdirSync = (): void => undefined;
export function readFileSync(path: string): string {
  const text = native().fileRead(name(path));
  if (text === null) throw new Error(`Fayl yo'q: ${name(path)}`);
  return text;
}
export const writeFileSync = (path: string, text: string): void => native().fileWrite(name(path), text);
export const dirname = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf('/')));

// `keystore.ts` (Windows DPAPI) importi uchun: Android'da kalitni Java tomoni (Android Keystore) saqlaydi.
const absent = (what: string) => (): never => {
  throw new Error(`${what} Android kassada yo'q`);
};
export const execFileSync = absent('execFileSync');
export const renameSync = absent('renameSync');
export const rmSync = absent('rmSync');
