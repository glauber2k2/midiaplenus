import test from 'node:test';
import assert from 'node:assert/strict';
import { validarData, resolverMime, validarArquivo, TAMANHO_MAXIMO } from '../src/regras.js';

const recusa = (status) => (e) => e.status === status && typeof e.mensagem !== 'object' && e.message.length > 0;

test('aceita a data do culto e recusa data inexistente, futura ou malformada', () => {
  const agora = new Date('2026-12-25T15:00:00Z');
  assert.equal(validarData('2026-12-25', agora), '2026-12-25');
  assert.equal(validarData('2026-12-20', agora), '2026-12-20');
  for (const ruim of ['2026-02-30', '2026-12-26', '25/12/2026', '', undefined, "2026-12-20' or"]) {
    assert.throws(() => validarData(ruim, agora), recusa(400), String(ruim));
  }
});

test('usa o dia de São Paulo, não o de Londres', () => {
  assert.throws(() => validarData('2026-12-25', new Date('2026-12-25T02:00:00Z')), recusa(400));
  assert.equal(validarData('2026-12-24', new Date('2026-12-25T02:00:00Z')), '2026-12-24');
});

test('descobre o tipo pela extensão quando o navegador não informa', () => {
  assert.equal(resolverMime('foto.HEIC', ''), 'image/heic');
  assert.equal(resolverMime('clip.mts', ''), 'video/mp2t');
  assert.equal(resolverMime('IMG.MOV', 'application/octet-stream'), 'video/quicktime');
  assert.equal(resolverMime('a.mp4', 'video/mp4'), 'video/mp4');
  assert.equal(resolverMime('virus.exe', ''), null);
  assert.equal(resolverMime('doc.pdf', 'application/pdf'), null);
  assert.equal(resolverMime('semextensao', ''), null);
});

test('valida tamanho e tipo do arquivo', () => {
  const ok = { nome: 'louvor.mov', mime: 'video/quicktime', tamanho: TAMANHO_MAXIMO };
  assert.deepEqual(validarArquivo(ok), ok);
  assert.equal(TAMANHO_MAXIMO, 6 * 1024 ** 3);
  assert.throws(() => validarArquivo({ ...ok, tamanho: TAMANHO_MAXIMO + 1 }), recusa(413));
  assert.throws(() => validarArquivo({ ...ok, tamanho: 0 }), recusa(400));
  assert.throws(() => validarArquivo({ ...ok, tamanho: '10' }), recusa(400));
  assert.throws(() => validarArquivo({ ...ok, nome: 'x.exe', mime: '' }), recusa(415));
  assert.throws(() => validarArquivo({ ...ok, nome: '' }), recusa(400));
});
