// Nome da pasta de cada tipo no Drive.
export const TIPOS = {
  story: 'Stories',
  captacao: 'Horizontal', // a chave continua a antiga para achar as pastas que já existem
  fotos: 'Fotos',
  conteudo: 'Conteúdos',
};

export const TAMANHO_MAXIMO = 6 * 1024 ** 3;

// Navegadores deixam o tipo em branco para vários formatos de câmera e de iPhone.
const MIME_POR_EXTENSAO = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
  heic: 'image/heic', heif: 'image/heif', avif: 'image/avif', tif: 'image/tiff', tiff: 'image/tiff',
  dng: 'image/x-adobe-dng', cr2: 'image/x-canon-cr2', cr3: 'image/x-canon-cr3',
  nef: 'image/x-nikon-nef', arw: 'image/x-sony-arw', raf: 'image/x-fuji-raf',
  mp4: 'video/mp4', m4v: 'video/x-m4v', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska',
  avi: 'video/x-msvideo', '3gp': 'video/3gpp', mts: 'video/mp2t', m2ts: 'video/mp2t', mxf: 'application/mxf',
};

export class ErroApi extends Error {
  constructor(status, codigo, mensagem) {
    super(mensagem);
    this.status = status;
    this.codigo = codigo;
  }
}

export function validarData(data, agora = new Date()) {
  const valida = typeof data === 'string' && /^20\d{2}-\d{2}-\d{2}$/.test(data)
    && !Number.isNaN(Date.parse(`${data}T00:00:00Z`))
    && new Date(`${data}T00:00:00Z`).toISOString().startsWith(data);
  if (!valida) throw new ErroApi(400, 'data_invalida', 'Escolha uma data válida.');
  const hoje = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(agora);
  if (data > hoje) throw new ErroApi(400, 'data_futura', 'A data do culto não pode ser no futuro.');
  return data;
}

export function resolverMime(nome, tipo) {
  if (/^(image|video)\/[\w.+-]+$/.test(tipo)) return tipo;
  const extensao = /\.([a-z0-9]+)$/i.exec(nome)?.[1].toLowerCase();
  return Object.hasOwn(MIME_POR_EXTENSAO, extensao ?? '') ? MIME_POR_EXTENSAO[extensao] : null;
}

export function validarArquivo({ nome, mime, tamanho }) {
  if (typeof nome !== 'string' || !nome.trim()) throw new ErroApi(400, 'nome_invalido', 'Arquivo sem nome.');
  if (!Number.isSafeInteger(tamanho) || tamanho <= 0) throw new ErroApi(400, 'tamanho_invalido', 'O arquivo está vazio.');
  if (tamanho > TAMANHO_MAXIMO) throw new ErroApi(413, 'grande_demais', 'O arquivo passa do limite de 6 GB.');
  const mimeFinal = resolverMime(nome, mime ?? '');
  if (!mimeFinal) throw new ErroApi(415, 'tipo_invalido', 'Só dá para enviar fotos e vídeos.');
  return { nome: nome.trim().slice(-200), mime: mimeFinal, tamanho };
}
