// De onde vem a chave da equipe. Sem dependência da tela, para poder ser testado.
// No iPhone, o ícone instalado reabre sempre o link do dia da instalação: ali, vale a última chave aceita.
export function escolherChave({ doLink, lembrada, appDoIphone }) {
  return (appDoIphone ? lembrada || doLink : doLink || lembrada) || '';
}

export function lerLink(texto) { return /https?:\/\/[^\s#]+#([\w-]+)/.exec(texto)?.[1] ?? ''; }
