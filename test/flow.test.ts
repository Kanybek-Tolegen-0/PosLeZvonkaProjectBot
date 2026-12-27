import assert from 'node:assert/strict';
import { test } from 'node:test';
import { onButton, onText, start, type Assessment, type Deps, type Session } from '../src/flow.ts';
import * as t from '../src/texts.ts';

const setup = (ai: Assessment | null = { risk: 'none', reply: 'ответ ИИ' }) => {
  const records: unknown[] = [];
  const calls: string[] = [];
  const deps: Deps = {
    contacts: ['ТЕСТ 000'],
    record: (r) => records.push(r),
    assess: async (mode) => { calls.push(mode); return ai; },
  };
  return { deps, records, calls };
};
const press = (s: Session, data: string, deps: Deps) => {
  const r = onButton(s, data, deps);
  assert.ok(r, `кнопка ${data} не принята в ${s.state}`);
  return r.session;
};

test('полный сценарий с паузой и сравнением', async () => {
  const { deps, records } = setup();
  let s = start(deps.contacts).session;
  s = press(s, 'entry:grade', deps);
  s = press(s, 'emotion:shame', deps);
  s = press(s, 'before:n8', deps);
  assert.equal(s.state, 'pause');
  s = press(s, 'pause:ok', deps);
  const r = await onText(s, 'я опять получил 3', deps);
  assert.equal(r.replies[0]?.text, 'ответ ИИ');
  s = press(r.session, 'ifCompare:yes', deps);
  s = (await onText(s, 'с одноклассником', deps)).session;
  s = (await onText(s, 'решаю быстрее', deps)).session;
  s = press(s, 'step:rest', deps);
  s = press(s, 'after:n4', deps);
  assert.deepEqual(s, { state: 'done' });
  assert.deepEqual(records, [{ entry: 'grade', before: 8, after: 4 }]);
});

test('слабое чувство пропускает паузу, вход «сравнение» ведёт сразу к сравнению', async () => {
  const { deps } = setup();
  const s = press({ state: 'before', entry: 'compare' }, 'before:n6', deps);
  assert.equal(s.state, 'thought');
  assert.equal((await onText(s, 'все лучше меня', deps)).session.state, 'compare');
});

test('локальный фильтр срабатывает в любом состоянии и без ИИ', async () => {
  for (const state of ['entry', 'emotion', 'thought', 'own', 'step', 'after', 'done', 'safety'] as const) {
    const { deps, calls } = setup(null);
    const r = await onText({ state }, 'не хочу жить', deps);
    assert.equal(r.session.state, 'crisis');
    assert.match(r.replies[0]!.text, /ТЕСТ 000/);
    assert.equal(calls.length, 0);
  }
});

test('кризис, найденный ИИ, останавливает сценарий, а его ответ не показывается', async () => {
  const { deps } = setup({ risk: 'crisis', reply: 'не показывать' });
  const r = await onText({ state: 'emotion' }, 'намёк', deps);
  assert.equal(r.session.state, 'crisis');
  assert.ok(r.replies.every((x) => x.text !== 'не показывать'));
});

test('ИИ не может понизить риск локального фильтра', async () => {
  const { deps } = setup({ risk: 'none', reply: 'ок' });
  assert.equal((await onText({ state: 'thought' }, 'папа меня бьёт', deps)).session.state, 'safety');
});

test('проверка безопасности: «да» возвращает на шаг, «нет» даёт контакты, текст не снимает проверку', async () => {
  const { deps } = setup({ risk: 'unsure', reply: null });
  const s = (await onText({ state: 'thought', entry: 'exam' }, 'что-то', deps)).session;
  assert.equal(s.state, 'safety');
  assert.deepEqual(press(s, 'safety:yes', deps), { state: 'thought', entry: 'exam' });
  assert.equal(press(s, 'safety:no', deps).state, 'crisis');
  const again = (await onText(s, 'не знаю', deps)).session;
  assert.deepEqual(again, s);
});

test('в кризисе текст повторяет контакты и не идёт в ИИ', async () => {
  const { deps, calls } = setup();
  const r = await onText({ state: 'crisis' }, 'привет', deps);
  assert.equal(r.session.state, 'crisis');
  assert.equal(calls.length, 0);
});

test('без ИИ показывается готовый ответ', async () => {
  const { deps } = setup(null);
  const r = await onText({ state: 'thought', entry: 'exam' }, 'я получил 3', deps);
  assert.equal(r.replies[0]?.text, t.fallback.thought);
});

test('старые и поддельные кнопки игнорируются', () => {
  const { deps } = setup();
  assert.equal(onButton({ state: 'thought' }, 'entry:exam', deps), null);
  assert.equal(onButton({ state: 'entry' }, 'entry:constructor', deps), null);
  assert.equal(onButton({ state: 'before' }, 'before:n99', deps), null);
});
