import test from 'node:test';
import assert from 'node:assert/strict';
import { avancar, cabemNoNavegador, NAVEGADOR_LEVA, PESADO, proximos, repartir } from '../public/fila.js';

const item = (estado, size = 1000, extra = {}) => ({ estado, arquivo: { size }, ...extra });

test('fotos sobem 6 por vez, na ordem', () => {
  const itens = Array.from({ length: 9 }, () => item('aguardando'));
  assert.deepEqual(proximos(itens), itens.slice(0, 6));
  itens[0].estado = 'enviando'; itens[1].estado = 'reconectando'; itens[2].estado = 'preparando'; itens[3].estado = 'enviado'; itens[4].estado = 'erro';
  assert.deepEqual(proximos(itens), itens.slice(5, 8));
});

test('no máximo 2 pesados juntos, e as fotos passam à frente em vez de esperar', () => {
  const v = () => item('aguardando', PESADO);
  const itens = [v(), v(), v(), item('aguardando'), item('aguardando')];
  assert.deepEqual(proximos(itens), [itens[0], itens[1], itens[3], itens[4]]);
});

test('o que o navegador leva em segundo plano não ocupa vaga', () => {
  const itens = [item('enviando', PESADO, { pacote: {} }), item('enviando', PESADO, { pacote: {} }), item('aguardando', PESADO)];
  assert.deepEqual(proximos(itens), [itens[2]]);
});

test('reparte o total do pacote entre os arquivos, na ordem', () => {
  assert.deepEqual(repartir(0, [10, 20]), [0, 0]);
  assert.deepEqual(repartir(15, [10, 20, 5]), [10, 5, 0]);
  assert.deepEqual(repartir(99, [10, 20]), [10, 20]);
});

test('o navegador só leva o que ele copia rápido; vídeo longo começa logo, pela página', () => {
  const MB = 1024 * 1024;
  const [longo, curto, medio, outro] = [3000 * MB, 100 * MB, 180 * MB, 90 * MB].map((n) => item('aguardando', n));
  assert.deepEqual(cabemNoNavegador([longo, curto, medio, outro]), [curto, medio]);
  assert.deepEqual(cabemNoNavegador([item('aguardando', NAVEGADOR_LEVA + 1)]), []);
});

test('o andamento mostrado nunca volta, e a velocidade só conta o que anda de verdade', () => {
  const i = item('enviando', 1000);
  avancar(i, 0, 0);
  avancar(i, 500, 5000);
  assert.equal(i.enviados, 500);
  assert.equal(i.velocidade, 100);
  avancar(i, 200, 6000); // a rede caiu e parte precisa ir de novo
  assert.equal(i.enviados, 500);
  assert.equal(i.velocidade, 0);
  avancar(i, 450, 11000);
  assert.equal(i.enviados, 500);
  assert.equal(i.velocidade, 50);
  avancar(i, 700, 16000);
  assert.equal(i.enviados, 700);
});

test('sem avanço de verdade, a velocidade não é inventada', () => {
  const i = item('enviando', 1000);
  avancar(i, 300, 0);
  avancar(i, 300, 9000);
  assert.equal(i.velocidade, 0);
});
