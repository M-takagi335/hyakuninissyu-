export const ids = Array.from({ length: 100 }, (_, index) => index + 1);
const prefix = 'hyakunin-himekuri/v1/';
const keys = ['daily', 'random', 'quiz'];
const memory = new Map();
const tokyo = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' });
export const today = (date = new Date()) => tokyo.format(date);

export function shuffle(items, previous) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }
  if (result.length > 1 && result[0] === previous) {
    const other = 1 + Math.floor(Math.random() * (result.length - 1));
    [result[0], result[other]] = [result[other], result[0]];
  }
  return result;
}

const defaults = {
  daily: () => ({ order: shuffle(ids), position: 0, round: 1, history: [] }),
  random: () => ({ pending: shuffle(ids), history: [], cursor: -1 }),
  quiz: () => ({ answers: [], decks: {}, session: null }),
};
const isId = id => Number.isInteger(id) && id >= 1 && id <= 100;
const isDate = date => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date);
const isMode = mode => ['all', 'daily', 'mistakes'].includes(mode);
const isWork = id => typeof id === 'string' && /^[a-z0-9-]+$/.test(id);
const isAnswer = a => a && isWork(a.id) && isMode(a.mode) && typeof a.correct === 'boolean'
  && typeof a.choice === 'boolean' && typeof a.expected === 'boolean' && typeof a.at === 'string';
const valid = {
  daily: s => s.order?.length === 100 && new Set(s.order).size === 100 && s.order.every(isId)
    && Number.isInteger(s.round) && s.round > 0 && Number.isInteger(s.position) && s.position >= 0 && s.position <= 100
    && Array.isArray(s.history) && s.history.length === (s.round - 1) * 100 + s.position
    && s.history.every(item => item && isId(item.id) && isDate(item.date))
    && s.order.slice(0, s.position).every((id, i) => id === s.history[s.history.length - s.position + i].id),
  random: s => Array.isArray(s.pending) && s.pending.every(isId) && new Set(s.pending).size === s.pending.length
    && Array.isArray(s.history) && s.history.every(isId)
    && Number.isInteger(s.cursor) && s.cursor >= (s.history.length ? 0 : -1) && s.cursor < s.history.length,
  quiz: s => Array.isArray(s.answers) && s.answers.every(isAnswer)
    && s.decks && typeof s.decks === 'object' && Object.values(s.decks).every(deck => Array.isArray(deck) && deck.every(isWork))
    && (s.session === null || (s.session && isMode(s.session.mode) && isWork(s.session.id)
      && Number.isInteger(s.session.start) && s.session.start >= 0 && s.session.start <= s.answers.length
      && Number.isInteger(s.session.number) && s.session.number > 0
      && (s.session.result === null || isAnswer(s.session.result)))),
};

function notice(message) {
  const box = globalThis.document?.querySelector('#storage-notice');
  if (box) {
    box.textContent = message;
    box.hidden = false;
  }
}

export function read(key) {
  if (memory.has(key)) return structuredClone(memory.get(key));
  try {
    const raw = localStorage.getItem(prefix + key);
    if (raw === null) return defaults[key]();
    const state = JSON.parse(raw);
    if (!state || !valid[key](state)) throw new Error('invalid state');
    return state;
  } catch {
    notice('保存データを読み込めません。このタブで一時的に利用できます。');
    const fallback = defaults[key]();
    memory.set(key, fallback);
    return structuredClone(fallback);
  }
}

export async function change(key, update) {
  const run = () => {
    const state = read(key);
    const before = JSON.stringify(state);
    update(state);
    const after = JSON.stringify(state);
    if (before === after) return state;
    if (memory.has(key)) memory.set(key, state);
    else {
      try {
        localStorage.setItem(prefix + key, after);
      } catch {
        memory.set(key, state);
        notice('このブラウザに保存できません。このタブで一時的に利用できます。');
      }
    }
    return state;
  };
  return globalThis.navigator?.locks ? navigator.locks.request(prefix + key, run) : run();
}

export function syncStorage(event) {
  return keys.some(key => event.key === prefix + key);
}

export function advanceDaily(state, date) {
  const latest = state.history.at(-1);
  if (latest?.date >= date) return;
  if (state.position === ids.length) {
    state.order = shuffle(ids, latest.id);
    state.position = 0;
    state.round++;
  }
  state.history.push({ date, id: state.order[state.position] });
  state.position++;
}

export function advanceRandom(state) {
  if (state.cursor === state.history.length - 1) {
    if (!state.pending.length) state.pending = shuffle(ids, state.history.at(-1));
    state.history.push(state.pending.shift());
  }
  state.cursor++;
}

export function mistakeIds(answers) {
  const mistakes = new Set();
  for (const answer of answers) {
    if (answer.correct) {
      if (answer.mode === 'mistakes') mistakes.delete(answer.id);
    } else mistakes.add(answer.id);
  }
  return [...mistakes];
}

export function nextWork(state, mode, groups, previous) {
  const pools = mode === 'mistakes' ? [groups[0]] : groups;
  const decks = pools.map((pool, index) => {
    const key = mode + '-' + index;
    const played = (state.decks[key] ?? []).filter(id => pool.includes(id));
    const remaining = pool.filter(id => !played.includes(id));
    return { key, played: remaining.length ? played : [], remaining: remaining.length ? remaining : pool };
  });
  const available = decks.filter(deck => deck.remaining.some(id => id !== previous));
  const candidates = available.length ? available : decks.filter(deck => deck.remaining.length);
  const deck = candidates[Math.floor(Math.random() * candidates.length)];
  if (!deck) return undefined;
  const work = shuffle(deck.remaining, previous)[0];
  state.decks[deck.key] = [...deck.played, work];
  return work;
}

export function score(answers) {
  let correct = 0;
  let streak = 0;
  let best = 0;
  for (const answer of answers) {
    if (answer.correct) {
      correct++;
      streak++;
      best = Math.max(best, streak);
    } else streak = 0;
  }
  const total = answers.length;
  return { total, correct, wrong: total - correct, percent: total ? Math.round(100 * correct / total) : 0, streak, best };
}
