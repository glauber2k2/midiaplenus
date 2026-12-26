import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { acompanhar, enviarPacote } from '../public/segundo-plano.js';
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

test('cancelado pela notificação é diferente de falha', async () => {
  const p = new Pacote();
  const fim = acompanhar(p, { aoProgredir() {} });
  await p.abort();
  assert.equal(await fim, 'cancelado');
});

test('pacote que o navegador nunca começa é largado; sem internet, espera', async () => {
  const parado = new Pacote();
  assert.equal(await acompanhar(parado, { aoProgredir() {}, paciencia: 20, conectado: () => true }), 'parado');
  assert.equal(parado.failureReason, 'aborted');

  let conectado = false;
  const offline = new Pacote();
  const fim = acompanhar(offline, { aoProgredir() {}, paciencia: 20, conectado: () => conectado });
  await new Promise((r) => { setTimeout(r, 90); });
  assert.equal(offline.result, '');
  conectado = true;
  assert.equal(await fim, 'parado');
});

test('pacote que já começou não é largado por ficar parado', async () => {
  const p = new Pacote();
  const fim = acompanhar(p, { aoProgredir() {}, paciencia: 20, conectado: () => true });
  p.avancar(5);
  await new Promise((r) => { setTimeout(r, 70); });
  assert.equal(p.result, '');
  p.terminar('success');
  assert.equal(await fim, 'terminou');
});
