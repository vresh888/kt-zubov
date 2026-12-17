// Большие вымышленные КТ для проверки на телефоне: npx vite-node scripts/make-samples.ts
// Файлы кладутся в dev-samples/ (не попадают в git и в сборку), кнопки «Большое КТ» берут их оттуда при npm run dev.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fakeArchive } from '../src/dev/fakeJaw';

mkdirSync('dev-samples', { recursive: true });
for (const [file, N, id, name] of [['big-400.zip', 400, 'DEMO-400', 'Проверка^Большое КТ'], ['big-520.zip', 520, 'DEMO-520', 'Проверка^Очень большое КТ']] as const) {
  const t = Date.now();
  const zip = fakeArchive({ N, id, name });
  writeFileSync('dev-samples/' + file, zip);
  console.log(file, (zip.length / 1048576).toFixed(0) + ' MB', ((Date.now() - t) / 1000).toFixed(0) + ' s');
}
