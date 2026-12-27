import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Update } from 'grammy/types';
import { createBot } from '../src/bot.ts';

const setup = (aiDailyLimit = 10) => {
  const sent: { method: string; payload: any }[] = [];
  let aiCalls = 0;
  const bot = createBot({
    token: '1:test', contacts: ['ТЕСТ 000'], aiDailyLimit, record: () => undefined,
    assess: async () => { aiCalls += 1; return { risk: 'none', reply: 'ответ ИИ' }; },
  });
  bot.botInfo = { id: 1, is_bot: true, first_name: 'b', username: 'b_bot' } as typeof bot.botInfo;
  bot.api.config.use(async (_prev, method, payload) => {
    sent.push({ method, payload });
    return { ok: true, result: true } as any; // в сеть ничего не уходит
  });
  let id = 0;
  const user = { id: 5, is_bot: false, first_name: 'u' };
  const message = (text: string, type = 'private') => ({
    message_id: ++id, date: 1, from: user, chat: { id: 5, type, first_name: 'u' }, text,
    ...(text.startsWith('/') && { entities: [{ type: 'bot_command', offset: 0, length: text.length }] }),
  });
  const say = (text: string, type?: string) =>
    bot.handleUpdate({ update_id: ++id, message: message(text, type) } as unknown as Update);
  const press = (data: string) => bot.handleUpdate({
    update_id: ++id, callback_query: { id: '1', from: user, chat_instance: '1', data, message: message('x') },
  } as unknown as Update);
  const texts = () => sent.filter((s) => s.method === 'sendMessage').map((s) => s.payload.text as string);
  return { say, press, texts, sent, ai: () => aiCalls };
};

test('команды, кнопки и текст доходят до сценария', async () => {
  const b = setup();
  await b.say('/start');
  await b.press('entry:exam');
  await b.press('emotion:anger');
  await b.press('before:n3');
  await b.say('я завалил');
  assert.ok(b.texts().includes('ответ ИИ'));
  await b.say('/help');
  assert.match(b.texts().at(-1)!, /ТЕСТ 000/);
});

test('в группах бот молчит', async () => {
  const b = setup();
  await b.say('/start', 'group');
  await b.say('не хочу жить', 'group');
  assert.equal(b.sent.length, 0);
});

test('после /delete старая кнопка не работает', async () => {
  const b = setup();
  await b.say('/start');
  await b.say('/delete');
  const before = b.texts().length;
  await b.press('entry:exam');
  assert.equal(b.texts().length, before);
});

test('лимит отключает ИИ, но не кризисный фильтр', async () => {
  const b = setup(1);
  await b.say('привет');
  await b.say('ещё');
  assert.equal(b.ai(), 1);
  await b.say('не хочу жить');
  assert.match(b.texts().at(-1)!, /ТЕСТ 000/);
});
