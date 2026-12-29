// Sobe a página com um Google Drive de mentira, para testar sem conta nenhuma.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from '../src/index.js';
import { iniciarDriveFalso } from '../test/drive-falso.js';

const PORTA = 8790;
const raiz = fileURLToPath(new URL('../public', import.meta.url));
const tipos = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const drive = await iniciarDriveFalso({ porta: 8791, guardarBytes: false });
// A mesma política de segurança do site, para um bloqueio aparecer já aqui.
const politica = /Content-Security-Policy: (.+)/.exec(await readFile(join(raiz, '_headers'), 'utf8'))[1].trim()
  .replace('https://www.googleapis.com', drive.base);
const env = { GOOGLE_API: drive.base, GOOGLE_TOKEN_URL: `${drive.base}/token`, GOOGLE_REFRESH_TOKEN: 'x', CHAVE_LINK: 'teste' };

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORTA}`);
  if (url.pathname === '/simular/drive') { // o que há no Drive falso, em caminhos
    const f = drive.estado.arquivos;
    const caminho = (a) => (a.parents ? `${caminho(f.get(a.parents[0]))}/${a.name}` : a.name);
    return res.end(JSON.stringify(drive.ativos().map((a) => ({ caminho: caminho(a), size: a.size }))));
  }
  if (url.pathname === '/simular/cortar') { drive.estado.derrubarApos = Number(url.searchParams.get('bytes')); drive.estado.respostasVelhas = Number(url.searchParams.get('velhas')); return res.end('ok'); }
  if (url.pathname === '/simular/recusar') { drive.estado.recusarInteiro = true; return res.end('ok'); }
  if (url.pathname === '/simular/lento') { drive.estado.lentidao = Number(url.searchParams.get('ms')); return res.end('ok'); }
  if (url.pathname.startsWith('/api/')) {
    const partes = []; for await (const p of req) partes.push(p);
    const r = await worker.fetch(new Request(url, { method: req.method, headers: req.headers, body: partes.length ? Buffer.concat(partes) : undefined }), env);
    res.writeHead(r.status, Object.fromEntries(r.headers));
    return res.end(Buffer.from(await r.arrayBuffer()));
  }
  const arquivo = join(raiz, normalize(url.pathname === '/' ? '/index.html' : extname(url.pathname) ? url.pathname : `${url.pathname}.html`));
  try {
    const corpo = await readFile(arquivo);
    res.writeHead(200, { 'content-type': `${tipos[extname(arquivo)] ?? 'application/octet-stream'}; charset=utf-8`, 'cache-control': 'no-store', 'content-security-policy': politica });
    res.end(corpo);
  } catch { res.writeHead(404).end('nada aqui'); }
}).listen(PORTA, () => console.log(`Simulação em http://localhost:${PORTA}/#teste`));
