// Imita o que usamos do Google: OAuth, pastas, espaço e envio retomável.
import http from 'node:http';
import { createHash, randomUUID } from 'node:crypto';

export async function iniciarDriveFalso({ porta = 0, guardarBytes = true } = {}) {
  const estado = {
    arquivos: new Map(), sessoes: new Map(), pedidos: [],
    espaco: { limit: String(2e12), usage: '0' },
    tokenInvalido: false, tamanhoErrado: false, atrasoCriar: 0,
    derrubarApos: null, // bytes aceitos na próxima parte antes de cortar a conexão
    perderRespostaFinal: false,
    recusarInteiro: false, // o envio em segundo plano falha de vez
    lentidao: 0, // ms de espera por pedaço recebido
    listaQuebrada: false, porPagina: 1000, // ao listar o que há em uma pasta
    respostasVelhas: 0, // logo após uma queda, o Google ainda não conta o que recebeu e responde como antes
  };
  let relogio = Date.now();
  const servidor = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    estado.pedidos.push({ metodo: req.method, caminho: url.pathname, auth: req.headers.authorization, origem: req.headers.origin });
    const json = (status, corpo, extra = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', ...extra });
      res.end(corpo === undefined ? '' : JSON.stringify(corpo));
    };
    const lerCorpo = async () => { const p = []; for await (const c of req) p.push(c); return Buffer.concat(p); };

    if (url.pathname === '/token') {
      const corpo = new URLSearchParams((await lerCorpo()).toString());
      if (estado.tokenInvalido) return json(400, { error: 'invalid_grant' });
      return json(200, {
        access_token: 'token-falso', expires_in: 3600,
        ...(corpo.get('grant_type') === 'authorization_code' ? { refresh_token: 'refresh-falso' } : {}),
      });
    }

    // Envio direto do navegador: sem Authorization, com CORS da origem que abriu a sessão.
    const idSessao = url.searchParams.get('upload_id');
    if (url.pathname === '/upload/drive/v3/files' && idSessao) {
      const s = estado.sessoes.get(idSessao);
      if (!s) { await lerCorpo(); return json(404, { error: 'not found' }); }
      const cors = req.headers.origin && req.headers.origin === s.origem
        ? { 'access-control-allow-origin': s.origem, 'access-control-expose-headers': 'Content-Length, Content-Type' } : {};
      if (req.method === 'OPTIONS') {
        res.writeHead(200, { ...cors, 'access-control-allow-methods': 'PUT', 'access-control-allow-headers': 'content-range, content-type' });
        return res.end();
      }
      const final = () => {
        const f = estado.arquivos.get(s.arquivoId);
        return json(200, { id: f.id, size: f.size }, cors);
      };
      const parcial = () => {
        const velha = estado.respostasVelhas > 0;
        if (velha) estado.respostasVelhas -= 1;
        res.writeHead(308, { ...cors, ...(s.recebido && !velha ? { range: `bytes=0-${s.recebido - 1}` } : {}) });
        res.end();
      };
      const faixa = req.headers['content-range'] ?? '';
      if (/^bytes \*\/\d+$/.test(faixa)) { await lerCorpo(); return s.arquivoId ? final() : parcial(); }
      // Sem faixa (segundo plano): o arquivo vem inteiro do começo, e o Google troca o que já tinha.
      if (req.method === 'POST' && !faixa && estado.recusarInteiro) { await lerCorpo(); return json(403, { error: 'recusado' }, cors); }
      if (req.method === 'POST' && !faixa) { s.recebido = 0; s.partes = []; s.resumo = createHash('sha256'); }
      const m = req.method === 'POST' && !faixa ? [0, 0, 0, s.tamanho] : /^bytes (\d+)-(\d+)\/(\d+)$/.exec(faixa);
      if (!m || Number(m[1]) > s.recebido || Number(m[3]) !== s.tamanho) { await lerCorpo(); return json(400, { error: 'faixa' }, cors); }
      const corte = estado.derrubarApos;
      let aceitos = 0;
      let repetidos = s.recebido - Number(m[1]); // o navegador pode reenviar do começo sozinho: o Google ignora o que já tem
      try { for await (let c of req) {
        if (repetidos) { const pular = Math.min(repetidos, c.length); repetidos -= pular; c = c.subarray(pular); }
        if (corte !== null) c = c.subarray(0, Math.max(0, corte - aceitos));
        if (guardarBytes) s.partes.push(c);
        s.resumo.update(c);
        if (estado.lentidao) await new Promise((r) => { setTimeout(r, estado.lentidao); });
        aceitos += c.length; s.recebido += c.length;
        if (corte !== null && aceitos >= corte) { estado.derrubarApos = null; return req.socket.destroy(); }
      } } catch { return undefined; } // quem enviava desligou
      if (s.recebido < s.tamanho) return parcial();
      const id = randomUUID();
      s.arquivoId = id;
      estado.arquivos.set(id, { ...s.meta, id, size: String(s.recebido - (estado.tamanhoErrado ? 1 : 0)), bytes: Buffer.concat(s.partes), sha256Checksum: s.resumo.digest('hex'), createdTime: new Date(relogio++).toISOString() });
      if (estado.perderRespostaFinal) { estado.perderRespostaFinal = false; return req.socket.destroy(); }
      return final();
    }

    if (req.headers.authorization !== 'Bearer token-falso') { await lerCorpo(); return json(401, { error: 'auth' }); }
    if (url.pathname === '/upload/drive/v3/files' && req.method === 'POST') {
      const meta = JSON.parse((await lerCorpo()).toString());
      if (!estado.arquivos.has(meta.parents[0])) return json(404, { error: 'pasta' });
      const id = randomUUID();
      estado.sessoes.set(id, { meta, origem: req.headers.origin, tamanho: Number(req.headers['x-upload-content-length']), recebido: 0, partes: [], resumo: createHash('sha256') });
      return json(200, undefined, { location: `http://${req.headers.host}/upload/drive/v3/files?uploadType=resumable&upload_id=${id}` });
    }
    if (url.pathname === '/drive/v3/about') return json(200, { storageQuota: estado.espaco, user: { emailAddress: 'midia@exemplo.com' } });
    if (url.pathname === '/drive/v3/files' && req.method === 'GET') {
      const pasta = /^'([^']+)' in parents and trashed=false/.exec(url.searchParams.get('q'))?.[1];
      if (pasta) { // conteúdo de uma pasta, em páginas
        if (estado.listaQuebrada) return json(500, { error: 'lista' });
        const inicio = Number(url.searchParams.get('pageToken') ?? 0);
        const fim = inicio + Math.min(estado.porPagina, Number(url.searchParams.get('pageSize')));
        const dentro = [...estado.arquivos.values()].filter((f) => !f.trashed && f.parents?.includes(pasta));
        return json(200, {
          files: dentro.slice(inicio, fim).map(({ name, size, sha256Checksum }) => ({ name, size, sha256Checksum })),
          ...(fim < dentro.length ? { nextPageToken: String(fim) } : {}),
        });
      }
      const valor = /key='plenus' and value='([^']+)'/.exec(url.searchParams.get('q'))?.[1];
      const files = [...estado.arquivos.values()]
        .filter((f) => !f.trashed && f.appProperties?.plenus === valor)
        .sort((a, b) => a.createdTime.localeCompare(b.createdTime))
        .map(({ id, name, createdTime }) => ({ id, name, createdTime }));
      return json(200, { files });
    }
    if (url.pathname === '/drive/v3/files' && req.method === 'POST') {
      const meta = JSON.parse((await lerCorpo()).toString());
      const f = { ...meta, id: randomUUID(), createdTime: new Date(relogio++).toISOString() };
      if (estado.atrasoCriar) await new Promise((r) => setTimeout(r, estado.atrasoCriar));
      estado.arquivos.set(f.id, f);
      return json(200, { id: f.id, createdTime: f.createdTime });
    }
    const id = /^\/drive\/v3\/files\/([\w-]+)$/.exec(url.pathname)?.[1];
    if (id && req.method === 'PATCH') {
      Object.assign(estado.arquivos.get(id), JSON.parse((await lerCorpo()).toString()));
      return json(200, { id });
    }
    await lerCorpo();
    return json(404, { error: 'rota' });
  });
  servidor.on('clientError', (_e, s) => s.destroy());
  await new Promise((r) => servidor.listen(porta, '127.0.0.1', r));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  return {
    base, estado,
    ativos: () => [...estado.arquivos.values()].filter((f) => !f.trashed),
    fechar: () => { servidor.closeAllConnections(); return new Promise((r) => servidor.close(r)); },
  };
}
