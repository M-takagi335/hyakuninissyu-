import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const types = new Map([
  ['index.html', 'text/html'],
  ['style.css', 'text/css'],
  ['app.js', 'text/javascript'],
  ['state.js', 'text/javascript'],
  ['poems.json', 'application/json'],
  ['quiz-poems.json', 'application/json'],
]);

const port = Number(process.env.HIMEKURI_PORT ?? 4173);
createServer(async (request, response) => {
  const name = request.url.split('?')[0].slice(1) || 'index.html';
  const type = types.get(name);
  if (!type) {
    response.writeHead(404).end();
    return;
  }
  try {
    const body = await readFile(new URL('../' + name, import.meta.url));
    response.writeHead(200, { 'Content-Type': type + '; charset=utf-8' }).end(body);
  } catch {
    response.writeHead(500).end();
  }
}).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}`));
