import { ErroApi, TIPOS } from './regras.js';

const PASTA = 'application/vnd.google-apps.folder';
const NOME_RAIZ = 'Upload Plenus';
const NOME_RAIZ_ANTIGO = 'Uploads dos Voluntários';
let tokenEmCache = { origem: null, valor: null, venceEm: 0 };

export function criarDrive(env, buscar = (...a) => fetch(...a)) {
  const api = env.GOOGLE_API ?? 'https://www.googleapis.com';
  const urlToken = env.GOOGLE_TOKEN_URL ?? 'https://oauth2.googleapis.com/token';

  async function obterToken() {
    const origem = `${urlToken}|${env.GOOGLE_REFRESH_TOKEN}`;
    if (tokenEmCache.origem === origem && Date.now() < tokenEmCache.venceEm) return tokenEmCache.valor;
    const r = await buscar(urlToken, {
      method: 'POST',
      body: new URLSearchParams({
        client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET,
        refresh_token: env.GOOGLE_REFRESH_TOKEN, grant_type: 'refresh_token',
      }),
    });
    if (r.status === 400 || r.status === 401) {
      console.error('Autorização do Google recusada', r.status);
      throw new ErroApi(503, 'autorizacao_vencida', 'A ligação com o Drive da mídia venceu. Avise o responsável pela página.');
    }
    if (!r.ok) throw falhaGoogle('token', r.status);
    const { access_token, expires_in } = await r.json();
    tokenEmCache = { origem, valor: access_token, venceEm: Date.now() + (expires_in - 300) * 1000 };
    return access_token;
  }

  async function chamar(caminho, { metodo = 'GET', corpo, cabecalhos = {} } = {}) {
    const r = await buscar(`${api}${caminho}`, {
      method: metodo,
      headers: {
        authorization: `Bearer ${await obterToken()}`,
        ...(corpo ? { 'content-type': 'application/json; charset=UTF-8' } : {}),
        ...cabecalhos,
      },
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
    if (!r.ok) {
      const detalhe = await r.text();
      if (detalhe.includes('storageQuotaExceeded')) throw semEspaco();
      throw falhaGoogle(caminho.split('?')[0], r.status);
    }
    return r;
  }

  // A marca (appProperties) identifica a pasta mesmo que alguém a renomeie ou mova.
  async function acharPasta(marca) {
    const q = `appProperties has { key='plenus' and value='${marca}' } and mimeType='${PASTA}' and trashed=false`;
    const busca = new URLSearchParams({ q, orderBy: 'createdTime', pageSize: '10', fields: 'files(id,name,createdTime)' });
    const { files } = await (await chamar(`/drive/v3/files?${busca}`)).json();
    return files[0];
  }

  async function garantirPasta(marca, nome, obterPai) {
    const existente = await acharPasta(marca);
    if (existente) return existente.id;
    const pai = await obterPai?.();
    const { id } = await (await chamar('/drive/v3/files?fields=id', {
      metodo: 'POST',
      corpo: { name: nome, mimeType: PASTA, appProperties: { plenus: marca }, ...(pai ? { parents: [pai] } : {}) },
    })).json();
    // Se outra pessoa criou a mesma pasta neste instante, vale a mais antiga e a nossa, vazia, sai.
    const vencedora = (await acharPasta(marca))?.id ?? id;
    if (vencedora !== id) await chamar(`/drive/v3/files/${id}`, { metodo: 'PATCH', corpo: { trashed: true } });
    return vencedora;
  }

  // A pasta principal de antes continua valendo, no mesmo lugar e com o mesmo compartilhamento; só o nome muda.
  async function pastaRaiz() {
    const atual = await acharPasta('raiz');
    if (atual?.name === NOME_RAIZ_ANTIGO) {
      await chamar(`/drive/v3/files/${atual.id}`, { metodo: 'PATCH', corpo: { name: NOME_RAIZ } });
    }
    return atual?.id ?? garantirPasta('raiz', NOME_RAIZ);
  }

  // Upload Plenus / ano / tipo / data
  const pastaDoAno = (ano) => garantirPasta(`ano:${ano}`, ano, pastaRaiz);
  const pastaDoTipo = (ano, tipo) => garantirPasta(`tipo:${ano}:${tipo}`, TIPOS[tipo], () => pastaDoAno(ano));

  const perguntar = (sessao, tamanho) => buscar(validarSessao(sessao, api), {
    method: 'PUT', headers: { 'content-range': `bytes */${tamanho}` }, redirect: 'manual',
  });

  return {
    pastaRaiz,
    pastaDaData: (tipo, data) => garantirPasta(`dia:${tipo}:${data}`, data, () => pastaDoTipo(data.slice(0, 4), tipo)),

    async existentes(pastaId, tamanhos) {
      const achados = [];
      let pagina;
      do {
        const busca = new URLSearchParams({
          q: `'${pastaId}' in parents and trashed=false`, pageSize: '1000',
          fields: 'nextPageToken,files(name,size,sha256Checksum)', ...(pagina ? { pageToken: pagina } : {}),
        });
        const { files, nextPageToken } = await (await chamar(`/drive/v3/files?${busca}`)).json();
        for (const { name, size, sha256Checksum } of files) {
          if (tamanhos.has(Number(size))) achados.push({ nome: name, tamanho: Number(size), sha256: sha256Checksum });
        }
        pagina = nextPageToken;
      } while (pagina);
      return achados;
    },

    async conta() {
      return (await (await chamar('/drive/v3/about?fields=user(emailAddress)')).json()).user.emailAddress;
    },

    async espacoLivre() {
      const { storageQuota: { limit, usage } } = await (await chamar('/drive/v3/about?fields=storageQuota')).json();
      return limit === undefined ? Infinity : Number(limit) - Number(usage);
    },

    async abrirEnvio({ pastaId, nome, mime, tamanho, origem }) {
      await obterToken(); // uma vez só para os dois pedidos
      const abertura = chamar('/upload/drive/v3/files?uploadType=resumable&fields=id,size', {
        metodo: 'POST',
        corpo: { name: nome, mimeType: mime, parents: [pastaId] },
        // O Google libera o envio direto do navegador só para a origem informada aqui.
        cabecalhos: { origin: origem, 'x-upload-content-type': mime, 'x-upload-content-length': String(tamanho) },
      });
      // Ao mesmo tempo, para não somar as esperas. Uma sessão aberta à toa não cria arquivo e vence sozinha.
      const [espaco, aberta] = await Promise.allSettled([this.espacoLivre(), abertura]);
      if (espaco.status === 'rejected') throw espaco.reason;
      if (espaco.value < tamanho) throw semEspaco();
      if (aberta.status === 'rejected') throw aberta.reason;
      return aberta.value.headers.get('location');
    },

    async situacao(sessao, tamanho) {
      const r = await perguntar(sessao, tamanho);
      if (r.status === 308) {
        const ultimo = /^bytes=0-(\d+)$/.exec(r.headers.get('range') ?? '')?.[1];
        return { completo: false, recebido: ultimo === undefined ? 0 : Number(ultimo) + 1 };
      }
      if (r.status === 404 || r.status === 410) throw new ErroApi(404, 'sessao_vencida', 'Este envio venceu e precisa recomeçar.');
      if (!r.ok) throw falhaGoogle('situacao', r.status);
      const { size } = await r.json();
      if (Number(size) !== tamanho) throw new ErroApi(502, 'tamanho_diferente', 'O arquivo chegou incompleto. Envie de novo.');
      return { completo: true, recebido: tamanho };
    },

    // O navegador não consegue parar um envio em segundo plano: se o arquivo cancelado chegou, sai daqui.
    // Só alcança o arquivo desta sessão, e pela lixeira.
    async descartar(sessao, tamanho) {
      const r = await perguntar(sessao, tamanho);
      if (r.status === 308 || r.status === 404 || r.status === 410) return { descartado: false };
      if (!r.ok) throw falhaGoogle('descartar', r.status);
      const { id } = await r.json();
      await chamar(`/drive/v3/files/${id}`, { metodo: 'PATCH', corpo: { trashed: true } });
      return { descartado: true };
    },
  };
}

function validarSessao(sessao, api) {
  const url = typeof sessao === 'string' && URL.canParse(sessao) ? new URL(sessao) : null;
  if (url?.origin !== new URL(api).origin || url.pathname !== '/upload/drive/v3/files' || !url.searchParams.get('upload_id')) {
    throw new ErroApi(400, 'sessao_invalida', 'Endereço de envio inválido.');
  }
  return url.href;
}

const semEspaco = () => new ErroApi(507, 'sem_espaco', 'O Drive da mídia está sem espaço. Avise o responsável.');

function falhaGoogle(onde, status) {
  console.error('Falha no Google', onde, status);
  return new ErroApi(502, 'falha_google', 'O Google Drive não respondeu como esperado. Tente de novo.');
}
