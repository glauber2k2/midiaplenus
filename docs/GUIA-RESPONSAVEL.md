# Guia do responsável

Os comandos são digitados no PowerShell, dentro da pasta `Upload_Plenus`.

## 1. Liberar o acesso ao Drive (uma vez)

Entre em [console.cloud.google.com](https://console.cloud.google.com) **com a conta da mídia**. Os nomes dos menus podem mudar um pouco.

1. Crie um projeto chamado `Upload Plenus`.
2. Em **APIs e serviços → Biblioteca**, procure **Google Drive API** e clique em **Ativar**.
3. Em **Google Auth Platform**, clique em **Começar**. Nome do app: `Upload Plenus`. Público: **Externo**. E-mail: o da mídia.
4. O botão **Publicar app**, em **Público-alvo**, só libera depois que a página estiver no ar. Em **Branding**, preencha a página inicial (`https://midiaplenus.pages.dev/sobre`) e a política de privacidade (`https://midiaplenus.pages.dev/privacidade`), e então publique. Sem isso, a ligação vence em 7 dias.
5. Em **Clientes → Criar cliente**, escolha **App para computador** e baixe o arquivo JSON.
6. Coloque o arquivo (`client_secret_….json`) dentro da pasta `Upload_Plenus`.

Não envie esse arquivo a ninguém.

## 2. Ligar a conta da mídia

```powershell
npm run autorizar
```

O navegador abre. Entre com a conta da mídia, autorize e confira o e-mail mostrado no final. A pasta **Upload Plenus** aparece no Drive, e você pode arrastá-la para dentro da pasta da mídia.

## 3. Publicar

```powershell
npm run publicar
```

A página fica em `https://midiaplenus.pages.dev`. O endereço antigo, `https://upload-plenus.devglaubermonteiro.workers.dev`, continua funcionando, e o comando acima atualiza os dois. Ambos ficam na conta Cloudflare do responsável. O login dela fica em um perfil separado, só para esta pasta. Se pedir para entrar de novo: `npx wrangler auth create upload-plenus --scopes account:read user:read workers:write workers_scripts:write pages:write`.

## 4. Pegar o link da equipe

```powershell
npm run link https://midiaplenus.pages.dev
```

Mande no WhatsApp o link **inteiro**, inclusive a parte depois do `#`. Sem ela, a página não aceita envios.

## Quando precisar

**O link vazou.** Gere outro, publique e mande o novo para a equipe:

```powershell
npm run link https://midiaplenus.pages.dev novo
```

```powershell
npm run publicar
```

Quem instalou o app no **Android** só precisa abrir o link novo uma vez. No **iPhone**, a pessoa abre o app e cola o link novo na tela que aparece.

**A página diz que a ligação com o Drive venceu.** Repita os passos 2 e 3. O link continua o mesmo.

**A página diz que o Drive está sem espaço.** Libere espaço na conta da mídia e esvazie a lixeira.

**Mudar os tipos.** Eles ficam em `src/regras.js`, `public/index.html` e `public/app.js`.

**Pastas.** Pode mover ou renomear à vontade: a página continua achando. Se apagar uma, ela cria outra no próximo envio. A ordem é **Upload Plenus › Ano › Tipo › Data**. O que foi enviado antes dessa organização continua nas pastas **Story**, **Captação Horizontal**, **Conteúdo** e **Outro**, direto na pasta principal.

## Testar sem o Google

```powershell
npm run simular
```

Abre uma cópia em `http://localhost:8790/#teste` com um Drive de mentira. `npm test` roda os testes automáticos.
