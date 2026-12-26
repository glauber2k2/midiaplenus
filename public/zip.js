// Lê um zip no próprio aparelho, sem carregar o arquivo inteiro: a lista fica no fim dele
// e cada foto só é descompactada na hora de enviar. Sem dependência da tela, para poder ser testado.
const FIM = 0x06054b50;
const FIM_64 = 0x06064b50;
const LOCALIZADOR_64 = 0x07064b50;
const ENTRADA = 0x02014b50;
const CHEIO = 0xffffffff; // o valor real está no campo extra de 64 bits

export class ErroZip extends Error {}
const estragado = () => new ErroZip('Este zip está incompleto ou estragado. Baixe ou crie o zip de novo.');

const ler = async (arquivo, inicio, fim) => new DataView(await arquivo.slice(inicio, fim).arrayBuffer());
const longo = (v, i) => Number(v.getBigUint64(i, true));

export async function listarZip(arquivo) {
  try { return await listar(arquivo); } catch (erro) {
    if (erro instanceof RangeError) throw estragado(); // a lista aponta para fora do arquivo
    throw erro;
  }
}

async function listar(arquivo) {
  const base = Math.max(0, arquivo.size - 65_557); // o comentário final tem no máximo 64 KB
  const cauda = await ler(arquivo, base, arquivo.size);
  let p = cauda.byteLength - 22;
  while (p >= 0 && !(cauda.getUint32(p, true) === FIM && p + 22 + cauda.getUint16(p + 20, true) <= cauda.byteLength)) p -= 1;
  if (p < 0) throw estragado();

  let tamanho = cauda.getUint32(p + 12, true);
  let inicio = cauda.getUint32(p + 16, true);
  if (p >= 20 && cauda.getUint32(p - 20, true) === LOCALIZADOR_64) {
    const onde = longo(cauda, p - 12);
    const fim = await ler(arquivo, onde, onde + 56);
    if (fim.getUint32(0, true) !== FIM_64) throw estragado();
    tamanho = longo(fim, 40);
    inicio = longo(fim, 48);
  }
  if (inicio + tamanho > arquivo.size) throw estragado();

  const v = await ler(arquivo, inicio, inicio + tamanho);
  const entradas = [];
  for (let i = 0; i < v.byteLength;) {
    if (v.getUint32(i, true) !== ENTRADA) throw estragado();
    const [marcas, metodo, hora, dia] = [8, 10, 12, 14].map((k) => v.getUint16(i + k, true));
    const [compactado, total] = [20, 24].map((k) => v.getUint32(i + k, true));
    const [doNome, doExtra, doComentario] = [28, 30, 32].map((k) => v.getUint16(i + k, true));
    const e = { compactado, total, inicio: v.getUint32(i + 42, true) };
    const extra = i + 46 + doNome;
    for (let x = extra; x + 4 <= extra + doExtra; x += 4 + v.getUint16(x + 2, true)) {
      if (v.getUint16(x, true) !== 1) continue;
      let k = x + 4;
      for (const campo of ['total', 'compactado', 'inicio']) if (e[campo] === CHEIO) { e[campo] = longo(v, k); k += 8; }
    }
    const caminho = texto(new Uint8Array(v.buffer, i + 46, doNome)).replaceAll('\\', '/');
    if (!caminho.endsWith('/')) {
      entradas.push({
        caminho,
        name: caminho.split('/').pop(),
        size: e.total,
        type: '',
        lastModified: new Date(1980 + (dia >> 9), ((dia >> 5) & 15) - 1, dia & 31, hora >> 11, (hora >> 5) & 63, (hora & 31) * 2).getTime(),
        abrir: () => abrir(arquivo, e, metodo, Boolean(marcas & 1)),
      });
    }
    i = extra + doExtra + doComentario;
  }
  return entradas;
}

async function abrir(arquivo, e, metodo, comSenha) {
  if (comSenha) throw new ErroZip('Este zip tem senha. Crie outro sem senha.');
  if (metodo !== 0 && metodo !== 8) throw new ErroZip('Este zip usa uma compactação diferente. Crie o zip pelo próprio celular ou computador.');
  const cabecalho = await ler(arquivo, e.inicio, e.inicio + 30);
  if (cabecalho.byteLength < 30) throw estragado();
  const inicio = e.inicio + 30 + cabecalho.getUint16(26, true) + cabecalho.getUint16(28, true);
  const dados = arquivo.slice(inicio, inicio + e.compactado);
  let conteudo = dados;
  if (metodo === 8) {
    let descompactar;
    try { descompactar = new DecompressionStream('deflate-raw'); } catch { throw new ErroZip('Este navegador não abre zip. Atualize o navegador ou envie as fotos soltas.'); }
    conteudo = await new Response(dados.stream().pipeThrough(descompactar)).blob().catch(() => { throw estragado(); });
  }
  if (conteudo.size !== e.total) throw estragado();
  return conteudo;
}

function texto(bytes) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
}
