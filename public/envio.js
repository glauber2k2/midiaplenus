// Envio direto ao Drive, com retomada. Sem dependência da tela, para poder ser testado.
// Vai tudo em um pedido só: esperar a confirmação de partes de 16 MB deixava a internet ociosa.
const MAXIMO_DE_FALHAS = 8;
const RESPOSTAS_IGUAIS = 3;
const ENTRE_RESPOSTAS = 1000;

export class SessaoExpirada extends Error {}

export async function enviarArquivo({
  arquivo, sessao, enviarParte, consultar, aoProgredir, esperar, sinal, retomar = false, jaEnviado = 0,
  pausar = (ms) => new Promise((r) => { setTimeout(r, ms); }),
}) {
  const total = arquivo.size;
  let inicio = 0;
  let falhas = 0;
  let precisaConsultar = retomar;
  let saiu = retomar ? jaEnviado : 0; // até onde o aparelho já mandou

  // Logo após uma queda, o Google leva cerca de 1 s para contar o que recebeu e, até lá, pode responder zero.
  // Uma resposta menor do que já saiu daqui só vale se ele a repetir.
  async function confirmar() {
    let anterior;
    for (let iguais = 1; ; ) {
      const situacao = await consultar(sessao, total);
      iguais = situacao.recebido === anterior ? iguais + 1 : 1;
      if (situacao.completo || situacao.recebido >= saiu || iguais >= RESPOSTAS_IGUAIS) return situacao;
      anterior = situacao.recebido;
      await pausar(ENTRE_RESPOSTAS);
      sinal?.throwIfAborted();
    }
  }

  while (true) {
    sinal?.throwIfAborted();
    try {
      if (precisaConsultar) {
        const { completo, recebido } = await confirmar();
        if (completo) return aoProgredir(total);
        if (recebido > inicio) falhas = 0;
        inicio = recebido;
        saiu = recebido;
        aoProgredir(inicio);
        if (inicio >= total) throw new Error('O Google ainda está guardando o arquivo.');
        precisaConsultar = false;
      }
      const status = await enviarParte(sessao, arquivo.slice(inicio), inicio, total,
        (enviados) => { saiu = inicio + enviados; aoProgredir(saiu); }, sinal);

      if (status === 404 || status === 410) throw new SessaoExpirada('Este envio venceu.');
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
