import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { enviarArquivo, SessaoExpirada, PARTE } from '../public/envio.js';
import { criarDrive } from '../src/drive.js';
import { iniciarDriveFalso } from './drive-falso.js';

const MB = 1024 * 1024;
async function preparar(t, tamanho) {
  const falso = await iniciarDriveFalso();
  t.after(() => falso.fechar());
  const drive = criarDrive({ GOOGLE_API: falso.base, GOOGLE_TOKEN_URL: `${falso.base}/token`, GOOGLE_REFRESH_TOKEN: falso.base });
  const pastaId = await drive.pastaDaData('story', '2026-12-20');
  const bytes = randomBytes(tamanho);
  const sessao = await drive.abrirEnvio({ pastaId, nome: 'v.mov', mime: 'video/quicktime', tamanho, origem: 'https://x' });
  const inicios = [];
  const progresso = [];
  const opcoes = {
    arquivo: new Blob([bytes]), sessao,
    enviarParte: async (url, blob, inicio, total, aoProgredir) => {
      inicios.push(inicio);
      const r = await fetch(url, { method: 'PUT', body: await blob.arrayBuffer(), redirect: 'manual', headers: { 'content-range': `bytes ${inicio}-${inicio + blob.size - 1}/${total}` } });
      aoProgredir(blob.size);
      return r.status;
    },
    consultar: (s, total) => drive.situacao(s, total),
    aoProgredir: (n) => progresso.push(n),
    esperar: async () => {},
  };
  const chegouIgual = () => {
    const arquivos = falso.ativos().filter((f) => f.name === 'v.mov');
    assert.equal(arquivos.length, 1);
    assert.ok(arquivos[0].bytes.equals(bytes), 'conteúdo idêntico');
  };
  return { falso, opcoes, inicios, progresso, chegouIgual };
}

test('partes respeitam o múltiplo de 256 KB do Google', () => {
  assert.equal(PARTE, 16 * MB);
  assert.equal(PARTE % (256 * 1024), 0);
});

test('envia em partes e chega idêntico', async (t) => {
  const { opcoes, inicios, progresso, chegouIgual } = await preparar(t, 2 * PARTE + 123);
  await enviarArquivo(opcoes);
  assert.deepEqual(inicios, [0, PARTE, 2 * PARTE]);
  assert.equal(progresso.at(-1), 2 * PARTE + 123);
  chegouIgual();
});

test('tamanho exato de uma parte', async (t) => {
  const { opcoes, inicios, chegouIgual } = await preparar(t, PARTE);
  await enviarArquivo(opcoes);
  assert.deepEqual(inicios, [0]);
  chegouIgual();
});

test('queda no meio da parte continua do byte que o Drive confirmou', async (t) => {
  const { falso, opcoes, inicios, chegouIgual } = await preparar(t, PARTE + 5 * MB);
  falso.estado.derrubarApos = 3 * MB;
  await enviarArquivo(opcoes);
  assert.deepEqual(inicios, [0, 3 * MB, 3 * MB + PARTE]);
  chegouIgual();
});

test('resposta final perdida não reenvia nem dá erro', async (t) => {
  const { falso, opcoes, inicios, chegouIgual } = await preparar(t, 2 * MB);
  falso.estado.perderRespostaFinal = true;
  await enviarArquivo(opcoes);
  assert.deepEqual(inicios, [0]);
  chegouIgual();
});

test('retomar começa do que já chegou', async (t) => {
  const { falso, opcoes, inicios, chegouIgual } = await preparar(t, 6 * MB);
  falso.estado.derrubarApos = 4 * MB;
  await assert.rejects(opcoes.enviarParte(opcoes.sessao, opcoes.arquivo, 0, 6 * MB, () => {}));
  inicios.length = 0;
  await enviarArquivo({ ...opcoes, retomar: true });
  assert.deepEqual(inicios, [4 * MB]);
  chegouIgual();
});

test('sessão vencida é avisada para abrir outra', async (t) => {
  const { falso, opcoes } = await preparar(t, MB);
  falso.estado.sessoes.clear();
  await assert.rejects(enviarArquivo(opcoes), SessaoExpirada);
  await assert.rejects(enviarArquivo({ ...opcoes, retomar: true }), SessaoExpirada);
});

test('desiste após 8 falhas seguidas, mas zera a conta quando há avanço', async () => {
  const base = { arquivo: new Blob([new Uint8Array(100)]), sessao: 's', aoProgredir() {}, esperar: async () => {} };
  let tentativas = 0;
  await assert.rejects(enviarArquivo({ ...base, enviarParte: async () => { tentativas++; throw new Error('rede'); }, consultar: async () => ({ completo: false, recebido: 0 }) }), /rede/);
  assert.equal(tentativas, 8);

  let recebido = 0;
  await enviarArquivo({ ...base, enviarParte: async () => { recebido += 5; throw new Error('rede'); }, consultar: async () => ({ completo: recebido >= 100, recebido }) });
  assert.equal(recebido, 100);
});

test('falha na consulta também é repetida', async () => {
  let consultas = 0;
  await enviarArquivo({
    arquivo: new Blob([new Uint8Array(10)]), sessao: 's', aoProgredir() {}, esperar: async () => {},
    enviarParte: async () => 200,
    consultar: async () => { if (++consultas < 3) throw new Error('rede'); return { completo: true, recebido: 10 }; },
  });
  assert.equal(consultas, 3);
});

test('erro definitivo do servidor não é repetido', async () => {
  let consultas = 0;
  const definitivo = Object.assign(new Error('O arquivo chegou incompleto.'), { definitivo: true });
  await assert.rejects(enviarArquivo({
    arquivo: new Blob([new Uint8Array(10)]), sessao: 's', aoProgredir() {}, esperar: async () => {},
    enviarParte: async () => 200, consultar: async () => { consultas++; throw definitivo; },
  }), /incompleto/);
  assert.equal(consultas, 1);
});

test('cancelar interrompe', async () => {
  const c = new AbortController();
  let partes = 0;
  await assert.rejects(enviarArquivo({
    arquivo: new Blob([new Uint8Array(10)]), sessao: 's', aoProgredir() {}, esperar: async () => {}, sinal: c.signal,
    enviarParte: async () => { partes++; c.abort(); throw new Error('abortado'); }, consultar: async () => ({ completo: false, recebido: 0 }),
  }), { name: 'AbortError' });
  assert.equal(partes, 1);
});
