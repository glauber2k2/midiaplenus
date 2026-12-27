// Entrega vídeos ao próprio navegador (Background Fetch), que continua mesmo com a página fechada.
// Existe no Chrome, no Edge e no Brave; no iPhone e no Firefox, não.
const PACIENCIA = 45_000;

// Um pacote só: o navegador costuma recusar vários em seguida.
// POST sem cabeçalhos, porque ele também recusa pedidos que exigem consulta prévia (CORS preflight).
export function enviarPacote({ registro, id, titulo, envios }) {
  const pedidos = envios.map(({ sessao, arquivo }) => new Request(sessao, { method: 'POST', body: arquivo.slice(0, arquivo.size) }));
  return registro.backgroundFetch.fetch(id, pedidos, {
    title: titulo,
    uploadTotal: envios.reduce((soma, { arquivo }) => soma + arquivo.size, 0),
  });
}

// Resolve com 'terminou', 'cancelado' (pela notificação) ou 'parado' (o navegador nunca começou).
// Nunca chama pacote.abort(): com o envio andando, isso derruba o Chrome, o Edge e o Brave (visto na versão 159).
// Nenhum deles garante que os arquivos chegaram: isso quem diz é o Drive.
export function acompanhar(pacote, { aoProgredir, paciencia = PACIENCIA, conectado = () => navigator.onLine }) {
  return new Promise((resolver) => {
    const relogio = setInterval(() => {
      if (pacote.uploaded > 0) return clearInterval(relogio);
      if (!conectado()) return;
      fim('parado');
    }, paciencia);
    const fim = (como) => {
      clearInterval(relogio);
      pacote.removeEventListener('progress', olhar);
      resolver(como);
    };
    const olhar = () => {
      if (pacote.result !== 'failure') aoProgredir(pacote.uploaded); // ao falhar, ele diz que enviou tudo
      if (pacote.result) fim(pacote.failureReason === 'aborted' ? 'cancelado' : 'terminou');
    };
    pacote.addEventListener('progress', olhar);
    olhar();
  });
}

// ---------- cancelados: o navegador termina de mandar, e o servidor joga fora quando chega ----------
// Ficam no Cache porque o sw.js também lê, e assim funciona com a página fechada.
const NOME = 'cancelados';

export async function anotarCancelado({ id, ...dados }, guarda = caches) {
  await (await guarda.open(NOME)).put(`/cancelado/${id}/${crypto.randomUUID()}`, new Response(JSON.stringify(dados)));
}

export async function limparCancelados({ ativos, guarda = caches, buscar = (...a) => fetch(...a) }) {
  const lista = await guarda.open(NOME);
  for (const marca of await lista.keys()) {
    if (ativos.includes(new URL(marca.url).pathname.split('/')[2])) continue;
    const { chave, ...corpo } = await (await lista.match(marca)).json();
    const r = await buscar('/api/envios/descartar', {
      method: 'POST', headers: { 'x-chave': chave, 'content-type': 'application/json' }, body: JSON.stringify(corpo),
    }).catch(() => null);
    if (r?.ok) await lista.delete(marca); // sem resposta, tenta de novo na próxima vez
  }
}
