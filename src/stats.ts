import { readFile } from 'node:fs/promises';

const raw = await readFile('data/stats.jsonl', 'utf8').catch(() => '');
const all = raw.split('\n').filter(Boolean).map((l) => JSON.parse(l) as { before: number; after: number });
if (!all.length) {
  console.log('Завершённых разговоров пока нет');
} else {
  const avg = (f: (r: { before: number; after: number }) => number) =>
    (all.reduce((sum, r) => sum + f(r), 0) / all.length).toFixed(1);
  console.log(`Завершено: ${all.length}\nВ среднем до: ${avg((r) => r.before)}\nПосле: ${avg((r) => r.after)}`);
  console.log(`Стало легче: ${all.filter((r) => r.after < r.before).length} из ${all.length}`);
}
