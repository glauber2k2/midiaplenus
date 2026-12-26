import test from 'node:test';
import assert from 'node:assert/strict';
import { PESADO, proximos, repartir } from '../public/fila.js';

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
