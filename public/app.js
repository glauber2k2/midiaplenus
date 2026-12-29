import { escolherChave, lerLink } from './acesso.js';
import { enviarArquivo, SessaoExpirada } from './envio.js';
import { avancar, cabemNoNavegador, PESADO, proximos, repartir } from './fila.js';
import { jaEsta } from './repetidos.js';
import { acompanhar, anotarCancelado, enviarPacote, limparCancelados } from './segundo-plano.js';
import { ErroZip, listarZip } from './zip.js';

const ADIANTADOS = 4; // próximos da fila com o envio já aberto
const VALIDADE_SESSAO = 6 * 24 * 3600 * 1000; // o Google guarda por 7 dias
// Quando a conexão cai, o navegador pode reenviar tudo do começo sem avisar: o progresso só congela.
// Interromper logo e continuar de onde o Drive parou poupa esse reenvio.
const SEM_AVANCO = 10_000;
const SEM_RESPOSTA = 60_000; // antes do primeiro byte ou depois do último, a espera é outra
const LIMITE = 6 * 1024 ** 3;
const NOMES = { story: 'Story', captacao: 'Horizontal', fotos: 'Fotos', conteudo: 'Conteúdos' }; // na ordem dos botões
const PASTAS = { story: 'Stories', captacao: 'Horizontal', fotos: 'Fotos', conteudo: 'Conteúdos' }; // iguais às de src/regras.js
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const SEMANA = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
const VIDEO = /\.(mp4|m4v|mov|webm|mkv|avi|3gp|m2?ts|mxf)$/i;
const FOTO = /\.(jpe?g|png|webp|gif|hei[cf]|avif|tiff?|dng|cr[23]|nef|arw|raf)$/i;
const ehZip = (arquivo) => /\.zip$/i.test(arquivo.name) || /^application\/(x-)?zip/.test(arquivo.type);
const SOBRA = /(^|\/)(__MACOSX\/|\.|thumbs\.db$|desktop\.ini$)/i; // arquivos ocultos que o sistema põe no zip
const iPhone = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

const $ = (id) => document.getElementById(id);
const itens = [];
const area = document.querySelector('.arquivos');
const digitais = [area.querySelector('.digital')];

// ---------- memória do aparelho (pode estar bloqueada em aba anônima) ----------
const memoria = {
  ler(chave) { try { return JSON.parse(localStorage.getItem(chave)); } catch { return null; } },
  gravar(chave, valor) { try { localStorage.setItem(chave, JSON.stringify(valor)); } catch { /* segue sem lembrar */ } },
  apagar(chave) { try { localStorage.removeItem(chave); } catch { /* idem */ } },
};

const comoApp = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const chaveDoLink = escolherChave({ doLink: decodeURIComponent(location.hash.slice(1)), lembrada: memoria.ler('chave'), appDoIphone: comoApp && iPhone });
addEventListener('hashchange', () => location.reload());

// ---------- conversa com o servidor ----------
async function api(rota, corpo) {
  const r = await fetch(rota, {
    method: corpo ? 'POST' : 'GET',
    headers: { 'x-chave': chaveDoLink, ...(corpo ? { 'content-type': 'application/json' } : {}) },
    body: corpo && JSON.stringify(corpo),
    signal: AbortSignal.timeout(30_000),
  });
  if (r.status === 204) return null;
  const dados = await r.json().catch(() => ({}));
  if (r.ok) return dados;
  if (r.status === 401) bloquear();
  const passageiro = r.status === 429 || dados.codigo === 'falha_google' || dados.codigo === 'erro_interno' || !dados.codigo;
  throw Object.assign(new Error(dados.mensagem ?? 'O servidor não respondeu. Tente de novo.'), {
    codigo: dados.codigo, definitivo: !passageiro, amigavel: true,
  });
}

function enviarParte(sessao, blob, inicio, total, aoProgredir, sinal) {
  return new Promise((resolver, rejeitar) => {
    const xhr = new XMLHttpRequest();
    let relogio;
    const vigiar = (prazo) => { clearTimeout(relogio); relogio = setTimeout(() => xhr.abort(), prazo); };
    const cancelar = () => xhr.abort();
    xhr.open('PUT', sessao);
    xhr.setRequestHeader('Content-Range', `bytes ${inicio}-${inicio + blob.size - 1}/${total}`);
    xhr.upload.onprogress = (e) => {
      vigiar(e.loaded < e.total ? SEM_AVANCO : SEM_RESPOSTA);
      aoProgredir(e.loaded);
    };
    xhr.onload = () => resolver(xhr.status);
    xhr.onerror = xhr.onabort = () => rejeitar(new Error('A conexão caiu.'));
    xhr.onloadend = () => { clearTimeout(relogio); sinal.removeEventListener('abort', cancelar); };
    sinal.addEventListener('abort', cancelar);
    vigiar(SEM_RESPOSTA);
    xhr.send(blob);
  });
}

// Espera cada vez mais entre tentativas; sem internet, espera ela voltar.
function esperar(falhas, sinal) {
  return new Promise((resolver) => {
    const pronto = () => { clearTimeout(relogio); removeEventListener('online', pronto); document.removeEventListener('visibilitychange', voltou); resolver(); };
    const voltou = () => { if (document.visibilityState === 'visible') pronto(); }; // o iPhone pausa a página escondida
    const relogio = navigator.onLine ? setTimeout(pronto, Math.min(30, 2 ** falhas) * 1000) : undefined;
    addEventListener('online', pronto);
    document.addEventListener('visibilitychange', voltou);
    sinal.addEventListener('abort', pronto, { once: true });
  });
}

async function insistir(item, tarefa) {
  for (let falhas = 1; ; falhas += 1) {
    item.controle.signal.throwIfAborted();
    try { return await tarefa(); } catch (erro) {
      if (erro.definitivo || falhas >= 6) throw erro;
      mudar(item, 'reconectando');
      await esperar(falhas, item.controle.signal);
    }
  }
}

// ---------- fila ----------
function processarFila() {
  for (const item of proximos(itens)) {
    mudar(item, 'preparando');
    const envio = enviar(item).finally(processarFila);
    navigator.locks?.request(item.marca, { mode: 'shared' }, () => envio); // avisa outra aba que este envio está vivo
  }
  for (const item of itens.filter((i) => i.estado === 'aguardando').slice(0, ADIANTADOS)) {
    if (item.abertura || memoria.ler(item.marca)) continue;
    item.abertura = abrirSessao(item.arquivo, item.lote);
    item.abertura.catch(() => { /* na vez dele, tenta de novo */ });
  }
  atualizarResumo();
}

async function enviar(item) {
  item.controle = new AbortController();
  const { lote } = item;
  const sinal = item.controle.signal;
  try {
    let { arquivo } = item;
    if (arquivo.abrir) { // veio de um zip: sai de lá só agora, para não ocupar a memória com todas juntas
      const conteudo = await arquivo.abrir().catch((erro) => {
        throw Object.assign(new Error(erro instanceof ErroZip ? erro.message : 'Não deu para abrir este arquivo do zip. Escolha o zip de novo.'), { amigavel: true });
      });
      sinal.throwIfAborted();
      arquivo = new File([conteudo], arquivo.name, { lastModified: arquivo.lastModified });
      if (!item.visto) descrever(item, arquivo);
      item.visto = true;
    }
    for (let rodada = 1; ; rodada += 1) {
      const salva = memoria.ler(item.marca);
      const retomar = Boolean(salva && Date.now() - salva.em < VALIDADE_SESSAO);
      const adiantada = retomar ? salva.sessao : await item.abertura?.catch(() => null);
      item.abertura = null;
      const sessao = adiantada ?? await insistir(item, () => abrirSessao(arquivo, lote));
      sinal.throwIfAborted();
      if (!retomar && await repetido(item, arquivo)) {
        sinal.throwIfAborted();
        item.abertura = Promise.resolve(sessao); // se a pessoa quiser enviar mesmo assim
        return mudar(item, 'repetido');
      }
      sinal.throwIfAborted();
      const { name: nome, size: tamanho } = arquivo;
      const plano = item.video && tamanho >= PESADO && !item.arquivo.abrir && { id: null, ordem: 0, nome, tamanho, tipo: lote.tipo, data: lote.data };
      memoria.gravar(item.marca, { sessao, em: retomar ? salva.em : Date.now(), ...(plano ? { plano } : {}) });
      if (!retomar) item.enviados = 0;
      item.medida = null;
      try {
        await enviarArquivo({
          arquivo, sessao, retomar, sinal, enviarParte, jaEnviado: item.enviados ?? 0,
          consultar: (s, tamanho) => api('/api/envios/situacao', { sessao: s, tamanho }),
          aoProgredir: (bytes) => progredir(item, bytes),
          esperar: (falhas) => { mudar(item, 'reconectando'); return esperar(falhas, sinal); },
        });
        break;
      } catch (erro) {
        if (!(erro instanceof SessaoExpirada) || rodada > 1) throw erro;
        memoria.apagar(item.marca);
      }
    }
    memoria.apagar(item.marca);
    mudar(item, 'enviado');
  } catch (erro) {
    if (sinal.aborted) return;
    if (erro.definitivo) memoria.apagar(item.marca);
    item.recusado = ['tipo_invalido', 'grande_demais'].includes(erro.codigo); // repetir não adiantaria
    mudar(item, 'erro', erro.amigavel ? erro.message : 'A internet caiu. Toque em “Tentar de novo” para continuar de onde parou.');
  }
}

// ---------- segundo plano: o navegador leva os vídeos, mesmo com a página fechada ----------
const podeEntregar = 'serviceWorker' in navigator && 'BackgroundFetchManager' in window;
const registro = podeEntregar
  ? navigator.serviceWorker.register('sw.js', { type: 'module' }).then(() => navigator.serviceWorker.ready).catch(() => null) : null;
const comNavegador = (i) => Boolean(i.pacote?.envio);
const serve = (i) => podeEntregar && i.video && i.arquivo.size >= PESADO && !i.arquivo.abrir && !memoria.ler(i.marca);

async function entregar(videos) {
  const pacote = { videos, envio: null, id: null };
  for (const item of videos) { item.pacote = pacote; mudar(item, 'preparando'); }
  try {
    await Promise.all(videos.map(async (item) => {
      item.sessao = await abrirSessao(item.arquivo, item.lote);
      if (await repetido(item, item.arquivo)) {
        item.pacote = null;
        item.abertura = Promise.resolve(item.sessao);
        return mudar(item, 'repetido');
      }
      if (item.estado !== 'cancelado') memoria.gravar(item.marca, { sessao: item.sessao, em: Date.now() });
    }));
    pacote.videos = videos.filter((i) => !['cancelado', 'repetido'].includes(i.estado));
    if (!pacote.videos.length) return;
    const id = `plenus-${crypto.randomUUID()}`;
    pacote.envio = await enviarPacote({
      registro: await registro, id, titulo: `Enviando ${plural(pacote.videos.length, 'vídeo', 'vídeos')}`,
      envios: pacote.videos,
    });
    pacote.id = id;
    pacote.videos.forEach((item, ordem) => {
      if (item.estado === 'cancelado') return descartar(item);
      const { name: nome, size: tamanho } = item.arquivo;
      memoria.gravar(item.marca, { sessao: item.sessao, em: Date.now(), plano: { id, ordem, nome, tamanho, tipo: item.lote.tipo, data: item.lote.data } });
    });
  } catch { // sem permissão, sem espaço no aparelho ou sem rede: a página envia do jeito normal
    videos.filter((i) => i.estado !== 'repetido').forEach(devolver);
    return processarFila();
  }
  await seguir(pacote);
}

// Mandar o navegador parar pode derrubá-lo. O vídeo sai da lista e, se chegar ao Drive, vai para a lixeira.
function descartar(item, id = item.pacote.id) {
  return anotarCancelado({ id, sessao: item.sessao, tamanho: item.arquivo.size, chave: chaveDoLink }).then(limpar).catch(() => { /* fica para a próxima visita */ });
}
async function limpar() { return limparCancelados({ ativos: await (await registro).backgroundFetch.getIds() }); }
const outroAndando = (pacote) => itens.some((i) => i.pacote !== pacote && comNavegador(i) && i.enviados > 0);

async function seguir(pacote) {
  const fim = !pacote.envio ? 'terminou' : await acompanhar(pacote.envio, {
    aoProgredir: (bytes) => repartir(bytes, pacote.videos.map((i) => i.arquivo.size)).forEach((parte, n) => progredir(pacote.videos[n], parte)),
    conectado: () => navigator.onLine && !outroAndando(pacote),
  });
  pacote.envio = null;
  await Promise.all(pacote.videos.map(async (item) => {
    if (item.estado === 'cancelado') return;
    if (fim === 'parado') { // recomeça em outro endereço, para não disputar com o navegador se ele acordar
      await descartar(item);
      memoria.apagar(item.marca);
      return devolver(item);
    }
    // O navegador avisa que acabou; quem confirma que chegou é o Drive.
    const { completo } = await insistir(item, () => api('/api/envios/situacao', { sessao: item.sessao, tamanho: item.arquivo.size }))
      .catch(() => ({ completo: false }));
    if (completo) {
      item.pacote = null;
      memoria.apagar(item.marca);
      return mudar(item, 'enviado');
    }
    devolver(item);
    if (fim === 'cancelado' && !item.arquivo.semConteudo) mudar(item, 'erro', 'Envio cancelado pela notificação. Toque em “Tentar de novo” para continuar.');
  }));
  processarFila();
}

// O vídeo volta para a página, que continua de onde o navegador parou.
function devolver(item) {
  item.pacote = null;
  item.medida = null;
  const salva = memoria.ler(item.marca);
  if (salva?.plano) memoria.gravar(item.marca, { sessao: salva.sessao, em: salva.em });
  if (!item.arquivo.semConteudo) return mudar(item, 'aguardando');
  item.recusado = true; // sem o arquivo em mãos, só escolhendo de novo
  mudar(item, 'erro', 'O envio parou com a página fechada. Escolha este vídeo de novo para continuar de onde parou.');
}

// Ao abrir a página, mostra o que o navegador levou enquanto ela estava fechada.
async function recuperar() {
  let marcas = [];
  try { marcas = Object.keys(localStorage).filter((m) => m.startsWith('envio|')); } catch { /* sem memória, nada a mostrar */ }
  const pacotes = new Map();
  const emOutraAba = new Set((await navigator.locks?.query())?.held.map((l) => l.name));
  for (const marca of marcas) {
    const salva = memoria.ler(marca);
    if (!salva || Date.now() - salva.em >= VALIDADE_SESSAO) { memoria.apagar(marca); continue; }
    if (!salva.plano || emOutraAba.has(marca) || itens.some((i) => i.marca === marca)) continue;
    const { id } = salva.plano;
    pacotes.set(id, [...(pacotes.get(id) ?? []), { marca, ...salva }]);
  }
  for (const [id, salvas] of pacotes) {
    const envio = id && await registro?.then((r) => r?.backgroundFetch.get(id)).catch(() => null);
    const pacote = { envio, id };
    pacote.videos = salvas.sort((a, b) => a.plano.ordem - b.plano.ordem).map(({ marca, sessao, plano }) => {
      const item = criarItem({ name: plano.nome, size: plano.tamanho, type: '', semConteudo: true }, { tipo: plano.tipo, data: plano.data, pasta: null }, marca);
      Object.assign(item, { sessao, pacote });
      mudar(item, 'preparando');
      return item;
    });
    seguir(pacote);
  }
  if (pacotes.size) { arrumarLista(); desenharMes(); }
  if (podeEntregar) limpar().catch(() => { /* fica para a próxima visita */ });
}

async function pastaDo(lote) {
  lote.pasta ??= api('/api/pastas', { tipo: lote.tipo, data: lote.data });
  return (await lote.pasta.catch((erro) => { lote.pasta = null; throw erro; })).pastaId;
}

// Uma consulta por escolha de arquivos. Roda enquanto os envios são abertos, para não atrasar o começo.
function consultarExistentes(novos, lote) {
  const tamanhos = unicos(novos.map((i) => i.arquivo.size));
  let consulta = null;
  const existentes = () => {
    consulta ??= pastaDo(lote).then((pastaId) => api('/api/envios/existentes', { pastaId, tamanhos })).then((r) => r.arquivos);
    return consulta.catch((erro) => { consulta = null; throw erro; });
  };
  existentes().catch(() => { /* na vez de cada um, tenta de novo */ });
  for (const item of novos) item.existentes = existentes;
}

// Na dúvida, envia: uma cópia a mais é melhor do que um arquivo a menos.
async function repetido(item, arquivo) {
  if (item.forcar || !item.existentes) return false;
  return item.existentes().then((lista) => jaEsta(arquivo, lista)).catch(() => false);
}

async function abrirSessao(arquivo, lote) {
  const pastaId = await pastaDo(lote);
  const { sessao } = await api('/api/envios', { pastaId, nome: arquivo.name, mime: arquivo.type, tamanho: arquivo.size });
  return sessao;
}

// ---------- lista de envios ----------
const ativo = (i) => ['preparando', 'enviando', 'reconectando'].includes(i.estado);
const pendente = (i) => ativo(i) || i.estado === 'aguardando';
const unicos = (lista) => [...new Set(lista)];
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

function progredir(item, bytes) {
  avancar(item, bytes);
  mudar(item, 'enviando');
}

function mudar(item, estado, alerta) {
  if (item.estado === 'cancelado') return;
  const trocou = item.estado !== estado;
  item.estado = estado;
  if (estado === 'enviado') item.enviados = item.arquivo.size;
  const { el } = item;
  const fracao = (item.enviados ?? 0) / Math.max(1, item.arquivo.size);
  if (trocou) {
    el.classList.remove('aguardando', 'preparando', 'enviando', 'reconectando', 'enviado', 'erro', 'repetido');
    el.classList.add(estado);
    const botao = el.querySelector('.repetir');
    botao.hidden = !(estado === 'repetido' || (estado === 'erro' && !item.recusado));
    botao.textContent = estado === 'repetido' ? 'Enviar mesmo assim' : 'Tentar de novo';
    el.querySelector('.cancelar').setAttribute('aria-label', `${['erro', 'repetido'].includes(estado) ? 'Remover' : 'Cancelar'} ${item.arquivo.name}`);
  }
  el.querySelector('.arco').setAttribute('stroke-dasharray', `${(100 * fracao).toFixed(1)} 200`);
  escreverInfo(item);
  if (alerta !== undefined || trocou) mostrarAlerta(item, alerta ?? (estado === 'erro' ? '' : item.dica));
  atualizarResumo();
}

function escreverInfo(item) {
  const inicio = {
    aguardando: 'Na fila, ', preparando: 'Preparando, ', reconectando: 'Reconectando, ', enviado: 'Enviado, ', erro: 'Não enviado, ', repetido: 'Já está no Drive, ',
    enviando: `${Math.floor(100 * (item.enviados ?? 0) / Math.max(1, item.arquivo.size))}% de `,
  }[item.estado];
  const onde = $('uploads').open ? '' : ` · ${NOMES[item.lote.tipo]} ${curta(item.lote.data)}`;
  escrever(item.el.querySelector('.info'), `${inicio}${tamanhoLegivel(item.arquivo.size)}${item.resolucao ? ` ${item.resolucao}` : ''}${onde}`);
}

function mostrarAlerta(item, texto) {
  const p = item.el.querySelector('.alerta');
  p.textContent = texto ?? '';
  p.hidden = !texto;
}

function atualizarResumo() {
  const repetidos = itens.filter((i) => i.estado === 'repetido').length; // já estão no Drive: não contam como envio nem como problema
  const validos = itens.filter((i) => !['erro', 'repetido'].includes(i.estado));
  const restam = validos.filter(pendente);
  const enviados = validos.length - restam.length;
  const erros = itens.length - validos.length - repetidos;
  const bytes = validos.reduce((soma, i) => soma + i.arquivo.size, 0);
  const jaForam = validos.reduce((soma, i) => soma + (i.enviados ?? 0), 0);
  const fracao = bytes ? jaForam / bytes : 0;
  const velocidade = validos.filter((i) => i.estado === 'enviando').reduce((soma, i) => soma + (i.velocidade ?? 0), 0);
  const falta = velocidade ? tempo((bytes - jaForam) / velocidade) : '';
  const videos = validos.filter((i) => i.video).length;
  const fotos = validos.length - videos;
  const partes = [fotos && plural(fotos, 'foto', 'fotos'), videos && plural(videos, 'vídeo', 'vídeos')].filter(Boolean).join(', ');
  const problemas = plural(erros, 'arquivo com problema', 'arquivos com problema');

  const jaEstao = `${plural(repetidos, 'arquivo já estava', 'arquivos já estavam')} no Drive`;

  const titulo = restam.length ? `Enviando ${plural(restam.length, 'item', 'itens')}`
    : erros ? (enviados ? `${enviados} de ${itens.length - repetidos} enviados` : 'Nada foi enviado')
      : !enviados && repetidos ? jaEstao : plural(enviados, 'envio concluído', 'envios concluídos');
  const andamento = `${Math.floor(100 * fracao)}% de ${tamanhoLegivel(bytes)}`;
  const soNavegador = restam.every(comNavegador);
  const curto = restam.length ? andamento + (soNavegador ? ', já pode fechar' : falta ? `, ${falta}` : '') : erros ? problemas : !repetidos ? partes : enviados ? jaEstao : 'Nada foi enviado de novo';
  const longo = restam.length ? `${andamento}${falta ? `, ${falta}` : ''}. ${soNavegador ? 'Pode fechar a página: o envio continua em segundo plano.' : 'Mantenha esta tela aberta até terminar.'}`
    : erros ? `${problemas}. Veja abaixo o que não foi enviado.` : `${repetidos && enviados ? `${jaEstao}. ` : ''}Já pode fechar a página.`;

  document.body.classList.toggle('com-envios', itens.length > 0);
  document.body.classList.toggle('pronto', itens.length > 0 && !restam.length && !erros);
  document.body.classList.toggle('falhou', !restam.length && erros > 0);
  for (const el of document.querySelectorAll('.titulo')) escrever(el, titulo);
  escrever(document.querySelector('.envios-topo .subtitulo'), curto);
  escrever(document.querySelector('#geral .subtitulo'), longo);
  $('arco-geral').setAttribute('stroke-dasharray', `${(100 * fracao).toFixed(1)} 200`);
  $('barra-geral').value = fracao;
  for (const d of digitais) d.style.setProperty('--p', fracao.toFixed(4));
  escrever($('porcento'), `${Math.floor(100 * fracao)}%`);
  $('na-fila').hidden = !restam.length;
  escrever($('na-fila'), String(restam.length));
  $('abrir-uploads').setAttribute('aria-label', restam.length ? `Abrir uploads, ${restam.length} em andamento` : 'Abrir uploads');
  $('sem-uploads').hidden = itens.length > 0;
  $('geral').hidden = itens.length === 0;
  escrever($('enviar-mais'), itens.length ? 'Enviar mais arquivos' : 'Escolher o que enviar');

  const tipos = unicos(itens.map((i) => NOMES[i.lote.tipo])).join(', ');
  const datas = unicos(itens.map((i) => i.lote.data)).sort().map(curta).join(', ');
  const pastas = unicos(itens.map((i) => caminho(i.lote)));
  const total = tamanhoLegivel(bytes);
  definir($('resumo'), { Tipo: tipos, Culto: datas, Arquivos: partes || 'Nenhum', Tamanho: total, 'Pasta no Drive': pastas.length > 1 ? `${pastas.length} pastas` : pastas[0] });
  definir($('numeros'), { 'Concluídos': `${enviados} de ${itens.length - repetidos}`, Arquivos: partes || 'Nenhum', Tamanho: total, Culto: datas });
  manterTelaAcesa(!soNavegador);
}

function definir(dl, valores) {
  Object.entries(valores).forEach(([nome, valor], n) => {
    const par = dl.children[n] ?? dl.appendChild(document.createElement('div'));
    if (!par.firstChild) par.append(document.createElement('dt'), document.createElement('dd'));
    escrever(par.firstChild, nome);
    escrever(par.lastChild, valor ?? '');
  });
}

// Os mesmos itens aparecem em sequência no resumo do canto e separados por pasta na tela cheia.
function arrumarLista() {
  const cheia = $('uploads').open;
  const grupos = new Map();
  for (const item of itens) {
    let destino = $('lista');
    if (cheia) {
      const pasta = caminho(item.lote);
      if (!grupos.has(pasta)) {
        const grupo = document.createElement('section');
        const titulo = document.createElement('h3');
        const nome = document.createElement('span');
        const lista = document.createElement('ul');
        grupo.className = 'cartao';
        lista.className = 'lista';
        nome.textContent = pasta;
        titulo.append(document.querySelector('.destino svg').cloneNode(true), nome);
        grupo.append(titulo, lista);
        grupos.set(pasta, { grupo, lista });
      }
      destino = grupos.get(pasta).lista;
    }
    destino.append(item.el);
    escreverInfo(item);
  }
  $('grupos').replaceChildren(...[...grupos.values()].map((g) => g.grupo));
}

let guardados = []; // arquivos soltos na página antes da escolha do tipo

function adicionar(arquivos) {
  if (!arquivos.length) return;
  if (!escolha.tipo) {
    guardados = arquivos;
    avisar(`${plural(arquivos.length, 'arquivo pronto', 'arquivos prontos')}. Escolha o tipo para começar.`);
    return chamarTipos();
  }
  avisar('');
  const lote = { tipo: escolha.tipo, data: escolha.data, pasta: null };
  const zips = lote.tipo === 'fotos' ? arquivos.filter(ehZip) : [];
  incluir(arquivos.filter((a) => !zips.includes(a)), lote);
  for (const zip of zips) incluirZip(zip, lote);
}

// As fotos e os vídeos do zip entram na lista como se tivessem sido escolhidos soltos.
async function incluirZip(zip, lote) {
  try {
    const dentro = (await listarZip(zip)).filter((e) => !SOBRA.test(e.caminho));
    const servem = dentro.filter((e) => VIDEO.test(e.name) || FOTO.test(e.name));
    if (!servem.length) throw new ErroZip('Este zip não tem fotos nem vídeos.');
    incluir(servem, lote);
    const fora = dentro.length - servem.length;
    if (fora) avisar(`${plural(fora, 'arquivo do zip não é foto nem vídeo e ficou', 'arquivos do zip não são fotos nem vídeos e ficaram')} de fora.`);
  } catch (erro) {
    incluir([zip], lote, erro instanceof ErroZip ? erro.message : 'Não deu para abrir este zip. Escolha de novo.');
  }
}

function incluir(arquivos, lote, problema = '') {
  if (!arquivos.length) return;
  let repetidos = 0;
  const novos = [];
  for (const arquivo of arquivos) {
    const marca = `envio|${arquivo.name}|${arquivo.size}|${arquivo.lastModified}|${lote.tipo}|${lote.data}`;
    const igual = itens.find((i) => i.marca === marca);
    if (igual?.arquivo.semConteudo && igual.estado === 'erro') tirar(igual); // escolhido de novo para continuar
    else if (igual) { repetidos += 1; continue; }
    const item = criarItem(arquivo, lote, marca);
    const aceito = /^(image|video)\//.test(arquivo.type) || VIDEO.test(arquivo.name) || FOTO.test(arquivo.name);
    const recusa = problema || (ehZip(arquivo) ? 'Para enviar um zip, escolha o tipo Fotos.' : !aceito ? 'Só dá para enviar fotos e vídeos.' : arquivo.size > LIMITE ? 'Este arquivo passa do limite de 6 GB.' : arquivo.size === 0 ? 'Este arquivo está vazio.' : '');
    item.recusado = Boolean(recusa);
    mudar(item, recusa ? 'erro' : 'aguardando', recusa || undefined);
    if (recusa) continue;
    novos.push(item);
    if (!arquivo.abrir) descrever(item, arquivo);
  }
  if (repetidos) avisar(repetidos === 1 ? 'Um arquivo já estava na lista.' : `${repetidos} arquivos já estavam na lista.`);
  if (novos.length) consultarExistentes(novos, lote);
  lancar(novos);
  arrumarLista();
  desenharMes();
  const paraEntregar = cabemNoNavegador(novos.filter(serve));
  if (paraEntregar.length) entregar(paraEntregar);
  processarFila();
}

function criarItem(arquivo, lote, marca) {
  const el = $('modelo').content.firstElementChild.cloneNode(true);
  const video = arquivo.type.startsWith('video/') || VIDEO.test(arquivo.name);
  const item = { arquivo, lote, marca, el, video, controle: new AbortController() };
  el.classList.add(lote.tipo);
  el.classList.toggle('video', video);
  el.querySelector('.nome').textContent = arquivo.name;
  el.querySelector('.repetir').onclick = () => repetir(item);
  el.querySelector('.cancelar').onclick = () => cancelar(item);
  itens.push(item);
  return item;
}

function tirar(item) {
  itens.splice(itens.indexOf(item), 1);
  item.el.remove();
}

function repetir(item) { item.forcar ||= item.estado === 'repetido'; mudar(item, 'aguardando'); processarFila(); }

function cancelar(item) {
  item.estado = 'cancelado';
  item.controle.abort();
  memoria.apagar(item.marca);
  if (item.pacote?.id) descartar(item); // os outros vídeos do pacote continuam
  tirar(item);
  if (!itens.length) abrirPainel(false);
  arrumarLista();
  desenharMes();
  processarFila();
}

function descrever(item, arquivo) { if (item.video) descreverVideo(item, arquivo); else mostrarFoto(item, arquivo); }

// Uma miniatura pequena por vez: abrir muitas fotos inteiras juntas travaria celulares simples.
let filaDeFotos = Promise.resolve();
function mostrarFoto(item, arquivo) {
  if (!window.createImageBitmap) return;
  filaDeFotos = filaDeFotos.then(async () => {
    if (item.estado === 'cancelado') return;
    const foto = await createImageBitmap(arquivo, { resizeWidth: 120, resizeQuality: 'medium' });
    const moldura = item.el.querySelector('.miniatura i');
    const tela = document.createElement('canvas');
    const [l, a] = { story: [52, 92], captacao: [92, 52], conteudo: [70, 88], fotos: [80, 80] }[item.lote.tipo];
    tela.width = l; tela.height = a;
    const escala = Math.max(l / foto.width, a / foto.height);
    tela.getContext('2d').drawImage(foto, (l - foto.width * escala) / 2, (a - foto.height * escala) / 2, foto.width * escala, foto.height * escala);
    foto.close();
    moldura.append(tela);
  }).catch(() => { /* formato que o navegador não abre fica só com a cor */ });
}

// Mostra a resolução para o voluntário perceber se o celular reduziu o vídeo.
function descreverVideo(item, arquivo) {
  const video = document.createElement('video');
  const url = URL.createObjectURL(arquivo);
  const fim = () => { clearTimeout(relogio); video.removeAttribute('src'); URL.revokeObjectURL(url); };
  const relogio = setTimeout(fim, 15_000);
  video.preload = 'metadata';
  video.muted = true;
  video.onerror = fim;
  video.onloadedmetadata = () => {
    const maior = Math.max(video.videoWidth, video.videoHeight);
    const menor = Math.min(video.videoWidth, video.videoHeight);
    const dicas = [];
    if (menor) {
      item.resolucao = maior >= 3840 ? '4K' : `${menor}p`;
      if (item.estado !== 'cancelado') escreverInfo(item);
      if (iPhone && maior < 3840) dicas.push(`Este vídeo está em ${menor}p. Se você gravou em 4K, cancele, salve o vídeo no app Arquivos e escolha por lá.`);
    }
    if (video.duration > 305) dicas.push('Este vídeo tem mais de 5 minutos. Ele será enviado mesmo assim.');
    item.dica = dicas.join(' ');
    if (item.dica && item.estado !== 'erro') mostrarAlerta(item, item.dica);
    fim();
  };
  video.src = url;
}

let trava = null;
let querTelaAcesa = false;
async function manterTelaAcesa(quer) {
  querTelaAcesa = quer;
  if (!quer) { if (trava !== 'pedindo') trava?.release(); return; } // se ainda estava pedindo, solta logo abaixo
  if (trava || !navigator.wakeLock || document.visibilityState !== 'visible') return;
  trava = 'pedindo';
  try {
    trava = await navigator.wakeLock.request('screen');
    trava.addEventListener('release', () => { trava = null; });
    if (!querTelaAcesa) trava.release();
  } catch { trava = null; }
}
document.addEventListener('visibilitychange', () => manterTelaAcesa(querTelaAcesa));
addEventListener('beforeunload', (e) => { if (itens.some((i) => pendente(i) && !comNavegador(i))) e.preventDefault(); });

// ---------- escolhas: tipo e data ----------
const escolha = { tipo: null, data: hoje(), ano: 0, mes: 0 };

function escolherTipo(tipo) {
  escolha.tipo = tipo;
  for (const botao of document.querySelectorAll('.tipo')) botao.setAttribute('aria-pressed', String(botao.dataset.tipo === tipo));
  $('tipos').style.setProperty('--tipo', Object.keys(NOMES).indexOf(tipo));
  $('tipos').classList.add('escolhido');
  $('arquivos').accept = `image/*,video/*${tipo === 'fotos' ? ',.zip,application/zip' : ''}`;
  mover(digitais[0], [{ scale: 1 }, { scale: 1.05, offset: 0.35 }, { scale: 1 }], 900);
  avisar('');
  desenharQuadro();
  const espera = guardados;
  guardados = [];
  adicionar(espera);
}

function desenharQuadro(soltando = false) {
  $('escolher').className = `quadro ${escolha.tipo ?? 'vazio'}${soltando ? ' soltar' : ''}`;
  escrever($('chamada'), soltando ? 'Solte para enviar' : escolha.tipo === 'fotos' ? 'Escolher fotos ou zip' : escolha.tipo ? 'Escolher arquivos' : 'Escolha o tipo primeiro');
  area.classList.toggle('solta', soltando);
  escrever($('apoio'), soltando ? 'o envio começa sozinho' : escolha.tipo ? 'ou arraste para cá' : 'ou arraste os arquivos para cá');
  const pasta = escolha.tipo ? caminho(escolha) : 'a pasta do tipo escolhido';
  if ($('destino').textContent === pasta) return;
  escrever($('destino'), pasta);
  mover($('destino').parentElement, [{ transform: 'translateY(8px)', opacity: 0 }, { transform: 'none', opacity: 1 }]);
}

function escolherData(iso) {
  if (iso > hoje()) return;
  const mesAntes = escolha.ano * 12 + escolha.mes;
  const d = deIso(iso);
  Object.assign(escolha, { data: iso, ano: d.getFullYear(), mes: d.getMonth() });
  // Os dois algarismos giram até o dia escolhido.
  String(d.getDate()).padStart(2, '0').split('').forEach((n, k) => { $('dia').children[k].style.transform = `translateY(-${n * 10}%)`; });
  escrever($('dia-lido'), `${d.getDate()}, `);
  escrever($('semana'), iso === hoje() ? `Hoje, ${SEMANA[d.getDay()].toLowerCase()}` : SEMANA[d.getDay()]);
  escrever($('mes-ano'), `${MESES[d.getMonth()]} de ${d.getFullYear()}`);
  // Se hoje já é sábado, "Hoje" basta.
  const semana = deIso(hoje()).getDay();
  $('atalho-hoje').setAttribute('aria-pressed', String(iso === hoje()));
  $('atalho-sabado').hidden = semana === 6;
  $('atalho-sabado').setAttribute('aria-pressed', String(iso === somarDias(hoje(), -(semana + 1))));
  desenharMes(escolha.ano * 12 + escolha.mes - mesAntes);
  desenharQuadro();
}

function desenharMes(passo = 0) {
  const { ano, mes, data } = escolha;
  const inicio = new Date(ano, mes, 1);
  const prefixo = paraIso(inicio).slice(0, 8);
  const total = new Date(ano, mes + 1, 0).getDate();
  const focado = document.activeElement?.dataset?.dia;
  $('dias').replaceChildren(...Array.from({ length: total }, (_, k) => {
    const iso = prefixo + String(k + 1).padStart(2, '0');
    const coluna = (inicio.getDay() + k) % 7;
    const usados = itens.filter((i) => i.lote.data === iso && !['erro', 'repetido'].includes(i.estado)).length;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `dia${coluna === 6 ? ' sabado' : ''}${iso === hoje() ? ' hoje' : ''}`;
    b.textContent = k + 1;
    if (usados) b.append(document.createElement('i'));
    b.dataset.dia = iso;
    b.disabled = iso > hoje();
    b.tabIndex = (data.startsWith(prefixo) ? iso === data : k === 0) ? 0 : -1;
    b.style.gridColumnStart = coluna + 1;
    b.setAttribute('aria-pressed', String(iso === data));
    b.setAttribute('aria-label', `${SEMANA[coluna]}, ${k + 1} de ${MESES[mes]}${iso === hoje() ? ', hoje' : ''}${usados ? `, ${plural(usados, 'arquivo', 'arquivos')}` : ''}`);
    return b;
  }));
  const casa = inicio.getDay() + deIso(data).getDate() - 1;
  const guia = document.querySelector('.guia');
  guia.classList.toggle('on', data.startsWith(prefixo));
  if (data.startsWith(prefixo)) { guia.style.setProperty('--col', casa % 7); guia.style.setProperty('--lin', Math.floor(casa / 7)); }
  escrever($('mes-visto'), `${MESES[mes]} ${ano}`);
  $('mes-seguinte').disabled = paraIso(new Date(ano, mes + 1, 1)) > hoje();
  if (focado) document.querySelector(`[data-dia="${focado}"]`)?.focus();
  if (passo) mover($('dias'), [{ transform: `translateX(${passo > 0 ? 36 : -36}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }]);
}

function mudarMes(passo) {
  const d = new Date(escolha.ano, escolha.mes + passo, 1);
  Object.assign(escolha, { ano: d.getFullYear(), mes: d.getMonth() });
  desenharMes(passo);
}

function abrirMes(abrir) {
  $('mes').classList.toggle('on', abrir);
  $('mudar-data').setAttribute('aria-expanded', String(abrir));
  escrever($('mudar-data'), abrir ? 'Fechar' : 'Mudar');
}

function abrirPainel(abrir) {
  $('envios').classList.toggle('aberto', abrir);
  $('painel').classList.toggle('on', abrir);
  $('abrir-painel').setAttribute('aria-expanded', String(abrir));
}

// ---------- movimento ----------
const calmo = matchMedia('(prefers-reduced-motion: reduce)');
function mover(el, quadros, duration = 380) {
  if (!calmo.matches) el.animate(quadros, { duration, easing: 'cubic-bezier(.22,.8,.2,1)' });
}
function chamarTipos() {
  if (innerWidth < 700) $('tipos').scrollIntoView({ block: 'center', behavior: calmo.matches ? 'auto' : 'smooth' });
  mover($('tipos'), [0, -9, 8, -5, 3, 0].map((x) => ({ transform: `translateX(${x}px)` })), 420);
}
// Miniaturas que saem do quadro e voam até o resumo no canto.
function lancar(novos) {
  if (calmo.matches) return;
  const c = area.getBoundingClientRect();
  const pilula = Math.min(296, innerWidth - 24);
  novos.slice(0, 4).forEach((item, n) => {
    const voo = document.createElement('i');
    voo.className = `voo ${item.lote.tipo}${item.video ? ' video' : ''}`;
    voo.style.setProperty('--n', n);
    voo.style.setProperty('--dx', `${innerWidth - c.left - c.width / 2 - pilula + 20}px`);
    voo.style.setProperty('--dy', `${innerHeight - c.top - c.height * 0.42 - 46}px`);
    voo.onanimationend = () => voo.remove();
    area.append(voo);
  });
}

// ---------- utilidades ----------
function escrever(el, texto) { if (el.textContent !== texto) el.textContent = texto; }
function avisar(texto) { $('aviso').textContent = texto; }
// Upload Plenus › ano › tipo › data, com hífens que não quebram a linha
function caminho({ tipo, data }) { return ['Upload Plenus', data.slice(0, 4), PASTAS[tipo], data.replaceAll('-', '\u2011')].join(' › '); }
function curta(iso) { return `${iso.slice(8)}/${iso.slice(5, 7)}`; }
function paraIso(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function deIso(iso) { const [a, m, d] = iso.split('-').map(Number); return new Date(a, m - 1, d); }
function somarDias(iso, n) { const d = deIso(iso); d.setDate(d.getDate() + n); return paraIso(d); }
function bloquear() { document.body.classList.add('bloqueado'); $('colar-link').hidden = !comoApp; $('pergunta').hidden = true; $('formulario').hidden = true; $('bloqueio').hidden = false; }
function hoje() { return paraIso(new Date()); }
function tamanhoLegivel(bytes) {
  const [valor, unidade] = bytes >= 1e9 ? [bytes / 1e9, 'GB'] : bytes >= 1e6 ? [bytes / 1e6, 'MB'] : [bytes / 1e3, 'KB'];
  return `${valor.toLocaleString('pt-BR', { maximumFractionDigits: valor < 10 ? 1 : 0 })} ${unidade}`;
}
function tempo(segundos) {
  if (segundos < 60) return 'falta menos de 1 min';
  const min = Math.round(segundos / 60);
  return min < 60 ? `${min === 1 ? 'falta' : 'faltam'} ${min} min` : `faltam ${Math.floor(min / 60)} h ${min % 60} min`;
}

// ---------- início ----------
// A digital é escrita uma vez no HTML: aqui ganha as linhas que acendem e uma cópia para a tela de uploads.
document.querySelectorAll('.digital .base path').forEach((linha, n) => linha.style.setProperty('--i', n));
const luz = document.querySelector('.digital .base').cloneNode(true);
luz.setAttribute('class', 'luz');
digitais[0].append(luz);
for (const id of ['sem-uploads', 'geral']) {
  const copia = digitais[0].cloneNode(true);
  copia.setAttribute('aria-hidden', 'true');
  $(id).firstElementChild.after(copia);
  digitais.push(copia);
}
if (matchMedia('(hover: hover)').matches) {
  area.onpointermove = (e) => {
    const c = area.getBoundingClientRect();
    digitais[0].style.setProperty('--mx', ((e.clientX - c.left) / c.width * 2 - 1).toFixed(3));
    digitais[0].style.setProperty('--my', ((e.clientY - c.top) / c.height * 2 - 1).toFixed(3));
  };
  area.onpointerleave = () => { digitais[0].style.setProperty('--mx', 0); digitais[0].style.setProperty('--my', 0); };
}
new IntersectionObserver((v) => document.querySelector('.barra').classList.toggle('rolou', !v.at(-1).isIntersecting)).observe(document.querySelector('.sonda'));

escolherData(hoje());
$('dica-iphone').hidden = !iPhone;
for (const botao of document.querySelectorAll('.tipo')) botao.onclick = () => escolherTipo(botao.dataset.tipo);
$('atalho-hoje').onclick = () => escolherData(hoje());
$('atalho-sabado').onclick = () => escolherData(somarDias(hoje(), -(deIso(hoje()).getDay() + 1)));
$('mudar-data').onclick = () => abrirMes(!$('mes').classList.contains('on'));
$('mes-anterior').onclick = () => mudarMes(-1);
$('mes-seguinte').onclick = () => mudarMes(1);
$('dias').onclick = (e) => {
  const dia = e.target.closest('.dia')?.dataset.dia;
  if (dia) { escolherData(dia); abrirMes(false); }
};
$('dias').onkeydown = (e) => {
  const passo = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
  if (!passo) return;
  e.preventDefault();
  const alvo = somarDias(e.target.dataset.dia ?? escolha.data, passo);
  if (alvo > hoje()) return;
  escolherData(alvo);
  document.querySelector(`[data-dia="${alvo}"]`).focus();
};
$('escolher').onclick = () => {
  if (escolha.tipo) return $('arquivos').click();
  avisar('Toque em um dos quatro tipos para continuar.');
  chamarTipos();
};
$('arquivos').onchange = (e) => { const lista = [...e.target.files]; e.target.value = ''; adicionar(lista); };

$('abrir-painel').onclick = () => abrirPainel(!$('envios').classList.contains('aberto'));
const abrirUploads = () => { $('uploads').showModal(); arrumarLista(); };
$('abrir-uploads').onclick = abrirUploads;
$('ampliar').onclick = abrirUploads;
$('uploads').onclose = arrumarLista;
$('abrir-ajuda').onclick = () => $('ajuda').showModal();
$('ajuda').onclick = (e) => { if (e.target === $('ajuda')) $('ajuda').close(); };
for (const botao of document.querySelectorAll('[data-fechar]')) botao.onclick = () => botao.closest('dialog').close();

// ---------- instalar como app ----------
document.body.classList.toggle('como-app', comoApp);
// O iPhone guarda no ícone o endereço aberto, e o app dele não enxerga a memória do Safari: a chave precisa estar no endereço.
// O manifesto trocaria esse endereço pelo da página sem a chave, por isso só entra nos outros aparelhos.
if (!iPhone) document.head.append(Object.assign(document.createElement('link'), { rel: 'manifest', href: 'app.webmanifest' }));
else if (chaveDoLink && !location.hash) history.replaceState(null, '', `#${encodeURIComponent(chaveDoLink)}`);

let convite = null; // o navegador oferece a instalação com um toque
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); convite = e; $('instalar-agora').hidden = false; });
addEventListener('appinstalled', () => { document.body.classList.add('como-app'); $('instalar').close(); });
$('instalar-agora').onclick = async () => {
  const pedido = convite;
  convite = null; // cada convite só vale uma vez; se a pessoa desistir, o passo a passo continua ali
  $('instalar-agora').hidden = true;
  await pedido?.prompt();
};
function mostrarGuia(aparelho) {
  $('instalar').dataset.ver = aparelho;
  for (const botao of document.querySelectorAll('[data-aparelho]')) botao.setAttribute('aria-pressed', String(botao.dataset.aparelho === aparelho));
}
for (const botao of document.querySelectorAll('[data-aparelho]')) botao.onclick = () => mostrarGuia(botao.dataset.aparelho);
for (const botao of document.querySelectorAll('[data-instalar]')) botao.onclick = () => $('instalar').showModal();
mostrarGuia(iPhone ? 'iphone' : 'android');
if (!/Android/.test(navigator.userAgent)) escrever($('instalar-agora'), 'Instalar neste computador');

$('colar-link').onsubmit = async (e) => {
  e.preventDefault();
  const chave = lerLink($('link-novo').value);
  escrever($('erro-link'), '');
  if (!chave) return escrever($('erro-link'), 'Cole o link inteiro, inclusive a parte depois do #.');
  const r = await fetch('/api/acesso', { headers: { 'x-chave': chave } }).catch(() => null);
  if (!r?.ok) return escrever($('erro-link'), r?.status === 401 ? 'Este link também não está valendo.' : 'Não deu para conferir. Tente de novo.');
  memoria.gravar('chave', chave);
  if (location.hash && !iPhone) history.replaceState(null, '', location.pathname);
  location.reload();
};

// No computador, dá para soltar os arquivos em qualquer lugar da página.
addEventListener('dragover', (e) => { e.preventDefault(); if (!$('escolher').classList.contains('soltar')) desenharQuadro(true); });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) desenharQuadro(); });
addEventListener('drop', (e) => {
  e.preventDefault();
  desenharQuadro();
  if (!$('formulario').hidden) adicionar([...e.dataTransfer.files]);
});

if (!chaveDoLink) bloquear();
else api('/api/acesso').then(() => { memoria.gravar('chave', chaveDoLink); return recuperar(); }).catch(() => { /* 401 já bloqueia; queda de rede não */ });
