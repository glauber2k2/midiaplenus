import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { CONFERE_CONTEUDO, jaEsta } from '../public/repetidos.js';

const foto = (nome, conteudo) => new File([conteudo], nome);
const noDrive = (nome, conteudo) => ({ nome, tamanho: conteudo.length, sha256: createHash('sha256').update(conteudo).digest('hex') });
const video = (nome, tamanho) => ({ name: nome, size: tamanho, arrayBuffer: () => { throw new Error('não deve ler um vídeo grande inteiro'); } });

test('o mesmo conteúdo é repetido, até com outro nome', async () => {
  assert.equal(await jaEsta(foto('a.jpg', 'abcde'), [noDrive('a.jpg', 'abcde')]), true);
  assert.equal(await jaEsta(foto('copia (1).jpg', 'abcde'), [noDrive('a.jpg', 'abcde')]), true);
});

test('mesmo nome e tamanho com outro conteúdo não é repetido', async () => {
  assert.equal(await jaEsta(foto('IMG_0001.jpg', 'abcde'), [noDrive('IMG_0001.jpg', 'fghij')]), false);
});

test('sem nada do mesmo tamanho, nem abre o arquivo', async () => {
  assert.equal(await jaEsta({ name: 'a.jpg', size: 5, arrayBuffer: () => { throw new Error('leu à toa'); } }, [noDrive('a.jpg', 'maior que cinco')]), false);
  assert.equal(await jaEsta(foto('a.jpg', 'abcde'), []), false);
});

test('vídeo grande compara nome e tamanho', async () => {
  const tamanho = CONFERE_CONTEUDO + 1;
  const la = [{ nome: 'culto é.mov'.normalize('NFC'), tamanho, sha256: 'x' }];
  assert.equal(await jaEsta(video('culto é.mov'.normalize('NFD'), tamanho), la), true);
  assert.equal(await jaEsta(video(' culto é.mov ', tamanho), la), true);
  assert.equal(await jaEsta(video('outro.mov', tamanho), la), false);
  assert.equal(await jaEsta(video('culto é.mov', tamanho + 1), la), false);
});

test('se o Drive não informar o resumo do conteúdo, vale nome e tamanho', async () => {
  assert.equal(await jaEsta(foto('a.jpg', 'abcde'), [{ nome: 'a.jpg', tamanho: 5 }]), true);
  assert.equal(await jaEsta(foto('b.jpg', 'abcde'), [{ nome: 'a.jpg', tamanho: 5 }]), false);
});
