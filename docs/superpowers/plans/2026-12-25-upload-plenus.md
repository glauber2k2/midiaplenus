# Upload Plenus Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Página em que o voluntário abre um link, seleciona tipo e data, e envia fotos e vídeos direto para o Drive da mídia.

**Architecture:** Um Cloudflare Worker guarda a autorização da conta da mídia, acha ou cria a pasta e abre uma sessão de envio retomável no Drive. O navegador manda os bytes direto ao Google por essa sessão. O Worker nunca recebe o vídeo; só informa quanto já chegou e confere o tamanho final.

**Tech Stack:** JavaScript puro (ES modules), Cloudflare Workers + static assets, Drive API v3, `node --test`. Única dependência: `wrangler` (dev).

**Spec:** `PLANEJAMENTO.md`

## Global Constraints

- Sem login, sem código e sem campo de nome.
- Tipos: `story` → "Story", `captacao` → "Captação Horizontal", `conteudo` → "Conteúdo", `outro` → "Outro".
- Pastas: `Uploads dos Voluntários/<Tipo>/<AAAA-MM-DD>`.
- Máximo por arquivo: 6 GB (6 × 1024³). Só fotos e vídeos. Acima de 5 min: avisa, não bloqueia.
- Datas futuras recusadas, no fuso America/Sao_Paulo.
- Escopo Google: somente `https://www.googleapis.com/auth/drive.file`.
- Partes de envio múltiplas de 256 KB (usamos 16 MB).
- Textos em português. Segredos só em `.dev.vars` (ignorado pelo git) e nos segredos da Cloudflare.
- Sem commits: o usuário não pediu repositório git.

## Review Focus

- Celular troca de Wi-Fi para 4G no meio da parte: retoma do byte que o Drive confirmou (Task 3).
- Vários arquivos, ou duas pessoas, abrindo a mesma data nova ao mesmo tempo: uma única pasta em uso (Task 2).
- Arquivo sem tipo MIME (HEIC, MTS, MOV no Windows): aceito pela extensão (Task 1).
- Última parte aceita, mas a resposta se perde: não reenvia nem dá erro (Task 3).
- Endereço de sessão adulterado enviado ao servidor: recusado, sem acessar outro site (Task 2).

---

### Task 1: Regras de validação

**Files:** Create `package.json`, `.gitignore`, `src/regras.js`; Test `test/regras.test.js`

**Interfaces (Produces):**
- `TIPOS: Record<string,string>`, `TAMANHO_MAXIMO: number`
- `class ErroApi extends Error { status: number; codigo: string }`, construtor `(status, codigo, mensagem)`
- `validarData(data: string, agora?: Date): string`
- `resolverMime(nome: string, tipo: string): string | null`
- `validarArquivo({nome, mime, tamanho}): {nome, mime, tamanho}` (lança `ErroApi` 400/413/415)

- [x] Testes: data inexistente (2026-02-30) e futura recusadas; `2026-12-25T02:00Z` ainda é dia 24 em São Paulo; `foto.HEIC` e `clip.mts` sem MIME aceitos; `.exe` e PDF recusados; 6 GB aceito, 6 GB + 1 recusado; vazio recusado.
- [x] `npm test` falha, implementar, `npm test` passa.

### Task 2: Servidor e Drive

**Files:** Create `src/drive.js`, `src/index.js`, `wrangler.jsonc`, `test/drive-falso.js`; Test `test/servidor.test.js`

**Interfaces**
- Consumes: Task 1.
- Produces: `criarDrive(env, buscar = fetch)` com `espacoLivre(): Promise<number>`, `pastaDaData(tipo, data): Promise<string>`, `abrirEnvio({pastaId, nome, mime, tamanho, origem}): Promise<string>`, `situacao(sessao, tamanho): Promise<{completo, recebido}>`
- Rotas, todas com cabeçalho `x-chave`: `GET /api/acesso` → 204; `POST /api/pastas {tipo,data}` → `{pastaId}`; `POST /api/envios {pastaId,nome,mime,tamanho}` → `{sessao}`; `POST /api/envios/situacao {sessao,tamanho}` → `{completo,recebido}`. Erros: `{codigo, mensagem}`.
- `iniciarDriveFalso({porta?})`: servidor HTTP que imita OAuth, `files.list/create/get`, `about` e envio retomável, com CORS igual ao real (sem expor `Range`).

As pastas são achadas por `appProperties.plenus` (`raiz`, `tipo:story`, `data:story:2026-12-27`), e não pelo nome, para que mover ou renomear não quebre. Depois de criar, listar de novo: vale a mais antiga; se não for a nossa, a nossa vai para a lixeira.

- [x] Testes: sem chave → 401; segunda chamada reaproveita a pasta; 5 chamadas simultâneas deixam só uma pasta ativa por chave; Drive sem espaço → 507; sessão de outro host → 400; situação parcial e completa; tamanho final divergente → 502; `invalid_grant` → 503 com mensagem para avisar o responsável; o segredo nunca aparece na resposta.
- [x] `npm test` falha, implementar, `npm test` passa.

### Task 3: Motor de envio

**Files:** Create `public/envio.js`; Test `test/envio.test.js`

**Interfaces (Produces):** `PARTE = 16777216`; `enviarArquivo({arquivo, sessao, enviarParte, consultar, aoProgredir, esperar, sinal, retomar}): Promise<void>`; `class SessaoExpirada extends Error`
- `enviarParte(sessao, blob, inicio, total, aoProgredir, sinal): Promise<number>` devolve o status HTTP ou rejeita em falha de rede.
- `consultar(sessao, total): Promise<{completo, recebido}>`

Após falha, sempre consultar a situação e continuar do `recebido`. O contador de falhas zera quando há avanço; 8 falhas seguidas sem avanço encerram com erro.

- [x] Testes: arquivo em várias partes chega idêntico; queda no meio retoma do byte confirmado; resposta final perdida conclui sem reenviar; `retomar: true` começa da situação; 404 → `SessaoExpirada`; 8 falhas → erro; cancelamento interrompe.
- [x] `npm test` falha, implementar, `npm test` passa.

### Task 4: Página

**Files:** Create `public/index.html`, `public/estilo.css`, `public/app.js`, `public/_headers`, `scripts/simular.mjs`

- Consumes: rotas da Task 2, `enviarArquivo` da Task 3.
- A chave vem do trecho após `#` e fica no `localStorage`. Sem chave válida, a página pede para abrir o link enviado pela equipe.
- Fila de 2 envios simultâneos; cada arquivo guarda o tipo e a data de quando foi escolhido; cancelar e tentar de novo; retomada por `nome|tamanho|modificação|tipo|data`; tela acesa; aviso ao sair; resolução e duração do vídeo; dica sobre "Arquivos" no iPhone se o vídeo vier abaixo de 4K.
- `npm run simular` sobe a página com o Drive falso.

- [x] Verificar no navegador, em 375 px e no computador: envio completo, queda de rede, arquivo recusado, link inválido, console sem erros.

### Task 5: Conexão com a conta e publicação

**Files:** Create `scripts/autorizar.mjs`, `scripts/link.mjs`, `docs/GUIA-RESPONSAVEL.md`, `docs/GUIA-VOLUNTARIOS.md`

- `npm run autorizar`: lê `client_secret*.json` da pasta, abre o consentimento, recebe o retorno em `127.0.0.1`, cria as pastas e grava `.dev.vars`. Nunca mostra segredos.
- `npm run link -- <endereço> [--novo]`: mostra o link da equipe; `--novo` troca a chave.

- [x] Fluxo de autorização testado contra o Drive falso; `wrangler dev` serve página e API; `wrangler deploy --dry-run` passa.
- [ ] Com o usuário: autorizar, publicar e enviar um vídeo 4K real em iPhone e Android (Etapa 1 do planejamento).
