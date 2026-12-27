// Quem sobe agora e quanto cada um já andou. Sem dependência da tela, para poder ser testado.
export const PESADO = 32 * 1024 * 1024;
const JUNTOS = 6; // cada arquivo gasta cerca de 1 s só para abrir o envio: vários juntos escondem essa espera
const PESADOS_JUNTOS = 2;
// Antes de mandar o primeiro byte, o navegador copia tudo o que vai levar (3 GB: 30 a 40 s parado), e numa queda recomeça do zero.
export const NAVEGADOR_LEVA = 300 * 1024 * 1024;

const pesado = (item) => item.arquivo.size >= PESADO;

export function proximos(itens) {
  const andando = itens.filter((i) => !i.pacote && ['preparando', 'enviando', 'reconectando'].includes(i.estado));
  let vagas = JUNTOS - andando.length;
  let vagasPesadas = PESADOS_JUNTOS - andando.filter(pesado).length;
  return itens.filter((i) => {
    if (i.estado !== 'aguardando' || vagas <= 0 || (pesado(i) && vagasPesadas <= 0)) return false;
    vagas -= 1;
    if (pesado(i)) vagasPesadas -= 1;
    return true;
  });
}

// Os vídeos que valem a pena entregar ao navegador, até o limite somado. Os outros sobem pela página, que começa na hora e retoma.
export function cabemNoNavegador(videos) {
  let resta = NAVEGADOR_LEVA;
  return videos.filter(({ arquivo }) => {
    if (arquivo.size > resta) return false;
    resta -= arquivo.size;
    return true;
  });
}

// Depois de uma queda, um pedaço pode precisar ir de novo: a tela espera ali, em vez de voltar.
export function avancar(item, bytes, agora = Date.now()) {
  if (!bytes || !item.medida || bytes < item.medida.ultimo) item.medida = { bytes, em: agora }; // a espera antes do primeiro byte não conta
  item.medida.ultimo = bytes;
  const segundos = (agora - item.medida.em) / 1000;
  item.velocidade = segundos > 4 && bytes < item.arquivo.size ? (bytes - item.medida.bytes) / segundos : 0;
  item.enviados = Math.max(item.enviados ?? 0, bytes);
}

// O navegador só informa o total do pacote, e envia os arquivos na ordem.
export function repartir(bytes, tamanhos) {
  let resta = bytes;
  return tamanhos.map((tamanho) => {
    const parte = Math.min(resta, tamanho);
    resta -= parte;
    return parte;
  });
}
