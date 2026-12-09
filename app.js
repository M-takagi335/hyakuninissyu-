import { advanceDaily, advanceRandom, change, ids, mistakeIds, nextWork, read, score, syncStorage, today } from './state.js';

const main = document.querySelector('main');
const nav = [...document.querySelectorAll('nav a')];
const escape = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const dateLabel = date => new Intl.DateTimeFormat('ja-JP', {
  dateStyle: 'full', timeZone: 'Asia/Tokyo',
}).format(new Date(date + 'T00:00:00+09:00'));
const fetchData = async path => {
  const response = await fetch(path);
  if (!response.ok) throw new Error(path);
  return response.json();
};

let poems;
let extras = null;
let selectedDate;
let renderCount = 0;
let displayedQuestion;
const quizModes = { all: '全100首モード', daily: '日めくり復習モード', mistakes: '間違えた問題の復習' };
const workId = id => 'ogura-' + id;
const poemById = id => poems[id - 1];
const work = id => id.startsWith('ogura-') ? poemById(Number(id.slice(6))) : extras?.find(poem => poem.id === id);
const viewed = () => new Set(read('daily').history.map(item => item.id));
const groups = (mode, state) => {
  if (mode === 'mistakes') return [mistakeIds(state.answers).filter(id => work(id))];
  const positive = mode === 'daily' ? [...viewed()] : ids;
  return [positive.map(workId), (extras ?? []).map(item => item.id)];
};

function verse(poem) {
  return `<div class="poem" role="img" aria-label="${escape(poem.lines.join(' '))}">${poem.lines.map(line =>
    `<span aria-hidden="true">${escape(line)}</span>`).join('')}</div>`;
}

function head(poem, details = false) {
  return `<div class="poem-head">
    ${poem.id && Number.isInteger(poem.id) ? `<p class="number">第 ${poem.id} 首</p>` : ''}
    ${verse(poem)}
    <p class="author">${details && poem.authorReading
      ? `<ruby>${escape(poem.author)}<rp>（</rp><rt>${escape(poem.authorReading)}</rt><rp>）</rp></ruby>`
      : escape(poem.author || '作者不詳')}</p>
    ${details && poem.reading ? `<p class="reading">${escape(poem.reading)}</p>` : ''}
  </div>`;
}

function notes(poem, details = false) {
  return `<div class="notes">
    ${poem.meaning ? `<section><h2>簡単な意味</h2><p>${escape(poem.meaning)}</p></section>` : ''}
    ${poem.commentary ? `<section><h2>詳しい解説</h2><p>${escape(poem.commentary)}</p></section>` : ''}
    <section><h2>出典</h2><p><a href="${escape(poem.sourceUrl)}" target="_blank" rel="noopener">${escape(poem.source)}</a></p></section>
    ${details ? `<p class="tags">${[poem.season, poem.theme].filter(Boolean).map(escape).join(' ・ ')}</p>` : ''}
  </div>`;
}

const card = (poem, details) => `<article class="card">${head(poem, details)}${notes(poem, details)}</article>`;
const button = (action, label, options = {}) => `<button type="button" data-action="${action}"${options.primary ? ' class="primary"' : ''}${options.disabled ? ' disabled' : ''}>${label}</button>`;
const row = (poem, meta, context) => `<a class="row" href="#poem/${poem.id}/${context}">
  <span class="number">${poem.id}</span><span class="verse">${escape(poem.lines.join('　'))}</span>
  <span class="meta">${escape(poem.author)}${meta ? ' ・ ' + escape(meta) : ''}</span></a>`;

function dailyPage(state) {
  const current = state.history.at(-1);
  if (!current) return '<p>日めくりを準備しています…</p>';
  return `<p class="date"><time datetime="${current.date}">${dateLabel(current.date)}</time></p>
    <h1>今日の一首</h1>${card(poemById(current.id))}
    <section class="panel"><h2>鑑賞進捗</h2>
    <p>${state.round}周目 ・ ${state.position} / 100首 ・ あと${100 - state.position}首</p>
    <progress value="${state.position}" max="100" aria-label="今の周回の鑑賞進捗"></progress></section>`;
}

function randomPage(state) {
  const poem = poemById(state.history[state.cursor]);
  if (!poem) return '<p>次の一首を準備しています…</p>';
  return `<h1>ランダム鑑賞</h1><div class="actions">
    ${button('random-prev', '前の一首', { disabled: state.cursor === 0 })}
    ${button('random-next', '次の一首', { primary: true })}
    </div>${card(poem)}`;
}

function detailPage(poem, context) {
  const link = id => '#poem/' + id + '/' + context;
  return `<div class="actions"><a href="#${context}">${context === 'history' ? '履歴' : '歌番号一覧'}に戻る</a></div>
    <h1>第${poem.id}首</h1>${card(poem, true)}
    <div class="actions">
      ${poem.id > 1 ? `<a class="button" href="${link(poem.id - 1)}">前の歌番号</a>` : ''}
      ${poem.id < 100 ? `<a class="button" href="${link(poem.id + 1)}">次の歌番号</a>` : ''}
    </div>`;
}

function stats(answers, title) {
  const s = score(answers);
  return `<section class="panel"><h2>${title}</h2>
    <p>総回答 ${s.total} ・ 正解 ${s.correct} ・ 不正解 ${s.wrong}</p>
    <p>正解率 ${s.percent}% ・ 連続正解 ${s.streak} ・ 最高 ${s.best}</p></section>`;
}

function quizPage(state, page) {
  const session = state.session;
  const poem = session && work(session.id);
  if (page === 'stats') return `<h1>クイズの成績</h1>
    ${stats(state.answers, '全期間')}${session ? stats(state.answers.slice(session.start), '今回のクイズ') : ''}
    <a class="button" href="#quiz">クイズへ戻る</a>`;
  if (!extras?.length) return '<h1>クイズ</h1><p>クイズの作品データを読み込めませんでした。</p><button data-action="retry">再読み込み</button>';
  if (page !== 'play' || !poem) {
    const dailyCount = viewed().size;
    const mistakes = groups('mistakes', state)[0].length;
    return `<h1>百人一首クイズ</h1><p>この歌は、小倉百人一首にある？</p>
      <div class="panel">
        ${poem ? `<p><a class="button primary" href="#quiz/play">途中のクイズを続ける</a></p>` : ''}
        <p>${button('quiz-all', quizModes.all)}</p>
        <p>${button('quiz-daily', quizModes.daily, { disabled: !dailyCount })} <span class="muted">${dailyCount}首を鑑賞済み</span></p>
        <p>${button('quiz-mistakes', quizModes.mistakes, { disabled: !mistakes })} <span class="muted">${mistakes ? mistakes + '件' : '復習する問題はありません'}</span></p>
        <a class="button" href="#quiz/stats">成績確認</a>
      </div>`;
  }
  const s = score(state.answers.slice(session.start));
  displayedQuestion = session;
  const result = session.result;
  const positive = session.id.startsWith('ogura-');
  const more = session.mode !== 'mistakes' || groups('mistakes', state)[0].length > 0;
  return `<p class="date">${quizModes[session.mode]}</p><h1>第${session.number}問</h1>
    <p class="muted">正解 ${s.correct} ・ 正解率 ${s.percent}% ・ 連続正解 ${s.streak}</p>
    <article class="card">
      ${result ? head(poem) : `<div class="poem-head">${verse(poem)}</div>`}
      ${result ? `<div class="panel"><p class="result ${result.correct ? '' : 'wrong'}" role="status">${result.correct ? '正解' : '不正解'} ・ 百人一首に${positive ? 'ある' : 'ない'}歌です。</p></div>${notes(poem)}` : ''}
    </article>
    ${result ? `<div class="actions">${more ? button('quiz-next', '次の問題', { primary: true }) : '<p>復習する問題はすべて終わりました。</p>'}</div>`
      : `<div class="actions answers">${button('answer-yes', '百人一首にある')}${button('answer-no', '百人一首にない')}</div>`}
    <div class="actions"><a class="button" href="#quiz/stats">成績</a>${button('quiz-end', 'クイズを終了')}</div>`;
}

async function render({ moveFocus = false } = {}) {
  if (!poems) return;
  const version = ++renderCount;
  const [page, value, backlink] = location.hash.slice(1).split('/');
  const context = backlink === 'history' ? 'history' : 'list';
  const section = page === 'poem' ? context : ['random', 'list', 'quiz', 'history'].includes(page) ? page : 'daily';
  displayedQuestion = undefined;
  let content;
  if (section === 'daily') {
    selectedDate = today();
    const state = await change('daily', draft => advanceDaily(draft, selectedDate));
    content = dailyPage(state);
  } else if (section === 'random') {
    const current = await change('random', state => { if (!state.history.length) advanceRandom(state); });
    content = randomPage(current);
  } else if (section === 'quiz') {
    content = quizPage(read('quiz'), value);
  } else if (page === 'poem' && ids.includes(Number(value))) {
    content = detailPage(poemById(Number(value)), context);
  } else if (section === 'history') {
    const history = [...read('daily').history].reverse();
    content = `<h1>日めくり履歴</h1>${history.length
      ? history.map(item => row(poemById(item.id), dateLabel(item.date), 'history')).join('')
      : '<p>まだ鑑賞した歌はありません。</p>'}`;
  } else {
    const seen = viewed();
    content = `<h1>歌番号一覧</h1>${poems.map(poem => row(poem, seen.has(poem.id) ? '鑑賞済み' : '未鑑賞', 'list')).join('')}`;
  }
  if (version !== renderCount) return;
  main.innerHTML = content;
  for (const link of nav) {
    if (link.hash === '#' + section) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (moveFocus) {
    window.scrollTo(0, 0);
    main.focus({ preventScroll: true });
  }
}

function newQuestion(state, mode, continuing = false) {
  const previous = state.session?.id;
  const id = nextWork(state, mode, groups(mode, state), previous);
  if (id) state.session = {
    id, mode, result: null,
    start: continuing ? state.session.start : state.answers.length,
    number: continuing ? state.session.number + 1 : 1,
  };
}

main.addEventListener('click', async event => {
  const control = event.target.closest('button[data-action]');
  if (!control || control.disabled) return;
  const { action } = control.dataset;
  control.disabled = true;
  if (action === 'retry') return location.reload();
  if (action === 'random-prev' || action === 'random-next') {
    await change('random', state => {
      if (action === 'random-next') advanceRandom(state);
      else state.cursor = Math.max(0, state.cursor - 1);
    });
  } else if (action.startsWith('answer-')) {
    const displayed = displayedQuestion;
    await change('quiz', state => {
      const session = state.session;
      if (!session || session.result || session.id !== displayed?.id || session.number !== displayed.number
        || session.start !== displayed.start || session.mode !== displayed.mode) return;
      const choice = action === 'answer-yes';
      const expected = session.id.startsWith('ogura-');
      const answer = { id: session.id, at: new Date().toISOString(), choice, expected, correct: choice === expected, mode: session.mode };
      state.answers.push(answer);
      session.result = answer;
    });
  } else if (action === 'quiz-end') {
    await change('quiz', state => { state.session = null; });
    location.hash = 'quiz';
  } else if (action === 'quiz-next') {
    await change('quiz', state => {
      if (state.session?.result) newQuestion(state, state.session.mode, true);
    });
  } else {
    const mode = action.slice(5);
    await change('quiz', state => newQuestion(state, mode));
    location.hash = 'quiz/play';
  }
  await render({ moveFocus: action === 'quiz-next' || action.startsWith('random-') });
  if (action.startsWith('answer-')) {
    const result = main.querySelector('.result');
    if (result) {
      result.tabIndex = -1;
      result.focus();
    }
  }
});

const refreshDate = () => {
  if (selectedDate !== today() && ['', '#daily'].includes(location.hash)) void render();
};
window.addEventListener('hashchange', () => void render({ moveFocus: true }));
window.addEventListener('storage', event => { if (syncStorage(event)) void render(); });
document.addEventListener('visibilitychange', refreshDate);
setInterval(refreshDate, 1000);

fetchData('./quiz-poems.json').then(data => {
  if (Array.isArray(data) && data.every(item => item?.id && item.lines?.length === 5)) extras = data;
}).catch(() => {}).finally(() => {
  if (location.hash.startsWith('#quiz')) void render();
});

try {
  const data = await fetchData('./poems.json');
  if (!Array.isArray(data) || data.length !== 100 || !data.every((poem, i) =>
    poem.id === i + 1 && poem.lines?.length === 5 && poem.meaning && poem.commentary)) throw new Error('invalid poems');
  poems = data;
  await render();
} catch {
  main.innerHTML = '<h1>百人一首ひめくり</h1><p>百人一首のデータを読み込めませんでした。</p><button data-action="retry">再読み込み</button>';
}
