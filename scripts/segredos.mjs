import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const ARQUIVO = '.dev.vars';

export function lerSegredos() {
  if (!existsSync(ARQUIVO)) return {};
  return Object.fromEntries(readFileSync(ARQUIVO, 'utf8').split(/\r?\n/).filter((l) => l.includes('='))
    .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]));
}

export function gravarSegredos(segredos) {
  writeFileSync(ARQUIVO, Object.entries(segredos).map(([k, v]) => `${k}=${v}\n`).join(''), { mode: 0o600 });
}

export const novaChave = () => randomBytes(18).toString('base64url');
