import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { acompanhar, anotarCancelado, enviarPacote, limparCancelados } from '../public/segundo-plano.js';
import { criarDrive } from '../src/drive.js';
import { iniciarDriveFalso } from './drive-falso.js';

// O pacote do navegador, reduzido ao que a página usa.
class Pacote extends EventTarget {
  uploaded = 0; result = ''; failureReason = '';
  avancar(uploaded) { this.uploaded = uploaded; this.dispatchEvent(new Event('progress')); }
  terminar(result, failureReason = '') { this.result = result; this.failureReason = failureReason; this.dispatchEvent(new Event('progress')); }
  async abort() { this.terminar('failure', 'aborted'); return true; }
}

test('os vídeos vão em um pacote só, em pedidos que o Drive aceita sem consulta prévia do navegador', async (t) => {
  const falso = await iniciarDriveFalso();
  t.after(() => falso.fechar());
  const drive = criarDrive({ GOOGLE_API: falso.base, GOOGLE_TOKEN_URL: `${falso.base}/token`, GOOGLE_REFRESH_TOKEN: falso.base });
  const pastaId = await drive.pastaDaData('story', '2026-12-20');
  const conteudos = [randomBytes(300_000), randomBytes(200_000)];
  const envios = await Promise.all(conteudos.map(async (c, n) => ({
    arquivo: new File([c], `v${n}.mov`, { type: 'video/quicktime' }),
    sessao: await drive.abrirEnvio({ pastaId, nome: `v${n}.mov`, mime: 'video/quicktime', tamanho: c.length, origem: 'https://x' }),
  })));
  let chamadas = 0;
  const registro = { backgroundFetch: { async fetch(id, pedidos, opcoes) {
    chamadas += 1;
    assert.equal(id, 'p1');
    assert.equal(opcoes.title, 'Enviando 2 vídeos');
    assert.equal(opcoes.uploadTotal, 500_000);
    for (const p of pedidos) {
      assert.equal(p.method, 'POST');
      assert.deepEqual([...p.headers.keys()], [], 'nenhum cabeçalho que exija consulta prévia');
      assert.equal((await fetch(p)).status, 200);
    }
    return new Pacote();
  } } };
  await enviarPacote({ registro, id: 'p1', titulo: 'Enviando 2 vídeos', envios });
  assert.equal(chamadas, 1);
  for (const [n, c] of conteudos.entries()) assert.ok(falso.ativos().find((f) => f.name === `v${n}.mov`).bytes.equals(c));
});

test('acompanha o avanço até o fim', async () => {
  const p = new Pacote();
  const vistos = [];
  const fim = acompanhar(p, { aoProgredir: (n) => vistos.push(n) });
  p.avancar(10); p.avancar(20); p.terminar('success');
  assert.equal(await fim, 'terminou');
  assert.deepEqual(vistos, [0, 10, 20, 20]);
});

test('pacote que já tinha terminado não fica esperando', async () => {
  const p = new Pacote();
  p.terminar('failure', 'bad-status');
  assert.equal(await acompanhar(p, { aoProgredir() {} }), 'terminou');
});

test('quando falha, o navegador diz que enviou tudo: esse número não vai para a tela', async () => {
  const p = new Pacote();
  const vistos = [];
  const fim = acompanhar(p, { aoProgredir: (n) => vistos.push(n) });
  p.avancar(40);
  p.uploaded = 100;
  p.terminar('failure', 'bad-status');
  assert.equal(await fim, 'terminou');
  assert.deepEqual(vistos, [0, 40]);
});

test('cancelado pela notificação é diferente de falha', async () => {
  const p = new Pacote();
  const fim = acompanhar(p, { aoProgredir() {} });
  await p.abort();
  assert.equal(await fim, 'cancelado');
});

test('pacote que o navegador nunca começa é largado; sem internet, espera', async () => {
  const parado = new Pacote();
  assert.equal(await acompanhar(parado, { aoProgredir() {}, paciencia: 20, conectado: () => true }), 'parado');
  assert.equal(parado.result, '', 'não manda o navegador parar: isso derruba o Chrome, o Edge e o Brave');

  let conectado = false;
  const offline = new Pacote();
  const fim = acompanhar(offline, { aoProgredir() {}, paciencia: 20, conectado: () => conectado });
  assert.equal(await Promise.race([fim, new Promise((r) => { setTimeout(r, 90, 'esperando'); })]), 'esperando');
  conectado = true;
  assert.equal(await fim, 'parado');
});

test('pacote que já começou não é largado por ficar parado', async () => {
  const p = new Pacote();
  const fim = acompanhar(p, { aoProgredir() {}, paciencia: 20, conectado: () => true });
  p.avancar(5);
  assert.equal(await Promise.race([fim, new Promise((r) => { setTimeout(r, 70, 'esperando'); })]), 'esperando');
  p.terminar('success');
  assert.equal(await fim, 'terminou');
});

// O armazenamento do navegador que a página e o sw.js dividem.
function guardaFalsa() {
  const m = new Map();
  return { m, open: async () => ({
    put: async (k, r) => { m.set(k, await r.text()); },
    keys: async () => [...m.keys()].map((url) => ({ url: `https://x${url}` })),
    match: async (k) => new Response(m.get(new URL(k.url).pathname)),
    delete: async (k) => m.delete(new URL(k.url).pathname),
  }) };
}

test('cancelado só é descartado quando o pacote dele acaba, e uma vez só', async () => {
  const guarda = guardaFalsa();
  const pedidos = [];
  const buscar = async (rota, { headers, body }) => { pedidos.push([rota, headers['x-chave'], JSON.parse(body)]); return Response.json({ descartado: true }); };
  await anotarCancelado({ id: 'p1', sessao: 's1', tamanho: 5, chave: 'k' }, guarda);
  await anotarCancelado({ id: 'p1', sessao: 's2', tamanho: 6, chave: 'k' }, guarda);
  await anotarCancelado({ id: 'p2', sessao: 's3', tamanho: 7, chave: 'k' }, guarda);
  await limparCancelados({ ativos: ['p1', 'p2'], guarda, buscar });
  assert.equal(pedidos.length, 0);
  await limparCancelados({ ativos: ['p2'], guarda, buscar });
  assert.deepEqual(pedidos, [
    ['/api/envios/descartar', 'k', { sessao: 's1', tamanho: 5 }], ['/api/envios/descartar', 'k', { sessao: 's2', tamanho: 6 }],
  ]);
  await limparCancelados({ ativos: ['p2'], guarda, buscar });
  assert.equal(pedidos.length, 2);
});

test('sem rede ou com o servidor falhando, o descarte fica para depois', async () => {
  const guarda = guardaFalsa();
  await anotarCancelado({ id: 'p1', sessao: 's1', tamanho: 5, chave: 'k' }, guarda);
  await limparCancelados({ ativos: [], guarda, buscar: async () => { throw new Error('rede'); } });
  await limparCancelados({ ativos: [], guarda, buscar: async () => new Response(null, { status: 502 }) });
  assert.equal(guarda.m.size, 1);
  await limparCancelados({ ativos: [], guarda, buscar: async () => Response.json({ descartado: false }) });
  assert.equal(guarda.m.size, 0);
});
