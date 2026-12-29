import { criarDrive } from './drive.js';
import { ErroApi, TIPOS, validarArquivo, validarData } from './regras.js';

const rotas = {
  'GET /api/acesso': async () => null,

  'POST /api/pastas': async ({ corpo, drive }) => {
    if (typeof corpo.tipo !== 'string' || !Object.hasOwn(TIPOS, corpo.tipo)) {
      throw new ErroApi(400, 'tipo_invalido', 'Escolha o que você vai enviar.');
    }
    return { pastaId: await drive.pastaDaData(corpo.tipo, validarData(corpo.data)) };
  },

  'POST /api/envios': async ({ corpo, drive, origem }) => {
    return { sessao: await drive.abrirEnvio({ ...validarArquivo(corpo), pastaId: lerPasta(corpo), origem }) };
  },

  // Para a página avisar de arquivo repetido. Só conta o que tem o mesmo tamanho de algum que a pessoa já tem em mãos.
  'POST /api/envios/existentes': async ({ corpo, drive }) => {
    const { tamanhos } = corpo;
    if (!Array.isArray(tamanhos) || !tamanhos.length || !tamanhos.every((n) => Number.isSafeInteger(n) && n > 0)) {
      throw new ErroApi(400, 'tamanho_invalido', 'Tamanho inválido.');
    }
    return { arquivos: await drive.existentes(lerPasta(corpo), new Set(tamanhos)) };
  },

  'POST /api/envios/situacao': async ({ corpo, drive }) => drive.situacao(corpo.sessao, lerTamanho(corpo)),

  'POST /api/envios/descartar': async ({ corpo, drive }) => drive.descartar(corpo.sessao, lerTamanho(corpo)),
};

function lerPasta({ pastaId }) {
  if (typeof pastaId !== 'string' || !/^[\w-]{10,100}$/.test(pastaId)) throw new ErroApi(400, 'pasta_invalida', 'Pasta inválida.');
  return pastaId;
}

function lerTamanho({ tamanho }) {
  if (!Number.isSafeInteger(tamanho) || tamanho <= 0) throw new ErroApi(400, 'tamanho_invalido', 'Tamanho inválido.');
  return tamanho;
}

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);
      const rota = rotas[`${request.method} ${url.pathname}`];
      if (!rota) throw new ErroApi(404, 'nao_encontrado', 'Página não encontrada.');
      await conferirChave(request.headers.get('x-chave') ?? '', env.CHAVE_LINK);
      const corpo = request.method === 'POST' ? await lerCorpo(request) : null;
      const resposta = await rota({ corpo, drive: criarDrive(env), origem: url.origin });
      return resposta ? json(200, resposta) : new Response(null, { status: 204 });
    } catch (erro) {
      if (erro instanceof ErroApi) return json(erro.status, { codigo: erro.codigo, mensagem: erro.message });
      console.error(erro);
      return json(500, { codigo: 'erro_interno', mensagem: 'Algo deu errado. Tente de novo.' });
    }
  },
};

async function conferirChave(recebida, esperada) {
  if (!esperada) throw new Error('CHAVE_LINK não configurada');
  const resumo = async (t) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)));
  const [a, b] = await Promise.all([resumo(recebida), resumo(esperada)]);
  // Comparação em tempo constante, para não dar pistas sobre a chave.
  if (a.reduce((dif, byte, i) => dif | (byte ^ b[i]), 0) !== 0) {
    throw new ErroApi(401, 'link_invalido', 'Abra a página pelo link enviado pela equipe de mídia.');
  }
}

async function lerCorpo(request) {
  const corpo = await request.json().catch(() => null);
  if (!corpo || typeof corpo !== 'object') throw new ErroApi(400, 'pedido_invalido', 'Pedido inválido.');
  return corpo;
}

function json(status, corpo) {
  return Response.json(corpo, { status, headers: { 'cache-control': 'no-store' } });
}
