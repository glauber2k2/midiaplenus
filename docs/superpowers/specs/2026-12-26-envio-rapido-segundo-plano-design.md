# Envio mais rápido e em segundo plano

Aprovado em 26/12/2026.

**Por quê:** vídeos pesados demoram, e quem envia precisa ficar com a página aberta.

## O que foi medido (Google Drive real, um computador, poucas medições)
- No navegador, partes de 16 MB em sequência: 7,6 e 10,4 MB/s. Um pedido contínuo: 13,6 e 14,8 MB/s.
- Cada arquivo gasta cerca de 1 s para abrir o envio, sendo 0,26 s só para consultar o espaço.
- Background Fetch entrega o arquivo ao Google com a aba fechada (Edge e Brave). Só aceita pedidos sem *preflight*: `POST` sem `Content-Range`.
- O navegador recusa um segundo pacote sem permissão; por isso os vídeos escolhidos juntos vão em **um** pacote.
- Se o navegador recomeça do zero, o Google descarta o que já tinha e não duplica bytes.

## Caminhos considerados
1. **Envio contínuo + segundo plano do navegador (escolhido).** Rápido e continua com a página fechada onde o navegador permite.
2. Só acelerar: mais simples, mas não atende ao segundo pedido.
3. Comprimir antes: o maior ganho, mas perde a qualidade original.
4. Aplicativo instalado: único jeito no iPhone; fora do escopo.

## Como funciona
- Um pedido com todo o restante do arquivo. Se cair, pergunta ao Drive quanto chegou e continua dali.
- Até 6 arquivos ao mesmo tempo, no máximo 2 pesados (32 MB ou mais). As próximas 4 sessões são abertas antes.
- Vídeos pesados escolhidos juntos vão em um pacote do navegador (Chrome, Edge, Brave). Sem suporte, sem permissão, ou se falhar: a página envia do jeito normal, de onde parou.
- Ao reabrir a página, os pacotes em andamento ou terminados aparecem na lista.
- Quem confirma que o arquivo chegou é sempre o Drive, nunca o aviso do navegador.

## Cancelar em segundo plano
- Mandar o navegador parar (`abort`) um envio em andamento derruba o Edge e o Brave 159, mesmo fora desta página. Por isso a página nunca faz isso.
- Encerrar a sessão no Google (`DELETE`) não basta: o arquivo é criado mesmo assim.
- O que funciona: o vídeo sai da lista na hora, o navegador termina de mandar e o servidor põe o arquivo na lixeira. O `sw.js` cuida disso com a página fechada.
- Custo: o vídeo cancelado ainda gasta internet até terminar.

## Limites
- iPhone e Firefox: a página precisa ficar aberta; ao voltar para ela, retoma na hora.
- Zip e arquivos menores que 32 MB: a página precisa ficar aberta.
- Queda com a página fechada: pode ser preciso escolher o vídeo de novo.
