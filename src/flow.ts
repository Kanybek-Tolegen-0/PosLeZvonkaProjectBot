import { higherRisk, localRisk, type Risk } from './safety.ts';
import * as t from './texts.ts';

export type TextState = 'thought' | 'compare' | 'own';
export type State =
  | 'entry' | 'emotion' | 'before' | 'pause' | 'ifCompare' | 'step' | 'after' | 'done'
  | 'safety' | 'crisis' | TextState;

export interface Session {
  state: State;
  /** Куда вернуться после проверки безопасности. */
  resume?: State;
  entry?: t.Entry;
  emotion?: t.Emotion;
  before?: number;
}

export interface Button { text: string; data: string }
export interface Reply { text: string; buttons?: Button[][] }

export interface Assessment { risk: Risk; reply: string | null }
/** null означает, что ИИ недоступен: остаются локальный фильтр и готовые тексты. */
export type Assess = (
  mode: TextState | 'check',
  text: string,
  session: Session,
) => Promise<Assessment | null>;

export interface Deps {
  assess: Assess;
  contacts: string[];
  record: (r: { entry: t.Entry; before: number; after: number }) => void;
}

export interface Result { session: Session; replies: Reply[] }

const rows = (state: State, options: Record<string, string>, perRow = 1): Button[][] => {
  const all = Object.entries(options).map(([k, text]) => ({ text, data: `${state}:${k}` }));
  return Array.from({ length: Math.ceil(all.length / perRow) }, (_, i) =>
    all.slice(i * perRow, (i + 1) * perRow),
  );
};

const scale = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`n${i + 1}`, `${i + 1}`]));

const isTextState = (s: State): s is TextState => s === 'thought' || s === 'compare' || s === 'own';

/** Вопрос текущего шага. */
export const prompt = (s: Session, contacts: string[]): Reply => {
  switch (s.state) {
    case 'entry': return { text: t.welcome, buttons: rows('entry', t.entries) };
    case 'emotion': return { text: t.askEmotion, buttons: rows('emotion', t.emotions, 2) };
    case 'before': return { text: t.askBefore, buttons: rows('before', scale, 5) };
    case 'pause': return { text: t.pause, buttons: rows('pause', { ok: 'Готово, дальше' }) };
    case 'thought': return { text: t.askThought[s.entry ?? 'grade'] };
    case 'ifCompare': return { text: t.askIfCompare, buttons: rows('ifCompare', { yes: 'Да', no: 'Нет' }, 2) };
    case 'compare': return { text: t.askCompare };
    case 'own': return { text: t.askOwn };
    case 'step': return { text: t.askStep, buttons: rows('step', t.steps) };
    case 'after': return { text: t.askAfter, buttons: rows('after', scale, 5) };
    case 'safety':
      return { text: t.safetyCheck, buttons: rows('safety', { yes: 'Да, я в безопасности', no: 'Нет или не уверен(а)' }) };
    case 'crisis':
      return { text: t.crisis(contacts), buttons: rows('crisis', { safe: 'Я сейчас в безопасности' }) };
    case 'done': return { text: 'Начать заново: /start' };
  }
};

export const start = (contacts: string[]): Result => {
  const session: Session = { state: 'entry' };
  return { session, replies: [prompt(session, contacts)] };
};

const go = (s: Session, state: State, deps: Deps, before?: string): Result => {
  const session = { ...s, state };
  const next = prompt(session, deps.contacts);
  return { session, replies: before ? [{ text: before }, next] : [next] };
};

/** Возвращает null, если кнопка осталась от прошлого шага. */
export const onButton = (s: Session, data: string, deps: Deps): Result | null => {
  const [state, value = ''] = data.split(':');
  if (state !== s.state) return null;

  switch (s.state) {
    case 'entry':
      if (!Object.hasOwn(t.entries, value)) return null;
      return go({ ...s, entry: value as t.Entry }, 'emotion', deps);
    case 'emotion':
      if (!Object.hasOwn(t.emotions, value)) return null;
      return go({ ...s, emotion: value as t.Emotion }, 'before', deps, t.emotionReply[value as t.Emotion]);
    case 'before': {
      if (!Object.hasOwn(scale, value)) return null;
      const before = Number(scale[value]);
      return go({ ...s, before }, before >= 7 ? 'pause' : 'thought', deps);
    }
    case 'pause': return go(s, 'thought', deps);
    case 'ifCompare': return go(s, value === 'yes' ? 'compare' : 'step', deps);
    case 'step':
      if (!Object.hasOwn(t.steps, value)) return null;
      return go(s, 'after', deps, t.stepReply[value as t.Step]);
    case 'after': {
      if (!Object.hasOwn(scale, value) || !s.entry || !s.before) return null;
      const after = Number(scale[value]);
      deps.record({ entry: s.entry, before: s.before, after });
      return { session: { state: 'done' }, replies: [{ text: t.finish(s.before, after) }] };
    }
    case 'safety': {
      if (value !== 'yes') return go(s, 'crisis', deps);
      const { resume = 'entry', ...rest } = s;
      return go(rest as Session, resume, deps, 'Спасибо, что ответил(а). Если что-то изменится, контакты здесь: /help');
    }
    case 'crisis': return { session: { state: 'done' }, replies: [{ text: t.afterCrisis }] };
    default: return null;
  }
};

export const onText = async (s: Session, text: string, deps: Deps): Promise<Result> => {
  // После кризисного сообщения свободного чата нет: повторяем контакты.
  if (s.state === 'crisis') return go(s, 'crisis', deps);

  const local = localRisk(text);
  if (local === 'crisis') return go(s, 'crisis', deps);

  const ai = await deps.assess(isTextState(s.state) ? s.state : 'check', text, s);
  const risk = higherRisk(local, ai?.risk ?? 'none');

  if (risk === 'crisis') return go(s, 'crisis', deps);
  // Любой текст вместо ответа «да, в безопасности» не считается подтверждением.
  if (s.state === 'safety') return go(s, 'safety', deps);
  if (risk === 'unsure') return go({ ...s, resume: s.state }, 'safety', deps);

  if (!isTextState(s.state)) {
    if (s.state === 'done') return start(deps.contacts);
    return go(s, s.state, deps, s.state === 'entry' ? undefined : t.useButtons);
  }

  const reply = ai?.reply || t.fallback[s.state];
  if (s.state === 'thought') return go(s, s.entry === 'compare' ? 'compare' : 'ifCompare', deps, reply);
  if (s.state === 'compare') return go(s, 'own', deps, reply);
  return go(s, 'step', deps, reply);
};
