import { sequentialize } from '@grammyjs/runner';
import { Bot, InlineKeyboard, type Context } from 'grammy';

import { onButton, onText, start, type Deps, type Reply, type Result, type Session } from './flow.ts';
import * as t from './texts.ts';

const DAY = 24 * 60 * 60 * 1000;

interface Options extends Deps { token: string; aiDailyLimit: number }

export const createBot = ({ token, aiDailyLimit, ...deps }: Options): Bot => {
  const bot = new Bot(token);
  const sessions = new Map<number, { session: Session; at: number }>();
  const usage = new Map<number, { count: number; since: number }>();

  setInterval(() => {
    const now = Date.now();
    for (const [id, v] of sessions) if (now - v.at > DAY) sessions.delete(id);
    for (const [id, v] of usage) if (now - v.since > DAY) usage.delete(id);
  }, DAY / 24).unref();

  const send = async (ctx: Context, replies: Reply[]) => {
    for (const r of replies) {
      await ctx.reply(r.text, r.buttons && {
        reply_markup: InlineKeyboard.from(
          r.buttons.map((row) => row.map((b) => InlineKeyboard.text(b.text, b.data))),
        ),
      });
    }
  };

  const apply = async (ctx: Context, id: number, result: Result) => {
    sessions.set(id, { session: result.session, at: Date.now() });
    await send(ctx, result.replies);
  };

  const allowAi = (id: number): boolean => {
    const now = Date.now();
    const u = usage.get(id);
    if (!u || now - u.since > DAY) {
      usage.set(id, { count: 1, since: now });
      return aiDailyLimit > 0;
    }
    u.count += 1;
    return u.count <= aiDailyLimit;
  };

  // Сообщения одного ученика идут по порядку, разные ученики друг друга не ждут.
  bot.use(sequentialize((ctx) => ctx.chat?.id.toString()));

  // Личный разговор не должен случайно начаться в чате класса.
  const dm = bot.chatType('private');

  dm.command('start', (ctx) => apply(ctx, ctx.chat.id, start(deps.contacts)));
  dm.command('help', (ctx) => ctx.reply(t.help(deps.contacts)));
  dm.command('privacy', (ctx) => ctx.reply(t.privacy));
  dm.command('delete', (ctx) => {
    sessions.delete(ctx.chat.id);
    return ctx.reply(t.deleted);
  });

  dm.on('callback_query:data', async (ctx) => {
    const id = ctx.chat.id;
    const current = sessions.get(id)?.session;
    const result = current && onButton(current, ctx.callbackQuery.data, deps);
    if (!result) {
      await ctx.answerCallbackQuery(current ? t.staleButton : 'Разговор завершён. Нажми /start');
      return;
    }
    await ctx.answerCallbackQuery();
    await ctx.editMessageReplyMarkup().catch(() => undefined);
    await apply(ctx, id, result);
  });

  dm.on('message:text', async (ctx) => {
    const id = ctx.chat.id;
    await ctx.replyWithChatAction('typing').catch(() => undefined);
    const session = sessions.get(id)?.session ?? { state: 'entry' };
    const limited: Deps = {
      ...deps,
      assess: async (...args) => (allowAi(id) ? deps.assess(...args) : null),
    };
    await apply(ctx, id, await onText(session, ctx.message.text, limited));
  });

  dm.on('message', (ctx) => ctx.reply(t.onlyText));

  bot.catch(async (err) => {
    const cause = err.error;
    console.error('Ошибка бота:', cause instanceof Error ? cause.constructor.name : 'unknown');
    await err.ctx.reply(t.failure).catch(() => undefined);
  });

  return bot;
};
