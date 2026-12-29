// Reconhece o arquivo que já está na pasta do Drive. Sem dependência da tela, para poder ser testado.
// Até este tamanho, compara o conteúdo. Acima, ler tudo atrasaria o envio: mesmo nome e mesmo número de bytes bastam.
export const CONFERE_CONTEUDO = 64 * 1024 * 1024;

const comoNoDrive = (nome) => nome.trim().slice(-200).normalize('NFC'); // o servidor grava o nome assim

async function resumir(arquivo) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', await arquivo.arrayBuffer()));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function jaEsta(arquivo, existentes) {
  const iguais = existentes.filter((e) => e.tamanho === arquivo.size);
  if (!iguais.length) return false;
  if (arquivo.size <= CONFERE_CONTEUDO && iguais.every((e) => e.sha256)) {
    const resumo = await resumir(arquivo);
    return iguais.some((e) => e.sha256 === resumo);
  }
  return iguais.some((e) => comoNoDrive(e.nome) === comoNoDrive(arquivo.name));
}
