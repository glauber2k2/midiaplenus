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
// Nenhum deles garante que os arquivos chegaram: isso quem diz é o Drive.
export function acompanhar(pacote, { aoProgredir, paciencia = PACIENCIA, conectado = () => navigator.onLine }) {
  return new Promise((resolver) => {
    let largado = false;
    const relogio = setInterval(() => {
      if (pacote.uploaded > 0) return clearInterval(relogio);
      if (!conectado()) return;
      largado = true;
      pacote.abort();
    }, paciencia);
    const olhar = () => {
      aoProgredir(pacote.uploaded);
      if (!pacote.result) return;
      clearInterval(relogio);
      pacote.removeEventListener('progress', olhar);
      resolver(largado ? 'parado' : pacote.failureReason === 'aborted' ? 'cancelado' : 'terminou');
    };
    pacote.addEventListener('progress', olhar);
    olhar();
  });
}
