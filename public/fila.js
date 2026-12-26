// Quem sobe agora e quanto cada um já andou. Sem dependência da tela, para poder ser testado.
export const PESADO = 32 * 1024 * 1024;
const JUNTOS = 6; // cada arquivo gasta cerca de 1 s só para abrir o envio: vários juntos escondem essa espera
const PESADOS_JUNTOS = 2;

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

// O navegador só informa o total do pacote, e envia os arquivos na ordem.
export function repartir(bytes, tamanhos) {
  let resta = bytes;
  return tamanhos.map((tamanho) => {
    const parte = Math.min(resta, tamanho);
    resta -= parte;
    return parte;
  });
}
