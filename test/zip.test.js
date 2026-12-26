import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
import { ErroZip, listarZip } from '../public/zip.js';

// Monta um zip em memória. `grande` escreve tamanhos e posições no formato de 64 bits.
function montar(arquivos, { grande = false, marcas = 0x800, comentario = '' } = {}) {
  const partes = []; const lista = []; let posicao = 0;
  const por = (b) => { partes.push(b); posicao += b.length; };
  for (const { caminho, bytes = Buffer.alloc(0), metodo = 8 } of arquivos) {
    const nome = Buffer.isBuffer(caminho) ? caminho : Buffer.from(caminho);
    const dados = metodo === 8 ? deflateRawSync(bytes) : bytes;
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50); local.writeUInt16LE(nome.length, 26); local.writeUInt16LE(4, 28);
    const inicio = posicao;
    por(local); por(nome); por(Buffer.alloc(4)); por(dados);
    const extra = grande ? Buffer.alloc(28) : Buffer.alloc(0);
    if (grande) { extra.writeUInt16LE(1); extra.writeUInt16LE(24, 2); [bytes.length, dados.length, inicio].forEach((n, k) => extra.writeBigUInt64LE(BigInt(n), 4 + 8 * k)); }
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50); c.writeUInt16LE(marcas, 8); c.writeUInt16LE(metodo, 10);
    c.writeUInt16LE((10 << 11) | (30 << 5), 12); c.writeUInt16LE((46 << 9) | (12 << 5) | 26, 14);
    [dados.length, bytes.length].forEach((n, k) => c.writeUInt32LE(grande ? 0xffffffff : n, 20 + 4 * k));
    c.writeUInt16LE(nome.length, 28); c.writeUInt16LE(extra.length, 30); c.writeUInt32LE(grande ? 0xffffffff : inicio, 42);
    lista.push(c, nome, extra);
  }
  const central = Buffer.concat(lista); const onde = posicao; por(central);
  if (grande) {
    const f = Buffer.alloc(56); f.writeUInt32LE(0x06064b50); f.writeBigUInt64LE(BigInt(central.length), 40); f.writeBigUInt64LE(BigInt(onde), 48);
    const l = Buffer.alloc(20); l.writeUInt32LE(0x07064b50); l.writeBigUInt64LE(BigInt(posicao), 8);
    por(f); por(l);
  }
  const fim = Buffer.alloc(22); fim.writeUInt32LE(0x06054b50);
  fim.writeUInt32LE(grande ? 0xffffffff : central.length, 12); fim.writeUInt32LE(grande ? 0xffffffff : onde, 16); fim.writeUInt16LE(comentario.length, 20);
  por(fim); por(Buffer.from(comentario));
  return new Blob(partes);
}
const bytesDe = async (blob) => Buffer.from(await blob.arrayBuffer());
const foto = randomBytes(300_000);
const video = Buffer.alloc(400_000, 'vídeo');

for (const grande of [false, true]) {
  test(`tira do zip os arquivos idênticos${grande ? ', no formato de 64 bits' : ''}`, async () => {
    const zip = montar([{ caminho: 'Culto/' }, { caminho: 'Culto/louvor ção.JPG', bytes: foto }, { caminho: 'Culto\\dia\\a.mp4', bytes: video, metodo: 0 }], { grande, comentario: 'oi' });
    const [a, b, ...resto] = await listarZip(zip);
    assert.equal(resto.length, 0, 'pastas ficam de fora');
    assert.deepEqual([a.name, a.size, b.name, b.caminho], ['louvor ção.JPG', foto.length, 'a.mp4', 'Culto/dia/a.mp4']);
    assert.equal(a.lastModified, new Date(2026, 11, 26, 10, 30).getTime());
    assert.ok((await bytesDe(await a.abrir())).equals(foto));
    assert.ok((await bytesDe(await b.abrir())).equals(video));
  });
}

test('recusa zip cortado, falso ou com lista fora do lugar', async () => {
  const zip = montar([{ caminho: 'a.jpg', bytes: foto }]);
  for (const ruim of [zip.slice(0, zip.size - 40), zip.slice(1000), new Blob([foto]), new Blob([])]) await assert.rejects(listarZip(ruim), ErroZip);
});

test('avisa sobre senha, compactação desconhecida e conteúdo estragado', async () => {
  const abrir = async (zip) => (await listarZip(zip))[0].abrir();
  await assert.rejects(abrir(montar([{ caminho: 'a.jpg', bytes: foto }], { marcas: 0x801 })), /senha/);
  await assert.rejects(abrir(montar([{ caminho: 'a.jpg', bytes: foto, metodo: 99 }])), /compactação/);
  const bytes = await bytesDe(montar([{ caminho: 'a.mp4', bytes: video }]));
  bytes.fill(0xff, 45, 200);
  await assert.rejects(abrir(new Blob([bytes])), ErroZip);
});

test('lê nomes de zip antigo, sem UTF-8', async () => {
  const [a] = await listarZip(montar([{ caminho: Buffer.from('sal\xe3o.jpg', 'latin1'), bytes: foto }], { marcas: 0 }));
  assert.equal(a.name, 'salão.jpg');
});
