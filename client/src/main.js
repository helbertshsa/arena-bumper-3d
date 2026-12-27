import {
  clearUser,
  getSavedUser,
  initGoogleAuth,
  loginAsGuest,
} from './auth.js';
import { Game3D } from './game3d.js';
import { NetworkClient } from './network.js';
import {
  buscarRanking,
  isSupabaseRankingEnabled,
  salvarVitoria,
} from './ranking.js';

// Detecção de tela touch para adaptar legenda e controles
if ('ontouchstart' in window || navigator.maxTouchPoints > 0) {
  document.body.classList.add('has-touch');
}
window.addEventListener(
  'touchstart',
  () => {
    document.body.classList.add('has-touch');
  },
  { once: true, passive: true }
);

// Telas
const screens = {
  lobby: document.getElementById('screen-lobby'),
  waiting: document.getElementById('screen-waiting'),
  hud: document.getElementById('screen-hud'),
  podium: document.getElementById('screen-podium'),
};

function showScreen(name) {
  Object.entries(screens).forEach(([key, el]) => {
    el.classList.toggle('active', key === name);
  });
}

// Toast
const toastEl = document.getElementById('toast');
let toastTimer = null;
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 3400);
}

// Overlay de carregamento (Cold start / Conexão)
const loadingOverlay = document.getElementById('loading-overlay');
const loadingTitle = document.getElementById('loading-title');
const loadingSubtitle = document.getElementById('loading-subtitle');
const btnCancelConnect = document.getElementById('btn-cancel-connect');

// Elementos Auth
const userBadge = document.getElementById('user-badge');
const userAvatar = document.getElementById('user-avatar');
const userNameLabel = document.getElementById('user-name-label');
const userStatusLabel = document.getElementById('user-status-label');
const authControls = document.getElementById('auth-controls');
const inputNickname = document.getElementById('input-nickname');
const btnGuest = document.getElementById('btn-guest');
const btnLogout = document.getElementById('btn-logout');
const googleBtnSlot = document.getElementById('google-btn-slot');
const authHint = document.getElementById('auth-hint');

// Elementos Lobby / Ranking
const btnQuickPlay = document.getElementById('btn-quick-play');
const btnCreatePrivate = document.getElementById('btn-create-private');
const inputRoomCode = document.getElementById('input-room-code');
const btnJoinPrivate = document.getElementById('btn-join-private');
const rankingList = document.getElementById('ranking-list');
const rankingSource = document.getElementById('ranking-source');

// Elementos Sala de Espera
const waitingTypeBadge = document.getElementById('waiting-type-badge');
const waitingRoomCode = document.getElementById('waiting-room-code');
const waitingStatus = document.getElementById('waiting-status');
const waitingPlayers = document.getElementById('waiting-players');
const btnLeaveRoom = document.getElementById('btn-leave-room');
const btnStartMatch = document.getElementById('btn-start-match');

// Elementos HUD
const hudAlive = document.getElementById('hud-alive');
const hudTimer = document.getElementById('hud-timer');
const hudRoom = document.getElementById('hud-room');
const hudWarning = document.getElementById('hud-warning');
const hudEliminated = document.getElementById('hud-eliminated');
const hudDashFill = document.getElementById('hud-dash-fill');

// Elementos Mobile
const joystickZone = document.getElementById('joystick-zone');
const joystickStick = document.getElementById('joystick-stick');
const btnMobileJump = document.getElementById('btn-mobile-jump');
const btnMobileDash = document.getElementById('btn-mobile-dash');
const mobileDashCd = document.getElementById('mobile-dash-cd');

// Elementos Pódio
const podiumTitle = document.getElementById('podium-title');
const podiumSubtitle = document.getElementById('podium-subtitle');
const podiumList = document.getElementById('podium-list');
const btnPodiumLobby = document.getElementById('btn-podium-lobby');
const btnPodiumWait = document.getElementById('btn-podium-wait');

// Estado da aplicação
let currentUser = getSavedUser();
let currentRoom = null;
let isBusy = false;
let pendingCancelFn = null;

const CONNECT_TIMEOUT_MS = 18000;
const LOBBY_ACTION_BTNS = [
  btnQuickPlay,
  btnCreatePrivate,
  btnJoinPrivate,
  btnGuest,
  btnLogout,
];

const net = new NetworkClient();
const game = new Game3D(document.getElementById('game-container'), (input) => {
  net.sendInput(input);
});

function setLobbyBusy(busy, activeBtn = null, message = 'Conectando ao servidor...') {
  isBusy = busy;
  for (const btn of LOBBY_ACTION_BTNS) {
    if (!btn) continue;
    btn.disabled = busy;
    btn.removeAttribute('aria-busy');
  }
  if (busy && activeBtn) {
    activeBtn.setAttribute('aria-busy', 'true');
  }
  if (busy) {
    loadingTitle.textContent = message;
    loadingSubtitle.textContent =
      'Aguarde um instante. Se o servidor estiver despertando (cold start), pode levar até 15–20s.';
    loadingOverlay.classList.remove('hidden');
  } else {
    loadingOverlay.classList.add('hidden');
    pendingCancelFn = null;
  }
}

btnCancelConnect.addEventListener('click', () => {
  if (pendingCancelFn) {
    pendingCancelFn();
  } else {
    setLobbyBusy(false);
  }
});

function updateUserUI() {
  if (currentUser) {
    userBadge.classList.remove('hidden');
    authControls.classList.add('hidden');
    userNameLabel.textContent = currentUser.name;
    userStatusLabel.textContent = currentUser.isGuest ? 'Convidado' : 'Conta Google';
    userAvatar.style.display = currentUser.avatar ? 'block' : 'none';
    if (currentUser.avatar) userAvatar.src = currentUser.avatar;
  } else {
    userBadge.classList.add('hidden');
    authControls.classList.remove('hidden');
  }
}

function ensurePlayerName() {
  if (currentUser?.name) return currentUser.name;
  currentUser = loginAsGuest(inputNickname.value);
  updateUserUI();
  return currentUser.name;
}

async function refreshRanking() {
  rankingSource.textContent = isSupabaseRankingEnabled() ? 'Supabase' : 'Local';
  const rows = await buscarRanking();
  rankingList.innerHTML = '';
  if (rows.length === 0) {
    rankingList.innerHTML = '<li class="ranking-item">Sem vitórias registradas ainda.</li>';
    return;
  }
  rows.forEach((row, idx) => {
    const li = document.createElement('li');
    li.className = 'ranking-item';
    li.innerHTML = `<span>#${idx + 1} ${row.name}</span><strong>${row.wins} vit.</strong>`;
    rankingList.appendChild(li);
  });
}

function renderWaitingRoom(room) {
  currentRoom = room;
  waitingTypeBadge.textContent = room.isPublic ? 'Partida Rápida' : 'Sala Privada';
  waitingRoomCode.textContent = room.roomId;

  waitingPlayers.innerHTML = '';
  room.players.forEach((p) => {
    const li = document.createElement('li');
    li.className = 'player-item';
    const isHost = p.id === room.hostId;
    const isMe = p.id === net.playerId;
    li.innerHTML = `
      <span class="color-dot" style="background:${p.color}"></span>
      <span>${p.name}${isMe ? ' (Você)' : ''}</span>
      ${isHost ? '<span class="badge" style="margin-left:auto">Anfitrião</span>' : ''}
    `;
    waitingPlayers.appendChild(li);
  });

  const isHost = room.hostId === net.playerId;
  const enoughPlayers = room.players.length >= 2;
  btnStartMatch.disabled = !(isHost && enoughPlayers);
  btnStartMatch.style.display = isHost ? 'inline-block' : 'none';

  if (!enoughPlayers) {
    waitingStatus.textContent = 'Aguardando pelo menos 2 jogadores...';
  } else if (room.isPublic) {
    waitingStatus.textContent = 'Jogadores prontos! A partida começará em instantes...';
  } else {
    waitingStatus.textContent = isHost
      ? 'Tudo pronto! Clique em Iniciar Partida.'
      : 'Aguardando o anfitrião iniciar a partida...';
  }
}

function formatTime(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

// Eventos de UI — Auth
btnGuest.addEventListener('click', () => {
  if (isBusy) return;
  currentUser = loginAsGuest(inputNickname.value);
  updateUserUI();
});

btnLogout.addEventListener('click', () => {
  if (isBusy) return;
  clearUser();
  currentUser = null;
  updateUserUI();
});

// Eventos de UI — Salas com lock contra cliques ansiosos e timeout de cold start
async function connectAndRun(activeBtn, loadingMsg, action) {
  if (isBusy) return;
  setLobbyBusy(true, activeBtn, loadingMsg);

  let cancelled = false;
  let timeoutId = null;

  try {
    await new Promise((resolve, reject) => {
      pendingCancelFn = () => {
        cancelled = true;
        clearTimeout(timeoutId);
        reject(new Error('Conexão cancelada.'));
      };

      timeoutId = setTimeout(() => {
        cancelled = true;
        reject(
          new Error(
            'Tempo limite esgotado (servidor demorou para responder). Tente novamente.'
          )
        );
      }, CONNECT_TIMEOUT_MS);

      net
        .connect()
        .then(() => {
          clearTimeout(timeoutId);
          if (!cancelled) resolve();
        })
        .catch((err) => {
          clearTimeout(timeoutId);
          if (!cancelled) reject(err);
        });
    });

    if (!cancelled) {
      action();
    }
  } catch (err) {
    setLobbyBusy(false);
    showToast(err.message || 'Erro de conexão com o servidor.');
  }
}

btnQuickPlay.addEventListener('click', () => {
  if (isBusy || !screens.lobby.classList.contains('active')) return;
  const name = ensurePlayerName();
  connectAndRun(btnQuickPlay, 'Buscando Partida Rápida...', () => net.joinPublic(name));
});

btnCreatePrivate.addEventListener('click', () => {
  if (isBusy || !screens.lobby.classList.contains('active')) return;
  const name = ensurePlayerName();
  connectAndRun(btnCreatePrivate, 'Criando Sala Privada...', () =>
    net.createPrivate(name)
  );
});

btnJoinPrivate.addEventListener('click', () => {
  if (isBusy || !screens.lobby.classList.contains('active')) return;
  const code = inputRoomCode.value.trim().toUpperCase();
  if (code.length !== 4) {
    showToast('Digite um código de sala com 4 letras.');
    return;
  }
  const name = ensurePlayerName();
  connectAndRun(btnJoinPrivate, `Entrando na sala ${code}...`, () =>
    net.joinPrivate(code, name)
  );
});

btnLeaveRoom.addEventListener('click', () => {
  if (isBusy) return;
  net.leaveRoom();
  currentRoom = null;
  game.setActive(false);
  setLobbyBusy(false);
  showScreen('lobby');
});

btnStartMatch.addEventListener('click', () => {
  if (btnStartMatch.disabled) return;
  btnStartMatch.disabled = true;
  net.startMatch();
});

btnPodiumLobby.addEventListener('click', () => {
  net.leaveRoom();
  currentRoom = null;
  game.setActive(false);
  setLobbyBusy(false);
  refreshRanking();
  showScreen('lobby');
});

btnPodiumWait.addEventListener('click', () => {
  showScreen('waiting');
});

// Eventos de Rede
net.on('error', (data) => {
  setLobbyBusy(false);
  showToast(data.message || 'Erro no servidor.');
});

net.on('joined_room', (room) => {
  setLobbyBusy(false);
  renderWaitingRoom(room);
  showScreen('waiting');
});

net.on('room_update', (room) => {
  renderWaitingRoom(room);
  if (screens.podium.classList.contains('active')) {
    showScreen('waiting');
  }
});

net.on('countdown', ({ seconds }) => {
  waitingStatus.textContent = `Partida iniciando em ${seconds}s...`;
});

net.on('match_start', (data) => {
  setLobbyBusy(false);
  game.resetArena(data.ringRadii);
  game.setMatchPlayers(data.players, net.playerId);
  game.setActive(true);

  hudRoom.textContent = data.roomId;
  hudTimer.textContent = formatTime(data.duration);
  hudAlive.textContent = `${data.players.length}/${data.players.length}`;
  hudWarning.classList.add('hidden');
  hudEliminated.classList.add('hidden');
  hudDashFill.style.width = '100%';
  btnMobileDash.classList.remove('cooling');
  mobileDashCd.textContent = 'PRONTO';

  showScreen('hud');
});

net.on('state', (state) => {
  game.applyServerState(state);

  const aliveCount = state.players.filter((p) => p.alive).length;
  hudAlive.textContent = `${aliveCount}/${state.players.length}`;
  hudTimer.textContent = formatTime(state.timeLeft);
  hudWarning.classList.toggle('hidden', state.warningRingIndex < 0);

  const me = state.players.find((p) => p.id === net.playerId);
  if (me) {
    hudEliminated.classList.toggle('hidden', me.alive);
    const dashPct = Math.max(0, Math.min(100, (1 - me.dashCooldown / 2.0) * 100));
    hudDashFill.style.width = `${dashPct}%`;

    const cooling = me.dashCooldown > 0.05;
    btnMobileDash.classList.toggle('cooling', cooling);
    mobileDashCd.textContent = cooling ? `${me.dashCooldown.toFixed(1)}s` : 'PRONTO';
  }
});

net.on('bump', (data) => {
  if (data.aId === net.playerId || data.bId === net.playerId || data.strong) {
    game.triggerBumpShake(data.strong, data.x ?? null, data.z ?? null);
  }
});

net.on('player_eliminated', ({ playerId, name }) => {
  if (playerId === net.playerId) {
    showToast('Você caiu da arena!');
  } else {
    showToast(`${name} foi eliminado!`);
  }
});

net.on('match_end', async (data) => {
  game.setActive(false);

  if (data.winner) {
    const iWon = data.winner.id === net.playerId;
    podiumTitle.textContent = iWon ? 'Você Venceu!' : `${data.winner.name} Venceu!`;
    podiumSubtitle.textContent = `Partida encerrada em ${data.duration}s`;
    await salvarVitoria(data.winner);
    refreshRanking();
  } else {
    podiumTitle.textContent = 'Empate!';
    podiumSubtitle.textContent = `Partida encerrada em ${data.duration}s`;
  }

  podiumList.innerHTML = '';
  (data.podium || []).forEach((entry) => {
    const li = document.createElement('li');
    li.className = 'podium-item';
    li.innerHTML = `
      <strong>#${entry.place}</strong>
      <span class="color-dot" style="background:${entry.color}"></span>
      <span>${entry.name}</span>
    `;
    podiumList.appendChild(li);
  });

  showScreen('podium');
});

net.on('disconnected', () => {
  setLobbyBusy(false);
  if (!screens.lobby.classList.contains('active')) {
    game.setActive(false);
    showToast('Conexão perdida com o servidor.');
    showScreen('lobby');
  }
});

// Controles Mobile (Joystick 360° + Botões)
let joyTouchId = null;
const maxJoyRadius = 38;

function updateJoystick(clientX, clientY) {
  const rect = joystickZone.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  let dx = clientX - cx;
  let dy = clientY - cy;
  const dist = Math.hypot(dx, dy);
  if (dist > maxJoyRadius) {
    dx = (dx / dist) * maxJoyRadius;
    dy = (dy / dist) * maxJoyRadius;
  }
  joystickStick.style.transform = `translate(${dx}px, ${dy}px)`;
  game.setMobileMove(dx / maxJoyRadius, dy / maxJoyRadius);
}

joystickZone.addEventListener('touchstart', (e) => {
  e.preventDefault();
  const t = e.changedTouches[0];
  joyTouchId = t.identifier;
  updateJoystick(t.clientX, t.clientY);
});

joystickZone.addEventListener('touchmove', (e) => {
  e.preventDefault();
  for (const t of e.changedTouches) {
    if (t.identifier === joyTouchId) {
      updateJoystick(t.clientX, t.clientY);
      break;
    }
  }
});

function resetJoystick(e) {
  for (const t of e.changedTouches) {
    if (t.identifier === joyTouchId) {
      joyTouchId = null;
      joystickStick.style.transform = 'translate(0px, 0px)';
      game.setMobileMove(0, 0);
      break;
    }
  }
}

joystickZone.addEventListener('touchend', resetJoystick);
joystickZone.addEventListener('touchcancel', resetJoystick);

btnMobileJump.addEventListener('touchstart', (e) => {
  e.preventDefault();
  game.triggerMobileJump();
});
btnMobileDash.addEventListener('touchstart', (e) => {
  e.preventDefault();
  game.triggerMobileDash();
});

// Inicialização
updateUserUI();
refreshRanking();
initGoogleAuth({
  buttonContainer: googleBtnSlot,
  hintElement: authHint,
  onLogin: (user) => {
    currentUser = user;
    updateUserUI();
    showToast(`Bem-vindo, ${user.name}!`);
  },
});
