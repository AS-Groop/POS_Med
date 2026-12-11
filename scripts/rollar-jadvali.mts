/** docs/XAVFSIZLIK-ROLLAR.md ni qayta yaratadi: npx tsx scripts/rollar-jadvali.mts (xotiradagi baza, ishlab turgan dasturga tegmaydi). */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { accessMatrix, renderMatrix } from '../apps/server/test/access-matrix.ts';

const file = fileURLToPath(new URL('../docs/XAVFSIZLIK-ROLLAR.md', import.meta.url));
const matrix = { tugun: await accessMatrix('tugun'), markaz: await accessMatrix('markaz') };
writeFileSync(file, renderMatrix(matrix));
console.log(`${file}: tugun ${matrix.tugun.length}, markaz ${matrix.markaz.length} ta yo'l`);
