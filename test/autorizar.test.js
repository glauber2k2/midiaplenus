import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { iniciarDriveFalso } from './drive-falso.js';

const script = (n) => fileURLToPath(new URL(`../scripts/${n}`, import.meta.url));

test('autoriza, cria a pasta principal, guarda os segredos sem mostrar e mantém o link', async (t) => {
  const falso = await iniciarDriveFalso();
  const pasta = mkdtempSync(join(tmpdir(), 'upload-plenus-'));
  t.after(async () => { await falso.fechar(); rmSync(pasta, { recursive: true, force: true }); });
  writeFileSync(join(pasta, 'client_secret_1.json'), JSON.stringify({ installed: { client_id: 'cid', client_secret: 'csegredo' } }));

  const rodar = () => new Promise((resolver, rejeitar) => {
    const p = spawn(process.execPath, [script('autorizar.mjs')], {
      cwd: pasta, env: { ...process.env, SEM_NAVEGADOR: '1', GOOGLE_API: falso.base, GOOGLE_TOKEN_URL: `${falso.base}/token` },
    });
    let saida = '', avisado = false;
    p.stderr.on('data', (d) => { saida += d; });
    p.stdout.on('data', async (d) => {
      saida += d;
      const url = /https:\/\/accounts\.google\.com\S+/.exec(saida)?.[0];
      if (!url || avisado) return;
      avisado = true;
      const q = new URL(url).searchParams;
      assert.equal(q.get('scope'), 'https://www.googleapis.com/auth/drive.file');
      const forjado = await fetch(`${q.get('redirect_uri')}/?code=x&state=errado`);
      assert.equal(forjado.status, 404);
      await fetch(`${q.get('redirect_uri')}/?code=abc&state=${q.get('state')}`);
    });
    p.on('exit', (codigo) => (codigo ? rejeitar(new Error(saida)) : resolver(saida)));
  });

  const saida = await rodar();
  assert.match(saida, /midia@exemplo\.com/);
  assert.ok(!/csegredo|refresh-falso|token-falso/.test(saida));
  const vars = readFileSync(join(pasta, '.dev.vars'), 'utf8');
  assert.match(vars, /^GOOGLE_REFRESH_TOKEN=refresh-falso$/m);
  const chave = /^CHAVE_LINK=(.{24})$/m.exec(vars)[1];
  assert.deepEqual(falso.ativos().map((f) => f.name).sort(), ['Upload Plenus']);

  await rodar(); // reautorizar não troca o link nem duplica pastas
  assert.ok(readFileSync(join(pasta, '.dev.vars'), 'utf8').includes(`CHAVE_LINK=${chave}`));
  assert.equal(falso.ativos().length, 1);

  const link = (...a) => execFileSync(process.execPath, [script('link.mjs'), 'https://p.exemplo', ...a], { cwd: pasta, encoding: 'utf8' });
  assert.ok(link().includes(`https://p.exemplo/#${chave}`));
  assert.ok(!link('novo').includes(chave));
});
