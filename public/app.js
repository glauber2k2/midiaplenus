import { enviarArquivo, SessaoExpirada } from './envio.js';
import { ErroZip, listarZip } from './zip.js';

const SIMULTANEOS = 2;
const VALIDADE_SESSAO = 6 * 24 * 3600 * 1000; // o Google guarda por 7 dias
const SEM_AVANCO = 60_000;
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

const chaveDoLink = decodeURIComponent(location.hash.slice(1)) || memoria.ler('chave') || '';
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
    const vigiar = () => { clearTimeout(relogio); relogio = setTimeout(() => xhr.abort(), SEM_AVANCO); };
    const cancelar = () => xhr.abort();
    xhr.open('PUT', sessao);
    xhr.setRequestHeader('Content-Range', `bytes ${inicio}-${inicio + blob.size - 1}/${total}`);
    xhr.upload.onprogress = (e) => { vigiar(); aoProgredir(e.loaded); };
    xhr.onload = () => resolver(xhr.status);
    xhr.onerror = xhr.onabort = () => rejeitar(new Error('A conexão caiu.'));
    xhr.onloadend = () => { clearTimeout(relogio); sinal.removeEventListener('abort', cancelar); };
    sinal.addEventListener('abort', cancelar);
    vigiar();
    xhr.send(blob);
  });
}

// Espera cada vez mais entre tentativas; sem internet, espera ela voltar.
function esperar(falhas, sinal) {
  return new Promise((resolver) => {
    const pronto = () => { clearTimeout(relogio); removeEventListener('online', pronto); resolver(); };
    const relogio = navigator.onLine ? setTimeout(pronto, Math.min(30, 2 ** falhas) * 1000) : undefined;
    addEventListener('online', pronto);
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
  while (itens.filter((i) => ativo(i)).length < SIMULTANEOS) {
    const proximo = itens.find((i) => i.estado === 'aguardando');
    if (!proximo) break;
    mudar(proximo, 'preparando');
    enviar(proximo).finally(processarFila);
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
      const sessao = retomar ? salva.sessao : await insistir(item, () => abrirSessao(arquivo, lote));
      sinal.throwIfAborted();
      if (!retomar) memoria.gravar(item.marca, { sessao, em: Date.now() });
      item.medida = null;
      try {
        await enviarArquivo({
          arquivo, sessao, retomar, sinal, enviarParte,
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

async function abrirSessao(arquivo, lote) {
  lote.pasta ??= api('/api/pastas', { tipo: lote.tipo, data: lote.data });
  const { pastaId } = await lote.pasta.catch((erro) => { lote.pasta = null; throw erro; });
  const { sessao } = await api('/api/envios', { pastaId, nome: arquivo.name, mime: arquivo.type, tamanho: arquivo.size });
  return sessao;
}

// ---------- lista de envios ----------
const ativo = (i) => ['preparando', 'enviando', 'reconectando'].includes(i.estado);
const pendente = (i) => ativo(i) || i.estado === 'aguardando';
const unicos = (lista) => [...new Set(lista)];
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

function progredir(item, bytes) {
  const agora = Date.now();
  item.medida ??= { bytes, em: agora };
  const segundos = (agora - item.medida.em) / 1000;
  item.velocidade = segundos > 4 ? Math.max(0, bytes - item.medida.bytes) / segundos : 0;
  item.enviados = bytes;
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
    el.classList.remove('aguardando', 'preparando', 'enviando', 'reconectando', 'enviado', 'erro');
    el.classList.add(estado);
    el.querySelector('.repetir').hidden = estado !== 'erro' || Boolean(item.recusado);
    el.querySelector('.cancelar').setAttribute('aria-label', `${estado === 'erro' ? 'Remover' : 'Cancelar'} ${item.arquivo.name}`);
  }
  el.querySelector('.arco').setAttribute('stroke-dasharray', `${(100 * fracao).toFixed(1)} 200`);
  escreverInfo(item);
  if (alerta !== undefined || trocou) mostrarAlerta(item, alerta ?? (estado === 'erro' ? '' : item.dica));
  atualizarResumo();
}

function escreverInfo(item) {
  const inicio = {
    aguardando: 'Na fila, ', preparando: 'Preparando, ', reconectando: 'Reconectando, ', enviado: 'Enviado, ', erro: 'Não enviado, ',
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
  const validos = itens.filter((i) => i.estado !== 'erro');
  const restam = validos.filter(pendente);
  const enviados = validos.length - restam.length;
  const erros = itens.length - validos.length;
  const bytes = validos.reduce((soma, i) => soma + i.arquivo.size, 0);
  const jaForam = validos.reduce((soma, i) => soma + (i.enviados ?? 0), 0);
  const fracao = bytes ? jaForam / bytes : 0;
  const velocidade = validos.filter((i) => i.estado === 'enviando').reduce((soma, i) => soma + (i.velocidade ?? 0), 0);
  const falta = velocidade ? tempo((bytes - jaForam) / velocidade) : '';
  const videos = validos.filter((i) => i.video).length;
  const fotos = validos.length - videos;
  const partes = [fotos && plural(fotos, 'foto', 'fotos'), videos && plural(videos, 'vídeo', 'vídeos')].filter(Boolean).join(', ');
  const problemas = plural(erros, 'arquivo com problema', 'arquivos com problema');

  const titulo = restam.length ? `Enviando ${plural(restam.length, 'item', 'itens')}`
    : erros ? (enviados ? `${enviados} de ${itens.length} enviados` : 'Nada foi enviado')
      : plural(enviados, 'envio concluído', 'envios concluídos');
  const andamento = `${Math.floor(100 * fracao)}% de ${tamanhoLegivel(bytes)}`;
  const curto = restam.length ? andamento + (falta ? `, ${falta}` : '') : erros ? problemas : partes;
  const longo = restam.length ? `${andamento}${falta ? `, ${falta}` : ''}. Mantenha esta tela aberta até terminar.`
    : erros ? `${problemas}. Veja abaixo o que não foi enviado.` : 'Já pode fechar a página.';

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
  definir($('numeros'), { 'Concluídos': `${enviados} de ${itens.length}`, Arquivos: partes || 'Nenhum', Tamanho: total, Culto: datas });
  manterTelaAcesa(restam.length > 0);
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
    if (itens.some((i) => i.marca === marca)) { repetidos += 1; continue; }
    const el = $('modelo').content.firstElementChild.cloneNode(true);
    const video = arquivo.type.startsWith('video/') || VIDEO.test(arquivo.name);
    const item = { arquivo, lote, marca, el, video, controle: new AbortController() };
    el.classList.add(lote.tipo);
    el.classList.toggle('video', video);
    el.querySelector('.nome').textContent = arquivo.name;
    el.querySelector('.repetir').onclick = () => repetir(item);
    el.querySelector('.cancelar').onclick = () => cancelar(item);
    itens.push(item);
    const aceito = /^(image|video)\//.test(arquivo.type) || VIDEO.test(arquivo.name) || FOTO.test(arquivo.name);
    const recusa = problema || (ehZip(arquivo) ? 'Para enviar um zip, escolha o tipo Fotos.' : !aceito ? 'Só dá para enviar fotos e vídeos.' : arquivo.size > LIMITE ? 'Este arquivo passa do limite de 6 GB.' : arquivo.size === 0 ? 'Este arquivo está vazio.' : '');
    item.recusado = Boolean(recusa);
    mudar(item, recusa ? 'erro' : 'aguardando', recusa || undefined);
    if (recusa) continue;
    novos.push(item);
    if (!arquivo.abrir) descrever(item, arquivo);
  }
  if (repetidos) avisar(repetidos === 1 ? 'Um arquivo já estava na lista.' : `${repetidos} arquivos já estavam na lista.`);
  lancar(novos);
  arrumarLista();
  desenharMes();
  processarFila();
}

function repetir(item) { mudar(item, 'aguardando'); processarFila(); }

function cancelar(item) {
  item.estado = 'cancelado';
  item.controle.abort();
  memoria.apagar(item.marca);
  itens.splice(itens.indexOf(item), 1);
  item.el.remove();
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
addEventListener('beforeunload', (e) => { if (itens.some(pendente)) e.preventDefault(); });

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
    const usados = itens.filter((i) => i.lote.data === iso && i.estado !== 'erro').length;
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
function bloquear() { $('pergunta').hidden = true; $('formulario').hidden = true; $('bloqueio').hidden = false; }
function hoje() { return paraIso(new Date()); }
function tamanhoLegivel(bytes) {
  const [valor, unidade] = bytes >= 1e9 ? [bytes / 1e9, 'GB'] : bytes >= 1e6 ? [bytes / 1e6, 'MB'] : [bytes / 1e3, 'KB'];
  return `${valor.toLocaleString('pt-BR', { maximumFractionDigits: valor < 10 ? 1 : 0 })} ${unidade}`;
}
function tempo(segundos) {
  if (segundos < 60) return 'falta menos de 1 min';
  const min = Math.round(segundos / 60);
  return min < 60 ? `faltam ${min} min` : `faltam ${Math.floor(min / 60)} h ${min % 60} min`;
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

// No computador, dá para soltar os arquivos em qualquer lugar da página.
addEventListener('dragover', (e) => { e.preventDefault(); if (!$('escolher').classList.contains('soltar')) desenharQuadro(true); });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) desenharQuadro(); });
addEventListener('drop', (e) => {
  e.preventDefault();
  desenharQuadro();
  if (!$('formulario').hidden) adicionar([...e.dataTransfer.files]);
});

if (!chaveDoLink) bloquear();
else api('/api/acesso').then(() => memoria.gravar('chave', chaveDoLink)).catch(() => { /* 401 já bloqueia; queda de rede não */ });
