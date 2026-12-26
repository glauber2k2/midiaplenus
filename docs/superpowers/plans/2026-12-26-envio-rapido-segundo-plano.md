# Envio rápido e em segundo plano: plano

**Goal:** vídeos sobem sem pausas e continuam com a página fechada onde o navegador permite.
**Spec:** `docs/superpowers/specs/2026-12-26-envio-rapido-segundo-plano-design.md`
**Execução:** direto na `main`, sem branch, por escolha do responsável.

## Review Focus
1. Queda no meio do pedido contínuo: continua do byte confirmado, conteúdo idêntico.
2. Navegador recusa o pacote: os vídeos vão pela página, sem erro.
3. Cancelar um vídeo do pacote: os outros continuam.
4. Página fechada e reaberta: mostra o que terminou e o que falta.
5. Escolher de novo um vídeo interrompido: não é tratado como repetido.

## Tarefas
- [x] 1. `public/envio.js`: `enviarArquivo` manda `arquivo.slice(inicio)` em um pedido; sai `PARTE`. Teste: `test/envio.test.js`.
- [x] 2. `src/drive.js`: `abrirEnvio` consulta espaço e abre ao mesmo tempo; falta de espaço tem prioridade no erro. Teste: `test/servidor.test.js`.
- [x] 3. `public/fila.js`: `proximos(itens)`, `repartir(bytes, tamanhos)`, `PESADO`. Teste: `test/fila.test.js`.
- [x] 4. `public/segundo-plano.js`: `enviarPacote({ registro, id, titulo, envios })`, `acompanhar(pacote, { aoProgredir, paciencia, conectado })`. `public/sw.js`: aviso final. Teste: `test/segundo-plano.test.js`.
- [x] 5. `public/app.js`: fila, sessões adiantadas, pacote, recuperação ao abrir, textos. Guia, ajuda, privacidade e planejamento.
- [x] 6. Navegador real: fotos, pacote, aba fechada, recusa, cancelamento, queda, zip.
- [x] 7. Publicar nos dois endereços e conferir.
