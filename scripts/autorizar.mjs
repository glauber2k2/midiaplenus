// Liga a página à conta Google da mídia. Rode na pasta do projeto: npm run autorizar
import http from 'node:http';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { criarDrive } from '../src/drive.js';
import { gravarSegredos, lerSegredos, novaChave } from './segredos.mjs';

const sair = (mensagem) => { throw new Error(mensagem); };
// Sem process.exit(): no Windows, ele quebra se houver conexão ainda fechando.
process.on('uncaughtException', (erro) => { console.error(`\n✖ ${erro.message}\n`); process.exitCode = 1; });
const { GOOGLE_API, GOOGLE_TOKEN_URL, GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth' } = process.env; // só para testes

const credenciais = readdirSync('.').filter((f) => /^client_secret.*\.json$/.test(f));
if (credenciais.length !== 1) {
  sair(credenciais.length ? 'Há mais de um arquivo client_secret nesta pasta. Deixe só o mais recente.'
    : 'Não achei o arquivo client_secret….json nesta pasta. Veja o passo 1 em docs/GUIA-RESPONSAVEL.md.');
}
const { installed } = JSON.parse(readFileSync(credenciais[0], 'utf8'));
if (!installed) sair('Esse cliente não é do tipo "App para computador". Crie outro com esse tipo.');

const estado = randomBytes(16).toString('base64url');
const verificador = randomBytes(48).toString('base64url');
const servidor = http.createServer();
await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
const retorno = `http://127.0.0.1:${servidor.address().port}`;

const url = `${GOOGLE_AUTH_URL}?${new URLSearchParams({
  client_id: installed.client_id, redirect_uri: retorno, response_type: 'code', state: estado,
  scope: 'https://www.googleapis.com/auth/drive.file', access_type: 'offline', prompt: 'consent',
  code_challenge: createHash('sha256').update(verificador).digest('base64url'), code_challenge_method: 'S256',
})}`;
console.log(`\nAbrindo o navegador. Entre com a CONTA DA MÍDIA e autorize.\nSe não abrir, copie este endereço:\n\n${url}\n`);
if (!process.env.SEM_NAVEGADOR) {
  const [programa, ...args] = { win32: ['rundll32', 'url.dll,FileProtocolHandler'], darwin: ['open'] }[process.platform] ?? ['xdg-open'];
  spawn(programa, [...args, url], { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}

const codigo = await new Promise((resolver) => {
  servidor.on('request', (req, res) => {
    const p = new URL(req.url, retorno).searchParams;
    const valido = p.get('state') === estado && (p.has('code') || p.has('error'));
    res.writeHead(valido ? 200 : 404, { 'content-type': 'text/html; charset=utf-8', connection: 'close' });
    res.end(valido ? '<h1>Pronto</h1><p>Pode fechar esta aba e voltar para a outra janela.</p>' : 'Nada aqui.');
    if (valido) resolver(p.get('code'));
  });
});
servidor.close();
if (!codigo) sair('A autorização foi cancelada. Rode o comando de novo.');

const r = await fetch(GOOGLE_TOKEN_URL ?? 'https://oauth2.googleapis.com/token', {
  method: 'POST',
  body: new URLSearchParams({
    client_id: installed.client_id, client_secret: installed.client_secret, code: codigo,
    code_verifier: verificador, grant_type: 'authorization_code', redirect_uri: retorno,
  }),
});
const token = await r.json();
if (!token.refresh_token) sair(`O Google não devolveu a autorização (${token.error ?? r.status}). Rode o comando de novo.`);
if (token.scope && !token.scope.includes('drive.file')) sair('A permissão do Drive ficou desmarcada. Rode de novo e marque a caixa do Google Drive.');

const segredos = {
  GOOGLE_CLIENT_ID: installed.client_id, GOOGLE_CLIENT_SECRET: installed.client_secret,
  GOOGLE_REFRESH_TOKEN: token.refresh_token, CHAVE_LINK: lerSegredos().CHAVE_LINK ?? novaChave(),
};
const drive = criarDrive({ ...segredos, GOOGLE_API, GOOGLE_TOKEN_URL });
const conta = await drive.conta();
await drive.pastaRaiz();
gravarSegredos(segredos);

console.log(`✔ Conta ligada: ${conta}
✔ Pasta "Upload Plenus" pronta no Drive dessa conta.

Se essa não é a conta da mídia, rode o comando de novo e escolha a conta certa.
Agora você pode arrastar a pasta para dentro da pasta da mídia.`);
