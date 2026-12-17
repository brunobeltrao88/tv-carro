'use strict';
const BROKER = 'wss://broker.emqx.io:8084/mqtt';
const $ = id => document.getElementById(id);
const enc = new TextEncoder(), dec = new TextDecoder();
const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

let chave, base, cliente, ultimo = 0;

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
  if (!window.mqtt) { status('Sem internet. Feche e abra de novo.'); return; }
  cliente = mqtt.connect(BROKER, { reconnectPeriod: 2000 });
  cliente.on('connect', () => { cliente.subscribe(base + ouvir); status('Conectado ✅'); aoConectar(); });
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
let atual = null;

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
    x.onclick = () => { lista.splice(i, 1); salvar(); };
    d.append(img, x);
    return d;
  }));
}
function salvar() { localStorage.setItem('lista', JSON.stringify(lista)); desenharLista(); }

async function comando(c, extra) {
  if (!await enviar('tv', { c, t: Date.now(), ...extra })) $('status').textContent = 'Sem conexão, comando não enviado';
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
  let visto;
  conectar(codigo, 'controle', m => {
    clearTimeout(visto);
    visto = setTimeout(() => { $('status').textContent = 'TV não responde'; }, 25000);
    $('status').textContent = m.bloqueado ? 'Toque em "Tocar" no iPad' : m.tocando ? 'TV tocando ▶️' : 'TV ligada ⏸';
    if (m.id !== atual) { atual = m.id; desenharLista(); }
  }, () => comando('ola'), s => { $('status').textContent = s; });
}

$('adicionar').onclick = () => {
  const id = idDoLink($('link').value.trim());
  if (!id) { $('status').textContent = 'Esse link não é de um vídeo do YouTube'; return; }
  if (!lista.includes(id)) lista.push(id);
  $('link').value = '';
  salvar();
};
document.querySelectorAll('#botoes button').forEach(b => { b.onclick = () => comando(b.dataset.c); });

/* ---------- iPad ---------- */
let player, pronto = false, fila = [], posicao = 0, bloqueado = false;

function informar() {
  enviar('controle', { id: fila[posicao] || null, tocando: pronto && player.getPlayerState() === 1, bloqueado });
}
function tocarVideo(i) {
  if (!fila.length) return;
  posicao = (i + fila.length) % fila.length;
  player.loadVideoById(fila[posicao]);
}
function obedecer(m) {
  // ignora comando antigo ou repetido
  if (typeof m.t !== 'number' || m.t <= ultimo) return;
  ultimo = m.t;
  if (!pronto) return;
  if (m.c === 'video' && Array.isArray(m.ids)) {
    fila = m.ids.filter(id => /^[\w-]{11}$/.test(id));
    localStorage.setItem('fila', JSON.stringify(fila));
    tocarVideo(Number(m.i) || 0);
  } else if (m.c === 'pausa') {
    if (player.getPlayerState() === 1) player.pauseVideo(); else player.playVideo();
  } else if (m.c === 'proximo') tocarVideo(posicao + 1);
  else if (m.c === 'anterior') tocarVideo(posicao - 1);
  else if (m.c === 'mudo') { if (player.isMuted()) player.unMute(); else player.mute(); }
  else if (m.c === 'voltar10') player.seekTo(Math.max(0, player.getCurrentTime() - 10), true);
  else if (m.c === 'avancar10') player.seekTo(player.getCurrentTime() + 10, true);
  setTimeout(informar, 600);
}

function manterAcordado() {
  if (navigator.wakeLock && document.visibilityState === 'visible') navigator.wakeLock.request('screen').catch(() => {});
}

function iniciarTv(codigo) {
  localStorage.setItem('papel', 'tv');
  localStorage.setItem('codigo', codigo);
  fila = JSON.parse(localStorage.getItem('fila') || '[]');
  mostrar('');
  $('tv').classList.add('on');
  manterAcordado();
  document.addEventListener('visibilitychange', manterAcordado);
  const s = document.createElement('script');
  s.src = 'https://www.youtube.com/iframe_api';
  s.onerror = () => { $('tvstatus').textContent = 'Sem internet. Feche e abra de novo.'; };
  window.onYouTubeIframeAPIReady = () => {
    player = new YT.Player('player', {
      width: '100%', height: '100%', ...(fila[0] && { videoId: fila[0] }),
      playerVars: { playsinline: 1, rel: 0 },
      events: {
        onReady: () => { pronto = true; informar(); },
        onStateChange: e => {
          if (e.data === 1) bloqueado = false;
          if (e.data === 0) tocarVideo(posicao + 1);
          informar();
        },
        onError: () => setTimeout(() => tocarVideo(posicao + 1), 2000),
        onAutoplayBlocked: () => { bloqueado = true; informar(); }
      }
    });
  };
  document.head.append(s);
  conectar(codigo, 'tv', obedecer, informar, t => { $('tvstatus').textContent = t; });
  setInterval(informar, 10000);
}

document.querySelector('.semsinal').onclick = () => mostrar('offline');
$('fechar').onclick = () => mostrar('controle');
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
$('trocar').onclick = () => { localStorage.removeItem('papel'); location.reload(); };
$('tocar').onclick = () => { if (pronto) player.playVideo(); };
$('souControle').onclick = iniciarControle;
$('souTv').onclick = () => { $('entrada').value = localStorage.getItem('codigo') || ''; mostrar('parear'); };
document.querySelector('.voltar').onclick = () => mostrar('inicio');
$('comecar').onclick = () => {
  const codigo = $('entrada').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (codigo.length === 8) iniciarTv(codigo); else $('entrada').focus();
};

// Reabre direto no último papel; a TV precisa de um toque para liberar o som.
if (localStorage.getItem('papel') === 'controle') iniciarControle();
else if (localStorage.getItem('papel') === 'tv') $('souTv').click();
