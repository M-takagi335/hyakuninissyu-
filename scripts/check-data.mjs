import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const load = async name => JSON.parse(await readFile(new URL('../' + name, import.meta.url), 'utf8'));
const [ogura, quiz] = await Promise.all([load('poems.json'), load('quiz-poems.json')]);
const normalize = text => text.normalize('NFKC')
  .replace(/[ァ-ヶ]/g, char => String.fromCharCode(char.charCodeAt(0) - 96))
  .replace(/國/g, '国').replace(/濱/g, '浜').replace(/戀/g, '恋').replace(/聲/g, '声')
  .replace(/ゐ/g, 'い').replace(/ゑ/g, 'え').replace(/舊/g, '旧').replace(/獨/g, '独')
  .normalize('NFD').replace(/[\p{M}\p{Z}\p{P}\p{S}]/gu, '');
const compact = lines => normalize(lines.join(''));

function similarity(left, right) {
  let last = Array.from({ length: right.length + 1 }, (_, i) => i);
  for (let i = 0; i < left.length; i++) {
    const current = [i + 1];
    for (let j = 0; j < right.length; j++) {
      current.push(Math.min(current[j] + 1, last[j + 1] + 1, last[j] + Number(left[i] !== right[j])));
    }
    last = current;
  }
  return 1 - last.at(-1) / Math.max(left.length, right.length);
}

assert.equal(ogura.length, 100);
assert.equal(new Set(quiz.map(poem => poem.id)).size, quiz.length);
assert(quiz.length > 0);
for (const [index, poem] of ogura.entries()) {
  assert.equal(poem.id, index + 1);
  assert.equal(poem.upper + ' ' + poem.lower, poem.lines.join(' '));
  for (const key of ['author', 'authorReading', 'reading', 'meaning', 'commentary', 'source', 'sourceUrl']) assert(poem[key], `第${poem.id}首 ${key}`);
}
for (const poem of [...ogura, ...quiz]) {
  assert.equal(poem.lines.length, 5);
  assert(poem.lines.every(line => line && !/\s/.test(line)));
}
const normalizedOgura = ogura.map(poem => ({ id: poem.id, text: compact(poem.lines), reading: normalize(poem.reading) }));
const seenTexts = new Set();
const seenReadings = new Set();
for (const poem of quiz) {
  assert.equal(poem.type, '短歌');
  assert.equal(poem.inOgura, false);
  assert(poem.number && poem.sourceUrl && poem.collection);
  const text = compact(poem.lines);
  const reading = normalize(poem.reading);
  assert(!seenTexts.has(text), `本文の重複 ${poem.id}`);
  assert(!reading || !seenReadings.has(reading), `読みの重複 ${poem.id}`);
  seenTexts.add(text);
  if (reading) seenReadings.add(reading);
  for (const other of normalizedOgura) {
    assert(similarity(text, other.text) < 0.72 && (!reading || similarity(reading, other.reading) < 0.72),
      `要確認 ${poem.id} ↔ 百人一首 ${other.id}`);
  }
}

const sources = new Map([
  [240235, ['小倉百人一首', 'ogura.html']],
  [132757, ['古今和歌集/巻一', 'kokin1.html']],
  [209599, ['新古今和歌集/巻第四', 'shinkokin4.html']],
  [215278, ['万葉集/第三巻', 'manyo3.html']],
  [214722, ['金槐和歌集/卷之下', 'kinkai3.html']],
]);
const tagless = html => html.replace(/<br\b[^>]*>/gi, ' ').replace(/<[^>]*>/g, '')
  .replace(/&(?:nbsp|#160);/g, ' ').replace(/&(?:gt|lt);/g, '').trim();
const rev = poem => Number(new URL(poem.sourceUrl).searchParams.get('oldid'));
const offline = process.argv[2] === '--from' ? process.argv[3] : null;
if (process.argv.includes('--online') || offline) {
  for (const [revision, [title, filename]] of sources) {
    const source = async () => {
      if (offline) return readFile(join(offline, filename), 'utf8');
      const url = new URL('https://ja.wikisource.org/w/index.php');
      url.searchParams.set('title', title);
      url.searchParams.set('oldid', revision);
      const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
      assert(response.ok, `${title} HTTP ${response.status}`);
      return response.text();
    };
    const html = await source();
    if (revision === 240235) {
      const records = [...html.matchAll(/<tr\b[^>]*>\s*<th\b.*?<\/tr>/gs)]
        .map(match => [...match[0].matchAll(/<td\b[^>]*>(.*?)<\/td>/gs)].map(cell => tagless(cell[1])))
        .filter(cells => cells.length === 4 && /（.*）/.test(cells[0]));
      assert.equal(records.length, 100, title);
      for (const [index, [text, author]] of records.entries()) {
        const poem = ogura[index];
        const expected = poem.id === 46 ? '由良の戸をわたる舟人楫をたえ行方もしらぬ戀の道かな' : poem.lines.join('');
        assert.equal(normalize(text.split('（')[0]), normalize(expected), `本文 第${poem.id}首`);
        assert.equal(normalize(author.split('（')[0]), normalize(poem.id === 5 ? '猿丸太夫' : poem.author), `作者 第${poem.id}首`);
      }
    } else {
      const paragraphs = [...html.matchAll(/<p\b[^>]*>(.*?)<\/p>/gs)].map(match => tagless(match[1]));
      for (const poem of quiz.filter(item => rev(item) === revision)) {
        if (revision === 214722) {
          const number = String(poem.number).replace(/./g, digit => '〇一二三四五六七八九'[digit]);
          const row = [...html.matchAll(/<tr\b[^>]*>(.*?)<\/tr>/gs)]
            .map(match => [...match[1].matchAll(/<td\b[^>]*>(.*?)<\/td>/gs)].map(cell => tagless(cell[1])))
            .find(cells => cells[0] === '（' + number + '）');
          assert(row, `出典歌番号 ${poem.id}`);
          const displayed = row[1].replace(/（[^）]+）/g, '');
          assert(similarity(normalize(displayed), compact(poem.lines)) >= 0.70, `出典本文 ${poem.id}`);
        } else if (revision === 215278) {
          const index = paragraphs.indexOf('[歌番号]03/' + String(poem.number).padStart(4, '0'));
          const record = paragraphs.slice(index + 1, index + 8);
          assert(index >= 0 && record.includes('[仮名]' + poem.reading)
            && record.some(line => line === '[訓読]' + poem.lines.join('')), `出典本文 ${poem.id}`);
        } else {
          const index = paragraphs.indexOf(String(poem.number).padStart(5, '0'));
          const sourceReading = paragraphs.slice(index + 1, index + 5).find(line => line.includes('－'));
          assert(index >= 0 && sourceReading && similarity(normalize(sourceReading), normalize(poem.reading)) >= 0.90,
            `出典読み ${poem.id}`);
        }
      }
    }
  }
}
console.log(`百人一首 ${ogura.length}首 / クイズ用の短歌 ${quiz.length}首`);
