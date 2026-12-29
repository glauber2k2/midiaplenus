# Upload Plenus: planejamento

**Status:** aprovado em 25/12/2026 (sem login, sem código e sem nome: só abrir e enviar)
**Data:** 25/12/2026

## 1. O que vamos resolver

Hoje, quando um voluntário coloca um arquivo na pasta da mídia, ou ele usa a conta pessoal (e o arquivo ocupa o espaço dele), ou precisa entrar na conta da mídia.

Vamos criar uma página em que o voluntário abre um link, escolhe as fotos e vídeos e envia. O arquivo cai na pasta da mídia, pertence à conta da mídia e ocupa o espaço dela.

**O projeto deu certo quando:**

- O voluntário envia sem conta Google e sem a senha da mídia.
- O arquivo aparece no Drive com a conta da mídia como proprietária.
- Um vídeo 4K de 5 minutos chega inteiro e sem perda de qualidade.
- Se a internet cair, o envio continua de onde parou.
- O custo mensal extra é zero.

**Fica fora desta versão:** ver, baixar ou apagar arquivos pela página, editar vídeo, cadastro individual de voluntários e aplicativo de loja.

## 2. Como vai funcionar

```
 Celular do voluntário            Cloudflare (grátis)            Google Drive da mídia
 ─────────────────────            ───────────────────            ─────────────────────
 1. abre o link           ─────►  confere se o link é
                                  o da equipe
 2. seleciona tipo e data ─────►  acha ou cria a pasta   ─────►  Story / 2026-12-27
    e escolhe os arquivos         e pede autorização     ─────►  cria o envio em nome
                                                                 da conta da mídia
                          ◄─────  devolve um endereço
                                  só para aquele arquivo
 3. envia o vídeo em partes ──────────────────────────────────►  grava na pasta
 4. "Enviado"             ◄─────  confere se chegou      ◄─────  tamanho final
                                  completo
```

O ponto principal é o passo 3: **o vídeo vai direto do celular para o Google**. Ele não passa pelo nosso servidor, e é isso que permite usar hospedagem gratuita com arquivos de vários GB.

## 3. Opções avaliadas

| Opção | Vantagem | Desvantagem |
|---|---|---|
| **A. Página própria + envio direto ao Drive (recomendada)** | Sem login Google, visual da igreja, retoma envios, organiza as pastas | Precisa ser construída e configurada uma vez |
| **B. Google Forms com envio de arquivo** | Pronto hoje, sem programar, usa o espaço do dono do formulário | O voluntário precisa entrar com uma conta Google; até 10 arquivos por pergunta; pouca personalização |
| **C. Google Apps Script** | Tudo dentro do Google | Não foi feito para arquivos grandes; o envio de vídeos em 4K ficaria frágil |

**Recomendo a A.** A B serve como solução provisória enquanto a página não fica pronta.

Também descartei a "conta de serviço" do Google, comum em tutoriais: ela não tem armazenamento próprio e não consegue ser dona de arquivos em um Drive comum.

## 4. A página

Uma tela só, sem login e sem código:

```
┌────────────────────────────────┐
│          UPLOAD PLENUS         │
│                                │
│  O que você vai enviar?        │
│  ┌────────────┐ ┌────────────┐ │
│  │  ● Story   │ │ ○ Horizont.│ │
│  │            │ │ horizontal │ │
│  └────────────┘ └────────────┘ │
│  ┌────────────┐ ┌────────────┐ │
│  │  ○ Fotos   │ │○ Conteúdos │ │
│  └────────────┘ └────────────┘ │
│                                │
│  Data do culto  [27/12/2026 ▾] │
│                                │
│  ┌──────────────────────────┐  │
│  │  Escolher fotos e vídeos │  │
│  └──────────────────────────┘  │
│                                │
│  louvor.mov        4K · 1,9 GB │
│  ███████████░░░░░  72% · 4 min │
│  foto01.jpg          ✓ Enviado │
│                                │
│  Mantenha esta tela aberta     │
└────────────────────────────────┘
```

- O tipo é obrigatório e não vem marcado, para ninguém enviar para a pasta errada sem perceber.
- A data vem preenchida com o dia de hoje e pode ser trocada pela data em que o culto foi gravado. Datas futuras não são aceitas.
- Pensada primeiro para celular, e funciona também no computador (com arrastar e soltar).
- Vários arquivos de uma vez, com progresso individual e botão para tentar de novo.
- Mostra a resolução do vídeo quando o navegador consegue ler, para o voluntário perceber se ele foi reduzido.
- Mantém a tela do celular acesa durante o envio.

**Organização no Drive:** o app separa por ano, tipo e data, e cria cada pasta quando ela ainda não existe.

```
Upload Plenus/
└── 2026/
    ├── Stories/
    │   ├── 2026-12-20/
    │   └── 2026-12-27/
    │       ├── IMG_0412.jpg
    │       └── louvor.mov
    ├── Horizontal/
    │   └── 2026-12-27/
    ├── Fotos/
    └── Conteúdos/
```

A data começa pelo ano para as pastas ficarem em ordem no Drive.

## 5. Decisões que tomei por você

Corrija qualquer uma que não combine com a equipe.

| Assunto | Proposta | Motivo |
|---|---|---|
| Acesso | Link da equipe com uma chave embutida, compartilhado no WhatsApp | Ninguém digita nada, e quem não tem o link não consegue enviar |
| Ordem das pastas | Ano, tipo e data | Junta todos os stories do ano em um lugar só |
| Dois cultos no mesmo dia | Ficam na mesma pasta de data | Mantém a tela simples |
| Arquivo repetido | Avisa e não envia, com botão para enviar assim mesmo. Olha só a pasta de destino: até 64 MB compara o conteúdo; acima, nome e tamanho | Não gasta internet nem espaço, e ninguém fica impedido |
| Ícone no celular | App instalável (PWA), sem funcionar offline | No iPhone, o ícone guarda o link com a chave, por isso ali não há manifesto |
| Tipos de arquivo | Só fotos e vídeos | Evita uso indevido |
| Tamanho máximo | 6 GB por arquivo | Cobre 5 minutos em 4K com folga |
| Vídeo com mais de 5 min | Avisa, mas não bloqueia | Não perder um registro importante |
| Endereço | Gratuito: `midiaplenus.pages.dev` | Um domínio próprio pode ser ligado depois |

## 6. Custo

| Item | Limite gratuito | Uso esperado |
|---|---|---|
| Cloudflare Workers (página e servidor) | 100 mil requisições por dia | Poucas por arquivo |
| API do Google Drive | Sem cobrança no nível padrão | Muito abaixo do limite |
| Armazenamento | O plano que vocês já pagam | Ver abaixo |

**O custo novo é R$ 0.** O que vai crescer é o uso do Drive.

Estimativa para um vídeo 4K de 5 minutos (as taxas de gravação variam por aparelho):

| Gravação | Tamanho | Envio a 10 Mbps | Envio a 50 Mbps |
|---|---|---|---|
| iPhone 4K 30 fps (HEVC) | ~0,9 GB | ~11 min | ~2 min |
| iPhone 4K 60 fps (HEVC) | ~2 GB | ~27 min | ~5 min |
| Câmera 4K a 100 Mbps | ~3,8 GB | ~50 min | ~10 min |

O que conta é a velocidade de **upload** do Wi-Fi ou 4G/5G. Dez vídeos de 2 GB por semana somam cerca de 1 TB por ano. Por isso, a página vai verificar o espaço livre antes de aceitar cada envio.

## 7. Riscos

| Risco | O que faremos |
|---|---|
| **O iPhone pode comprimir vídeos escolhidos pela Fototeca.** Há relatos de desenvolvedores, sem solução oficial encontrada. | Testar num iPhone real na Etapa 1. Se acontecer, a página orienta a salvar o vídeo em "Arquivos" e enviar por lá, caminho relatado como sem compressão. |
| **O envio para se o voluntário fechar a página ou bloquear o celular.** No iPhone é uma limitação do navegador. | No Chrome, Edge e Brave, vídeos de 32 a 300 MB seguem em segundo plano. Os maiores sobem pela página, que começa na hora e retoma de onde parou. Nos demais casos, tela acesa, aviso visível e retomada automática. Se a página for fechada, será preciso escolher o mesmo arquivo de novo para continuar. |
| **O envio direto do navegador ao Drive falhar.** O Google respondeu bem a um teste básico, mas falta testar com um envio real. | É o primeiro teste da Etapa 1, antes de construir o resto. |
| **A autorização do Google vencer.** Em modo de teste, ela dura 7 dias. | Publicar o app em modo "produção" e mostrar um erro claro se for preciso reautorizar. |
| **O link da equipe vazar.** Quem tiver o link consegue enviar arquivos. | Gerar um link novo desativa o antigo. Pelo link só dá para enviar. Não dá para ver nada nem apagar o que outra pessoa enviou; um vídeo que a própria pessoa cancelou vai para a lixeira. |

## 8. Segurança

- A senha da mídia não é usada nem guardada. A conta autoriza o app uma vez, na tela oficial do Google.
- A permissão pedida é a mais restrita (`drive.file`): o app só enxerga o que ele mesmo criou, **não o restante do Drive**.
- Por isso, o próprio app cria a pasta "Upload Plenus", e você a arrasta para dentro da pasta da mídia.
- As chaves ficam guardadas como segredos na Cloudflare, nunca na página.
- Cada endereço de envio serve para um único arquivo e vence em uma semana.

## 9. Etapas

| Etapa | O que será feito | Pronta quando |
|---|---|---|
| **1. Prova técnica** | Autorizar a conta da mídia e enviar um vídeo grande por uma página mínima, em iPhone e Android | O vídeo está no Drive, em 4K, com a mídia como proprietária, inclusive após uma queda de internet |
| **2. Servidor** | Validação do link, pastas por tipo e data, autorização de envio, conferência e espaço livre | Testes automáticos passando |
| **3. Página** | Tela da seção 4, fila de arquivos, progresso e retomada | Fluxo completo funcionando em celular e computador |
| **4. Publicação** | Colocar no ar e testar com 2 ou 3 voluntários em um culto | Arquivos do culto no lugar certo |
| **5. Entrega** | Guia curto para voluntários e guia do responsável (trocar o link, reautorizar, mudar os tipos) | Equipe usando sem ajuda |

Se a Etapa 1 falhar, paramos e revemos a opção antes de investir no resto.

## 10. O que vou precisar de você

1. Acesso à conta Google da mídia **com você no teclado**, para criar o projeto no Google Cloud e autorizar o app. Eu guio cada passo e não preciso da senha.
2. Uma conta gratuita na Cloudflare, da igreja ou sua.
3. Um iPhone e um Android para os testes.
4. A logo e as cores da igreja, se quiser personalizar a página.

## 11. Detalhes técnicos

- **Página:** HTML, CSS e JavaScript puros, sem framework.
- **Servidor:** um Cloudflare Worker, sem banco de dados.
- **Envio:** *resumable upload* da Drive API v3, em um pedido contínuo, que o navegador lê aos poucos sem encher a memória. Até 6 arquivos juntos, no máximo 2 pesados.
- **Segundo plano:** *Background Fetch*, onde existe, até 300 MB por vez: antes de começar, o navegador copia tudo, e numa queda recomeça do zero. Acima disso, ou se ele recusar, a página envia.
- **Retomada:** o Worker consulta ao Drive quanto já chegou, porque o navegador pode não ter acesso a essa informação (cabeçalho `Range`). Logo após uma queda, o Drive pode responder um número atrasado, às vezes zero; a página só aceita um valor menor depois de três respostas iguais.
- **Conferência:** o Worker compara o tamanho gravado no Drive com o original.
- **Link da equipe:** a chave vai no trecho depois do `#`, que não aparece nos registros do servidor; a página a envia ao Worker a cada pedido.
- **Pastas:** identificadas por metadados, para dois envios simultâneos não resultarem em pastas repetidas em uso.

```
Upload_Plenus/
├── PLANEJAMENTO.md
├── public/          página (tela, fila, envio e segundo plano)
├── src/             servidor (rotas, Drive e regras)
├── scripts/         autorizar a conta, gerar o link e simular
├── test/            testes automáticos
├── docs/            guias e plano técnico
└── wrangler.jsonc   configuração da Cloudflare
```

## 12. Fontes

- [Envio de arquivos na Drive API](https://developers.google.com/workspace/drive/api/guides/manage-uploads)
- [Permissões da Drive API](https://developers.google.com/workspace/drive/api/guides/api-specific-auth)
- [Limites e custo da Drive API](https://developers.google.com/workspace/drive/api/guides/limits)
- [Validade da autorização Google](https://developers.google.com/identity/protocols/oauth2)
- [Contas de serviço sem armazenamento](https://fivetran.com/docs/activations/destinations/available-destinations/google-drive/troubleshooting/service-accounts-storage-quota)
- [Limites do Cloudflare Workers](https://developers.cloudflare.com/workers/platform/limits/)
- [Relato de compressão de vídeo no iPhone](https://developer.apple.com/forums/thread/731042)
- [Envio de arquivos no Google Forms](https://www.howtogeek.com/817296/how-to-let-users-upload-files-and-photos-in-google-forms/)
