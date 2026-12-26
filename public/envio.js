// Envio em partes direto ao Drive, com retomada. Sem dependência da tela, para poder ser testado.
export const PARTE = 16 * 1024 * 1024; // o Google exige múltiplos de 256 KB
const MAXIMO_DE_FALHAS = 8;

export class SessaoExpirada extends Error {}

export async function enviarArquivo({
  arquivo, sessao, enviarParte, consultar, aoProgredir, esperar, sinal, retomar = false,
}) {
  const total = arquivo.size;
  let inicio = 0;
  let falhas = 0;
  let precisaConsultar = retomar;

  while (true) {
    sinal?.throwIfAborted();
    try {
      if (precisaConsultar) {
        const { completo, recebido } = await consultar(sessao, total);
        if (completo) return aoProgredir(total);
        if (recebido > inicio) falhas = 0;
        inicio = recebido;
        aoProgredir(inicio);
        precisaConsultar = false;
      }
      const fim = Math.min(inicio + PARTE, total);
      const status = await enviarParte(sessao, arquivo.slice(inicio, fim), inicio, total,
        (enviados) => aoProgredir(inicio + enviados), sinal);

      if (status === 404 || status === 410) throw new SessaoExpirada('Este envio venceu.');
      if (status === 308 && fim < total) {
        inicio = fim;
        falhas = 0;
        continue;
      }
      // Terminou, ou o Google respondeu algo inesperado: quem decide é a situação real no Drive.
      precisaConsultar = true;
      if (status !== 200 && status !== 201) throw new Error(`O Google respondeu ${status}.`);
    } catch (erro) {
      sinal?.throwIfAborted();
      if (erro.codigo === 'sessao_vencida') throw new SessaoExpirada(erro.message);
      if (erro instanceof SessaoExpirada || erro.definitivo) throw erro;
      falhas += 1;
      if (falhas >= MAXIMO_DE_FALHAS) throw erro;
      precisaConsultar = true;
      await esperar(falhas);
    }
  }
}
