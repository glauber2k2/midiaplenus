import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { criarDrive } from '../src/drive.js';
import worker from '../src/index.js';
import { onRequest } from '../functions/api/[[rota]].js';
import { iniciarDriveFalso } from './drive-falso.js';

const CHAVE = 'chave-do-link-de-teste-123';
let drive, env;
beforeEach(async () => {
  drive = await iniciarDriveFalso();
  env = {
    GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'segredo-cliente', GOOGLE_REFRESH_TOKEN: 'segredo-refresh',
    CHAVE_LINK: CHAVE, GOOGLE_API: drive.base, GOOGLE_TOKEN_URL: `${drive.base}/token`,
  };
});
afterEach(() => drive.fechar());

async function chamar(rota, corpo, { chave = CHAVE, metodo = corpo ? 'POST' : 'GET' } = {}) {
  const r = await worker.fetch(new Request(`https://upload.exemplo${rota}`, {
    method: metodo, headers: { 'x-chave': chave, 'content-type': 'application/json' },
    body: corpo ? (typeof corpo === 'string' ? corpo : JSON.stringify(corpo)) : undefined,
  }), env);
  const texto = await r.text();
  assert.ok(!/segredo|token-falso/.test(texto), 'resposta não pode conter segredos');
  return { status: r.status, json: texto ? JSON.parse(texto) : null };
}
const video = (pastaId, tamanho = 1000) => ({ pastaId, nome: 'louvor.mov', mime: 'video/quicktime', tamanho });
const novaSessao = async (tamanho) => {
  const { json } = await chamar('/api/pastas', { tipo: 'story', data: '2026-12-20' });
  return (await chamar('/api/envios', video(json.pastaId, tamanho))).json.sessao;
};
const put = (sessao, bytes, ini, total) => fetch(sessao, {
  method: 'PUT', body: bytes, headers: { 'content-range': `bytes ${ini}-${ini + bytes.length - 1}/${total}` },
});

test('só responde a quem tem o link da equipe', async () => {
  assert.equal((await chamar('/api/acesso')).status, 204);
  assert.equal((await chamar('/api/acesso', null, { chave: 'errada' })).status, 401);
  assert.equal((await chamar('/api/pastas', { tipo: 'story', data: '2026-12-20' }, { chave: '' })).status, 401);
  assert.equal(drive.estado.pedidos.length, 0);
  env.CHAVE_LINK = undefined;
  assert.equal((await chamar('/api/acesso', null, { chave: '' })).status, 500);
});

test('cria Upload Plenus / ano / tipo / data e depois reaproveita', async () => {
  const a = await chamar('/api/pastas', { tipo: 'captacao', data: '2026-12-20' });
  const b = await chamar('/api/pastas', { tipo: 'captacao', data: '2026-12-20' });
  assert.equal(a.status, 200);
  assert.equal(a.json.pastaId, b.json.pastaId);
  const porId = drive.estado.arquivos;
  const data = porId.get(a.json.pastaId), tipo = porId.get(data.parents[0]);
  const ano = porId.get(tipo.parents[0]), raiz = porId.get(ano.parents[0]);
  assert.deepEqual([raiz.name, ano.name, tipo.name, data.name], ['Upload Plenus', '2026', 'Horizontal', '2026-12-20']);
  assert.equal(drive.ativos().length, 4);
});

test('separa os anos', async () => {
  await chamar('/api/pastas', { tipo: 'story', data: '2025-12-20' });
  await chamar('/api/pastas', { tipo: 'story', data: '2026-01-03' });
  assert.deepEqual(drive.ativos().map((f) => f.name).sort(), ['2025', '2025-12-20', '2026', '2026-01-03', 'Stories', 'Stories', 'Upload Plenus']);
});

test('aproveita a pasta principal antiga, com nome novo, sem mexer no que já estava nela', async () => {
  const pasta = (id, name, marca, pai) => drive.estado.arquivos.set(id, {
    id, name, appProperties: { plenus: marca }, parents: pai && [pai], createdTime: '2026-01-01T00:00:00.000Z',
  });
  pasta('raiz-antiga', 'Uploads dos Voluntários', 'raiz');
  pasta('tipo-antigo', 'Story', 'tipo:story', 'raiz-antiga');
  pasta('data-antiga', '2026-12-20', 'data:story:2026-12-20', 'tipo-antigo');
  const { json } = await chamar('/api/pastas', { tipo: 'story', data: '2026-12-20' });
  const porId = drive.estado.arquivos;
  assert.notEqual(json.pastaId, 'data-antiga');
  assert.equal(porId.get(porId.get(porId.get(json.pastaId).parents[0]).parents[0]).parents[0], 'raiz-antiga');
  assert.equal(porId.get('raiz-antiga').name, 'Upload Plenus');
  assert.deepEqual([porId.get('tipo-antigo').name, porId.get('data-antiga').parents[0]], ['Story', 'tipo-antigo']);
});

test('respeita o nome que a equipe deu à pasta principal', async () => {
  drive.estado.arquivos.set('raiz', { id: 'raiz', name: 'Cultos', appProperties: { plenus: 'raiz' }, createdTime: '2026-01-01T00:00:00.000Z' });
  await chamar('/api/pastas', { tipo: 'story', data: '2026-12-20' });
  assert.equal(drive.estado.arquivos.get('raiz').name, 'Cultos');
});

test('recusa tipo e data inválidos', async () => {
  assert.equal((await chamar('/api/pastas', { tipo: 'constructor', data: '2026-12-20' })).status, 400);
  assert.equal((await chamar('/api/pastas', { tipo: 'story', data: '2999-01-01' })).status, 400);
  assert.equal((await chamar('/api/pastas', '{quebrado')).status, 400);
  assert.equal((await chamar('/api/pastas', 'null')).status, 400);
});

test('pedidos simultâneos terminam na mesma pasta, sem duplicatas', async () => {
  drive.estado.atrasoCriar = 20;
  const rs = await Promise.all(Array.from({ length: 5 }, () => chamar('/api/pastas', { tipo: 'story', data: '2026-12-20' })));
  assert.equal(new Set(rs.map((r) => r.json.pastaId)).size, 1);
  assert.deepEqual(drive.ativos().map((f) => f.appProperties.plenus).sort(), ['ano:2026', 'dia:story:2026-12-20', 'raiz', 'tipo:2026:story']);
});

test('abre o envio com a origem da página e grava na pasta certa', async () => {
  const sessao = await novaSessao(5);
  assert.equal(drive.estado.pedidos.find((p) => p.metodo === 'POST' && p.caminho.startsWith('/upload/')).origem, 'https://upload.exemplo');
  assert.equal((await put(sessao, Buffer.from('abcde'), 0, 5)).status, 200);
  const r = await chamar('/api/envios/situacao', { sessao, tamanho: 5 });
  assert.deepEqual(r.json, { completo: true, recebido: 5 });
  const f = drive.ativos().find((x) => x.name === 'louvor.mov');
  assert.equal(drive.estado.arquivos.get(f.parents[0]).name, '2026-12-20');
});

test('informa quanto já chegou, inclusive zero', async () => {
  const sessao = await novaSessao(10);
  assert.deepEqual((await chamar('/api/envios/situacao', { sessao, tamanho: 10 })).json, { completo: false, recebido: 0 });
  await put(sessao, Buffer.from('abcd'), 0, 10).catch(() => {});
  assert.deepEqual((await chamar('/api/envios/situacao', { sessao, tamanho: 10 })).json, { completo: false, recebido: 4 });
});

test('acusa arquivo que chegou com tamanho diferente', async () => {
  drive.estado.tamanhoErrado = true;
  const sessao = await novaSessao(5);
  await put(sessao, Buffer.from('abcde'), 0, 5);
  assert.equal((await chamar('/api/envios/situacao', { sessao, tamanho: 5 })).status, 502);
});

test('vídeo cancelado que chegou mesmo assim vai para a lixeira, e só ele', async () => {
  const [cancelado, outro] = [await novaSessao(5), await novaSessao(5)];
  assert.deepEqual((await chamar('/api/envios/descartar', { sessao: cancelado, tamanho: 5 })).json, { descartado: false });
  await put(cancelado, Buffer.from('abcde'), 0, 5);
  await put(outro, Buffer.from('fghij'), 0, 5);
  assert.deepEqual((await chamar('/api/envios/descartar', { sessao: cancelado, tamanho: 5 })).json, { descartado: true });
  const videos = [...drive.estado.arquivos.values()].filter((f) => f.name === 'louvor.mov');
  assert.deepEqual(videos.map((f) => [f.bytes.toString(), Boolean(f.trashed)]), [['abcde', true], ['fghij', false]]);
  const sumiu = `${drive.base}/upload/drive/v3/files?uploadType=resumable&upload_id=sumiu`;
  assert.deepEqual((await chamar('/api/envios/descartar', { sessao: sumiu, tamanho: 5 })).json, { descartado: false });
  assert.equal((await chamar('/api/envios/descartar', { sessao: 'https://outro.site/x', tamanho: 5 })).status, 400);
});

test('recusa endereço de envio que não seja do Drive', async () => {
  const antes = drive.estado.pedidos.length;
  for (const sessao of ['http://169.254.169.254/x?upload_id=1', `${drive.base}/drive/v3/files?upload_id=1`,
    `${drive.base}.evil.com/upload/drive/v3/files?upload_id=1`, `${drive.base}/upload/drive/v3/files`, 'x', null]) {
    assert.equal((await chamar('/api/envios/situacao', { sessao, tamanho: 5 })).status, 400, String(sessao));
  }
  assert.equal(drive.estado.pedidos.length, antes);
});

test('sessão vencida vira 404', async () => {
  const sessao = `${drive.base}/upload/drive/v3/files?uploadType=resumable&upload_id=sumiu`;
  assert.equal((await chamar('/api/envios/situacao', { sessao, tamanho: 5 })).status, 404);
});

test('avisa quando falta espaço; plano sem limite passa', async () => {
  const { json } = await chamar('/api/pastas', { tipo: 'story', data: '2026-12-20' });
  drive.estado.espaco = { limit: '1000', usage: '500' };
  const r = await chamar('/api/envios', video(json.pastaId, 501));
  assert.equal(r.status, 507);
  assert.match(r.json.mensagem, /espaço/);
  drive.estado.espaco = { usage: '500' };
  assert.equal((await chamar('/api/envios', video(json.pastaId))).status, 200);
});

test('autorização vencida gera aviso claro', async () => {
  env.GOOGLE_REFRESH_TOKEN = 'segredo-vencido';
  drive.estado.tokenInvalido = true;
  const r = await chamar('/api/pastas', { tipo: 'story', data: '2026-12-20' });
  assert.equal(r.status, 503);
  assert.match(r.json.mensagem, /responsável/);
});

test('rota desconhecida e método errado', async () => {
  assert.equal((await chamar('/api/nada')).status, 404);
  assert.equal((await chamar('/api/pastas')).status, 404);
});

test('o endereço do Pages usa o mesmo servidor, com a mesma chave', async () => {
  const pedir = (chave) => onRequest({ env, request: new Request('https://midiaplenus.exemplo/api/acesso', { headers: { 'x-chave': chave } }) });
  assert.equal((await pedir(CHAVE)).status, 204);
  assert.equal((await pedir('errada')).status, 401);
});

test('consulta o espaço e abre o envio ao mesmo tempo, para cada arquivo começar antes', async () => {
  let abriu;
  const aberto = new Promise((r) => { abriu = r; });
  const buscar = async (url) => {
    if (String(url).includes('/token')) return Response.json({ access_token: 'x', expires_in: 3600 });
    if (String(url).includes('/about')) { // só responde depois que a abertura também foi pedida
      await Promise.race([aberto, new Promise((_, erro) => { setTimeout(() => erro(new Error('esperou a consulta de espaço')), 500); })]);
      return Response.json({ storageQuota: { limit: '100', usage: '95' } });
    }
    abriu();
    return new Response(null, { headers: { location: 'https://sessao' } });
  };
  const drive = criarDrive({ GOOGLE_REFRESH_TOKEN: 'paralelo' }, buscar);
  assert.equal(await drive.abrirEnvio({ pastaId: 'p', nome: 'a', mime: 'image/png', tamanho: 5, origem: 'https://x' }), 'https://sessao');
  await assert.rejects(drive.abrirEnvio({ pastaId: 'p', nome: 'a', mime: 'image/png', tamanho: 6, origem: 'https://x' }), { codigo: 'sem_espaco' });
});

test('diz o que a pasta já tem do mesmo tamanho, e só isso', async () => {
  const { json: { pastaId } } = await chamar('/api/pastas', { tipo: 'story', data: '2026-12-20' });
  const guardar = async (nome, texto) => {
    const { json } = await chamar('/api/envios', { pastaId, nome, mime: 'image/jpeg', tamanho: texto.length });
    await put(json.sessao, Buffer.from(texto), 0, texto.length);
  };
  await guardar('a.jpg', 'abcde');
  await guardar('b.jpg', 'fghij');
  await guardar('c.jpg', 'outro tamanho');
  drive.estado.porPagina = 1; // a pasta pode ter mais arquivos do que cabem em uma resposta
  const { status, json } = await chamar('/api/envios/existentes', { pastaId, tamanhos: [5, 999] });
  assert.equal(status, 200);
  assert.deepEqual(json.arquivos.map((a) => [a.nome, a.tamanho]), [['a.jpg', 5], ['b.jpg', 5]]);
  assert.equal(json.arquivos[0].sha256, '36bbe50ed96841d10443bcb670d6554f0a34b761be67ec9c4a8ad2c0c44ca42c');
  [...drive.estado.arquivos.values()].find((f) => f.name === 'a.jpg').trashed = true;
  assert.deepEqual((await chamar('/api/envios/existentes', { pastaId, tamanhos: [5] })).json.arquivos.map((a) => a.nome), ['b.jpg']);
});

test('recusa consulta de existentes malformada', async () => {
  const pastaId = 'pasta-valida-123';
  for (const corpo of [{ pastaId: "x' or '1'='1", tamanhos: [5] }, { pastaId }, { pastaId, tamanhos: [] }, { pastaId, tamanhos: ['5'] }, { pastaId, tamanhos: [0] }]) {
    assert.equal((await chamar('/api/envios/existentes', corpo)).status, 400, JSON.stringify(corpo));
  }
  assert.equal((await chamar('/api/envios/existentes', { pastaId, tamanhos: [5] }, { chave: 'errada' })).status, 401);
});
