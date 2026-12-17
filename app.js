'use strict';
const BROKER = 'wss://broker.emqx.io:8084/mqtt';
const $ = id => document.getElementById(id);
const enc = new TextEncoder(), dec = new TextDecoder();
const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const MQTT_JS = 'https://cdnjs.cloudflare.com/ajax/libs/mqtt/5.10.1/mqtt.min.js';
let chave, base, cliente;

// Carrega um script e insiste até conseguir (sinal fraco na estrada).
function carregar(src, falhou) {
  const s = document.createElement('script');
  s.src = src;
  s.onerror = () => { s.remove(); if (falhou) falhou(); setTimeout(() => carregar(src, falhou), 3000); };
  document.head.append(s);
}
function esperarMqtt(status) {
  if (window.mqtt) return Promise.resolve();
  return new Promise(ok => {
    carregar(MQTT_JS, () => status('Sem internet, tentando de novo…'));
    const t = setInterval(() => { if (window.mqtt) { clearInterval(t); ok(); } }, 300);
  });
}

function idDoLink(texto) {
  const m = String(texto).match(/(?:youtu\.be\/|[?&]v=|shorts\/|embed\/|live\/|^)([\w-]{11})(?![\w-])/);
  return m ? m[1] : null;
}

function mostrar(tela) {
  document.querySelectorAll('.tela').forEach(e => e.classList.toggle('on', e.id === tela));
}

// Chave e canal saem do código; o servidor só vê dados cifrados.
async function conectar(codigo, ouvir, aoReceber, aoConectar, status) {
  const material = await crypto.subtle.importKey('raw', enc.encode(codigo), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('tv-carro'), iterations: 200000 }, material, 384));
  chave = await crypto.subtle.importKey('raw', bits.slice(0, 32), 'AES-GCM', false, ['encrypt', 'decrypt']);
  base = 'tvcarro/' + Array.from(bits.slice(32), b => b.toString(16).padStart(2, '0')).join('') + '/';
  await esperarMqtt(status);
  cliente = mqtt.connect(BROKER, { reconnectPeriod: 2000, keepalive: 10, connectTimeout: 8000 });
  const acordar = () => { if (document.visibilityState === 'visible' && !cliente.connected) cliente.reconnect(); };
  document.addEventListener('visibilitychange', acordar);
  addEventListener('online', acordar);
  cliente.on('connect', () => { cliente.subscribe(base + ouvir); status(null); aoConectar(); });
  cliente.on('close', () => status('Sem sinal, tentando de novo…'));
  cliente.on('message', async (_, dados) => {
    try {
      const claro = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: dados.subarray(0, 12) }, chave, dados.subarray(12));
      aoReceber(JSON.parse(dec.decode(claro)));
    } catch (e) { /* mensagem de outra origem */ }
  });
}

async function enviar(destino, msg) {
  if (!cliente || !cliente.connected) return false;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cifra = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, chave, enc.encode(JSON.stringify(msg))));
  const pacote = new Uint8Array(12 + cifra.length);
  pacote.set(iv); pacote.set(cifra, 12);
  cliente.publish(base + destino, pacote);
  return true;
}

/* ---------- iPhone ---------- */
let lista = JSON.parse(localStorage.getItem('lista') || '[]');
let atual = null, sessao = null, contador = 0, espera, visto;
const eu = Math.random().toString(36).slice(2);
const aviso = t => { $('status').textContent = t; };

function desenharLista() {
  $('lista').replaceChildren(...lista.map((id, i) => {
    const d = document.createElement('div');
    d.className = 'video' + (id === atual ? ' ativo' : '');
    const img = new Image();
    img.src = `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
    img.alt = 'Vídeo ' + (i + 1);
    img.onclick = () => comando('video', { ids: lista, i });
    const x = document.createElement('button');
    x.textContent = '✕';
    x.onclick = () => {
      if (!confirm('Tirar este vídeo da lista?')) return;
      lista.splice(i, 1); salvar(); comando('fila', { ids: lista });
    };
    d.append(img, x);
    return d;
  }));
}
function salvar() { localStorage.setItem('lista', JSON.stringify(lista)); desenharLista(); }

async function comando(c, extra) {
  if (!sessao) { aviso('Procurando a TV… ligue o iPad'); enviar('tv', { c: 'ola' }); return; }
  contador = Math.max(contador + 1, Date.now());
  if (!await enviar('tv', { c, s: sessao, de: eu, n: contador, ...extra })) { aviso('Sem conexão, comando não enviado'); return; }
  clearTimeout(espera);
  espera = setTimeout(() => aviso('TV não respondeu, toque de novo'), 4000);
}

function iniciarControle() {
  let codigo = localStorage.getItem('codigo');
  if (!codigo) {
    codigo = Array.from(crypto.getRandomValues(new Uint8Array(8)), b => ALFABETO[b % 32]).join('');
    localStorage.setItem('codigo', codigo);
  }
  localStorage.setItem('papel', 'controle');
  $('codigo').textContent = codigo;
  mostrar('controle');
  desenharLista();
  conectar(codigo, 'controle', m => {
    clearTimeout(espera);
    clearTimeout(visto);
    visto = setTimeout(() => aviso('TV não responde'), 25000);
    sessao = m.s;
    // aplica a playlist recebida uma única vez
    if (Array.isArray(m.ids) && m.ids.length && m.ids.join() !== localStorage.getItem('playlist')) { localStorage.setItem('playlist', m.ids.join()); lista = m.ids; salvar(); }
    aviso(m.erro || (m.bloqueado ? 'Toque em "Tocar" no iPad' : m.carregando ? 'TV carregando…' : m.tocando ? 'TV tocando ▶️' : 'TV pausada ⏸') + (m.mudo ? ' 🔇' : ''));
    if (m.id !== atual) { atual = m.id; desenharLista(); }
  }, () => comando('ola'), s => aviso(s || 'Procurando a TV…'));
}

function adicionar() {
  const texto = $('link').value.trim();
  const pl = texto.match(/[?&]list=(PL[\w-]+)/);
  if (pl) {
    if (!sessao) { aviso('Ligue a TV antes de carregar a playlist'); return; }
    $('link').value = '';
    comando('playlist', { list: pl[1] });
    return;
  }
  const id = idDoLink(texto);
  if (!id) { aviso('Esse link não é do YouTube'); return; }
  if (!lista.includes(id)) lista.push(id);
  $('link').value = '';
  salvar();
  if (sessao) comando('fila', { ids: lista });
}
$('adicionar').onclick = adicionar;
$('link').onkeydown = e => { if (e.key === 'Enter') adicionar(); };
document.querySelectorAll('#botoes button').forEach(b => { b.onclick = () => comando(b.dataset.c); });

/* ---------- iPad ---------- */
let player, pronto = false, fila = [], posicao = 0, bloqueado = false;
let erros = 0, pendente = null, idsNovos = null, erroTexto = '', retomar = 0, conexao = '';
const minha = Math.random().toString(36).slice(2);
const vistos = {};
const validos = ids => ids.filter(id => typeof id === 'string' && /^[\w-]{11}$/.test(id));

function mostrarStatus(t) { $('tvstatus').textContent = t; }
function informar() {
  const estado = pronto ? player.getPlayerState() : null;
  enviar('controle', {
    s: minha, id: fila[posicao] || null, tocando: estado === 1, carregando: !pronto || estado === 3,
    mudo: pronto && player.isMuted(), bloqueado, erro: erroTexto, ids: idsNovos
  });
}
function guardar() {
  localStorage.setItem('fila', JSON.stringify(fila));
  localStorage.setItem('posicao', posicao);
}
function tocarVideo(i, inicio) {
  if (!fila.length) return;
  posicao = (i + fila.length) % fila.length;
  retomar = inicio || 0;
  guardar();
  player.loadVideoById({ videoId: fila[posicao], startSeconds: retomar });
}
// Só carrega a lista e lê os vídeos; a partir daí a fila é nossa.
function abrirPlaylist(list) {
  clearInterval(pendente);
  idsNovos = null;
  player.cuePlaylist({ list, listType: 'playlist' });
  const limite = Date.now() + 15000;
  pendente = setInterval(() => {
    const ids = player.getPlaylist();
    if (ids && ids.length) {
      clearInterval(pendente); pendente = null;
      fila = validos(ids); idsNovos = fila; erros = 0;
      tocarVideo(0);
      informar();
    } else if (Date.now() > limite) {
      clearInterval(pendente); pendente = null;
      erroTexto = 'Playlist não abriu. Ela precisa ser "Não listada"';
      informar();
    }
  }, 500);
}
function obedecer(m) {
  if (m.c === 'ola') { informar(); return; }
  // só aceita comando desta sessão e em ordem, sem depender do relógio do celular
  if (m.s !== minha || typeof m.n !== 'number' || m.n <= (vistos[m.de] || 0)) { informar(); return; }
  vistos[m.de] = m.n;
  if (!pronto) { informar(); return; }
  erroTexto = '';
  if (m.c === 'video' && Array.isArray(m.ids)) {
    fila = validos(m.ids);
    erros = 0;
    tocarVideo(Math.trunc(Number(m.i)) || 0);
    if (!(posicao >= 0)) posicao = 0;
  } else if (m.c === 'fila' && Array.isArray(m.ids)) {
    const id = fila[posicao];
    fila = validos(m.ids);
    posicao = Math.max(0, fila.indexOf(id));
    idsNovos = null;
    guardar();
  } else if (m.c === 'playlist' && /^PL[\w-]+$/.test(m.list)) {
    abrirPlaylist(m.list);
  } else if (m.c === 'pausa') {
    if (player.getPlayerState() === 1) player.pauseVideo(); else player.playVideo();
  } else if (m.c === 'proximo') tocarVideo(posicao + 1);
  else if (m.c === 'anterior') tocarVideo(posicao - 1);
  else if (m.c === 'mudo') { if (player.isMuted()) player.unMute(); else player.mute(); }
  else if (m.c === 'voltar10') player.seekTo(Math.max(0, player.getCurrentTime() - 10), true);
  else if (m.c === 'avancar10') player.seekTo(player.getCurrentTime() + 10, true);
  setTimeout(informar, 600);
}

function bloquear(v) { bloqueado = v; $('tv').classList.toggle('bloqueado', v); }

function manterAcordado() {
  if (navigator.wakeLock && document.visibilityState === 'visible') navigator.wakeLock.request('screen').catch(() => {});
}

function aoMudar(e) {
  if (e.data === 1) {
    bloquear(false);
    erros = 0;
  }
  if (e.data === 0 && !pendente) tocarVideo(posicao + 1);
  informar();
}

function iniciarTv(codigo) {
  localStorage.setItem('papel', 'tv');
  localStorage.setItem('codigo', codigo);
  fila = JSON.parse(localStorage.getItem('fila') || '[]');
  posicao = Number(localStorage.getItem('posicao')) || 0;
  if (posicao >= fila.length) posicao = 0;
  const tempo = Number(localStorage.getItem('tempo')) || 0;
  mostrar('');
  $('tv').classList.add('on');
  manterAcordado();
  document.addEventListener('visibilitychange', manterAcordado);
  const tela = () => mostrarStatus(!pronto ? 'Carregando o YouTube…' : conexao || 'Pronta ✅');
  window.onYouTubeIframeAPIReady = () => {
    player = new YT.Player('player', {
      width: '100%', height: '100%', ...(fila[0] && { videoId: fila[posicao] }),
      playerVars: { playsinline: 1, rel: 0 },
      events: {
        onReady: () => {
          pronto = true;
          tela();
          if (fila.length) tocarVideo(posicao, tempo);
          informar();
        },
        onStateChange: aoMudar,
        onError: () => {
          const falho = fila[posicao];
          if (++erros > fila.length) return;
          setTimeout(() => { if (fila[posicao] === falho) tocarVideo(posicao + 1); }, 2000);
        },
        onAutoplayBlocked: () => { bloquear(true); informar(); }
      }
    });
  };
  carregar('https://www.youtube.com/iframe_api', () => mostrarStatus('Sem internet, tentando de novo…'));
  tela();
  conectar(codigo, 'tv', obedecer, informar, t => { conexao = t || ''; tela(); });
  setInterval(informar, 8000);
  setInterval(() => {
    if (pronto && player.getPlayerState() === 1) localStorage.setItem('tempo', Math.floor(player.getCurrentTime()));
  }, 5000);
}

document.querySelector('.semsinal').onclick = () => mostrar('offline');
$('fechar').onclick = () => mostrar('controle');
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
$('trocar').onclick = () => { localStorage.removeItem('papel'); location.reload(); };
$('trocartv').onclick = () => { if (confirm('Deixar de ser a TV?')) $('trocar').onclick(); };
$('tocar').onclick = () => { if (pronto) player.playVideo(); };
$('souControle').onclick = iniciarControle;
$('souTv').onclick = () => { $('entrada').value = localStorage.getItem('codigo') || ''; mostrar('parear'); };
document.querySelector('.voltar').onclick = () => mostrar('inicio');
$('comecar').onclick = () => {
  const codigo = $('entrada').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (codigo.length === 8) iniciarTv(codigo); else { $('aviso').textContent = 'O código tem 8 letras e números'; $('entrada').focus(); }
};

// Reabre direto no último papel.
if (localStorage.getItem('papel') === 'controle') iniciarControle();
else if (localStorage.getItem('papel') === 'tv' && localStorage.getItem('codigo')) iniciarTv(localStorage.getItem('codigo'));
