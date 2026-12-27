import { appendFile, mkdir } from 'node:fs/promises';

import { run } from '@grammyjs/runner';

import { createAssess } from './ai.ts';
import { createBot } from './bot.ts';

const token = process.env.BOT_TOKEN?.trim();
const contacts = (process.env.CRISIS_CONTACTS ?? '').split('|').map((c) => c.trim()).filter(Boolean);

if (!token) throw new Error('Заполните BOT_TOKEN в файле .env');
if (!contacts.length) throw new Error('Заполните CRISIS_CONTACTS в .env: без телефонов помощи бот не запускается');

const limit = Number(process.env.AI_DAILY_LIMIT || 60);
if (!Number.isInteger(limit) || limit < 0) throw new Error('AI_DAILY_LIMIT должен быть целым числом от 0');

await mkdir('data', { recursive: true });

const bot = createBot({
  token,
  contacts,
  aiDailyLimit: limit,
  assess: createAssess(),
  record: (r) => {
    const line = JSON.stringify({ day: new Date().toISOString().slice(0, 10), ...r });
    appendFile('data/stats.jsonl', `${line}\n`).catch(() => console.error('Не удалось записать статистику'));
  },
});

await bot.api.setMyCommands([
  { command: 'start', description: 'Начать разговор' },
  { command: 'help', description: 'Живая помощь' },
  { command: 'privacy', description: 'Что с моими данными' },
  { command: 'delete', description: 'Стереть разговор' },
]);

const runner = run(bot);
console.log('Бот запущен');
const stop = () => { if (runner.isRunning()) void runner.stop(); };
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
