import test from 'node:test';
import assert from 'node:assert/strict';
import { escolherChave, lerLink } from '../public/acesso.js';

test('o link aberto vale mais do que o que o aparelho lembrava', () => {
  assert.equal(escolherChave({ doLink: 'nova', lembrada: 'velha', appDoIphone: false }), 'nova');
  assert.equal(escolherChave({ doLink: '', lembrada: 'velha', appDoIphone: false }), 'velha');
  assert.equal(escolherChave({ doLink: '', lembrada: null, appDoIphone: false }), '');
});

test('no app do iPhone, o ícone repete sempre o link do dia da instalação: vale a última chave aceita', () => {
  assert.equal(escolherChave({ doLink: 'da-instalacao', lembrada: 'colada-depois', appDoIphone: true }), 'colada-depois');
  assert.equal(escolherChave({ doLink: 'da-instalacao', lembrada: null, appDoIphone: true }), 'da-instalacao');
});

test('tira a chave do link colado', () => {
  assert.equal(lerLink(' https://midiaplenus.pages.dev/#abc_DEF-123 '), 'abc_DEF-123');
  assert.equal(lerLink('Segue o link: https://midiaplenus.pages.dev/#abc123\nobrigado!'), 'abc123');
  assert.equal(lerLink('https://midiaplenus.pages.dev/'), '');
  assert.equal(lerLink('oi'), '');
});
