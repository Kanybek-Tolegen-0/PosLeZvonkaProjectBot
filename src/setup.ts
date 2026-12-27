import { readFile, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';

import { Api, GrammyError } from 'grammy';

// npm start вызывает настройку с этим флагом: если всё уже заполнено, вопросов не будет.
if (process.argv.includes('--if-needed')) {
  const current = await readFile('.env', 'utf8').catch(() => '');
  const filled = (key: string) => new RegExp(`^${key}=(?!""$)\\S.*$`, 'm').test(current);
  if (filled('BOT_TOKEN') && filled('CRISIS_CONTACTS')) process.exit(0);
  console.log('Бот ещё не настроен. Ответьте на два вопроса, и он запустится.\n');
}

// Ввод токена не отображается, чтобы он не остался в истории терминала.
let hidden = false;
const output = new Writable({
  write(chunk, _encoding, done) {
    if (!hidden) process.stdout.write(chunk);
    done();
  },
});
const rl = createInterface({ input: process.stdin, output, terminal: process.stdin.isTTY });
const lines = rl[Symbol.asyncIterator]();

const ask = async (question: string, secret = false): Promise<string> => {
  process.stdout.write(question);
  hidden = secret;
  const { value, done } = await lines.next();
  hidden = false;
  if (secret) process.stdout.write('\n');
  if (done) {
    console.log('\nНастройка прервана, файл .env не изменён');
    process.exit(1);
  }
  return String(value).trim();
};

const askToken = async (): Promise<{ token: string; username: string }> => {
  for (;;) {
    const token = await ask('Вставьте токен от @BotFather и нажмите Enter (на экране он не появится): ', true);
    if (!/^\d+:[\w-]{30,}$/.test(token)) {
      console.log('Это не похоже на токен. Он выглядит так: 1234567890:AAH... Скопируйте его целиком.');
      continue;
    }
    try {
      return { token, username: (await new Api(token).getMe()).username ?? '' };
    } catch (error) {
      console.log(
        error instanceof GrammyError
          ? 'Telegram не принял этот токен. Скопируйте его из @BotFather ещё раз.'
          : 'Нет связи с Telegram. Проверьте интернет и вставьте токен ещё раз.',
      );
    }
  }
};

const { token, username } = await askToken();
console.log(`Токен подходит, ваш бот: @${username}`);

let contacts = '';
while (!/\d/.test(contacts)) {
  contacts = await ask('Телефон помощи, например «Телефон доверия: номер» (несколько через |): ');
  if (!/\d/.test(contacts)) console.log('Нужен хотя бы один номер.');
}
rl.close();

const set = (env: string, key: string, value: string): string => {
  const line = `${key}="${value.replaceAll('"', '')}"`;
  const pattern = new RegExp(`^${key}=.*$`, 'm');
  return pattern.test(env) ? env.replace(pattern, () => line) : `${env.trimEnd()}\n${line}\n`;
};

const env = await readFile('.env', 'utf8').catch(() => readFile('.env.example', 'utf8'));
await writeFile('.env', set(set(env, 'BOT_TOKEN', token), 'CRISIS_CONTACTS', contacts), { mode: 0o600 });
console.log('Готово, настройки сохранены. Бот запускается командой npm start');
