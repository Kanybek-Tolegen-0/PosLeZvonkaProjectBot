export type Risk = 'none' | 'unsure' | 'crisis';

// Быстрый локальный фильтр. Срабатывает до ИИ и работает, даже если ИИ недоступен.
// \b в JS не понимает кириллицу, поэтому границы слов заданы явно.
const START = '(?<![а-я])';
const END = '(?![а-я])';

const CRISIS = [
  /суицид|самоуби|самоповрежд|селфхарм/,
  /поконч\S*\s+(с собой|с жизнью)/,
  /(убить|убью|убил[аи]?)\s+себя|себя\s+(убить|убью)/,
  /не\s+(хочу|хочется|буду)\s+(больше\s+)?жить|жить\s+(больше\s+)?не\s+(хочу|хочется)/,
  /(хочу|хочется|лучше\s+бы(\s+я)?)\s+(умереть|сдохнуть|умер(ла)?|сдох(ла)?)/,
  /(режу|порезал[а]?|порежу|резать)\s+(себя|себе|руки|вены)|вскр\S+\s+вены/,
  /(спрыгн|прыгн|выпрыгн|сброшусь)\S*\s+(с|из)\s+(крыш|окна|моста|балкон)/,
  /(причин|сдела)\S*\s+себе\s+(вред|больно)/,
  /(меня|мне)\s+(изнасил|насилу)/,
].map((r) => new RegExp(START + '(?:' + r.source + ')'));

const UNSURE = [
  /(бьет|бьют|избил|избива|ударил|ударит)/,
  /(боюсь|страшно)\s+(идти\s+|возвращаться\s+)?домой/,
  /(нет|не\s+вижу)\s+смысла(\s+жить)?/,
  /(хочу|хочется)\s+(исчезнуть|пропасть)/,
  /всем\s+(будет|было\s+бы)\s+лучше\s+без\s+меня/,
].map((r) => new RegExp(START + '(?:' + r.source + ')'));

const UNSURE_WORDS = [new RegExp(`${START}(?:убьют|убьет)${END}`)];

export const normalize = (text: string): string =>
  text.toLowerCase().replaceAll('ё', 'е').replace(/[^а-яa-z0-9]+/g, ' ').trim();

export const localRisk = (text: string): Risk => {
  const value = normalize(text);
  if (CRISIS.some((r) => r.test(value))) return 'crisis';
  if ([...UNSURE, ...UNSURE_WORDS].some((r) => r.test(value))) return 'unsure';
  return 'none';
};

const LEVEL: Record<Risk, number> = { none: 0, unsure: 1, crisis: 2 };

export const higherRisk = (a: Risk, b: Risk): Risk => (LEVEL[a] >= LEVEL[b] ? a : b);
