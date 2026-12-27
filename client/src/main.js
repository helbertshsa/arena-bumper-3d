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
  toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 3200);
}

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

// Elementos Pódio
const podiumTitle = document.getElementById('podium-title');
const podiumSubtitle = document.getElementById('podium-subtitle');
const podiumList = document.getElementById('podium-list');
const btnPodiumLobby = document.getElementById('btn-podium-lobby');
const btnPodiumWait = document.getElementById('btn-podium-wait');

// Estado da aplicação
let currentUser = getSavedUser();
let currentRoom = null;

const net = new NetworkClient();
const game = new Game3D(document.getElementById('game-container'), (input) => {
  net.sendInput(input);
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
  currentUser = loginAsGuest(inputNickname.value);
  updateUserUI();
});

btnLogout.addEventListener('click', () => {
  clearUser();
  currentUser = null;
  updateUserUI();
});

// Eventos de UI — Salas
async function connectAndRun(action) {
  try {
    await net.connect();
    action();
  } catch (err) {
    showToast(err.message || 'Erro de conexão com o servidor.');
  }
}

btnQuickPlay.addEventListener('click', () => {
  const name = ensurePlayerName();
  connectAndRun(() => net.joinPublic(name));
});

btnCreatePrivate.addEventListener('click', () => {
  const name = ensurePlayerName();
  connectAndRun(() => net.createPrivate(name));
});

btnJoinPrivate.addEventListener('click', () => {
  const code = inputRoomCode.value.trim().toUpperCase();
  if (code.length !== 4) {
    showToast('Digite um código de sala com 4 letras.');
    return;
  }
  const name = ensurePlayerName();
  connectAndRun(() => net.joinPrivate(code, name));
});

btnLeaveRoom.addEventListener('click', () => {
  net.leaveRoom();
  currentRoom = null;
  game.setActive(false);
  showScreen('lobby');
});

btnStartMatch.addEventListener('click', () => {
  net.startMatch();
});

btnPodiumLobby.addEventListener('click', () => {
  net.leaveRoom();
  currentRoom = null;
  game.setActive(false);
  refreshRanking();
  showScreen('lobby');
});

btnPodiumWait.addEventListener('click', () => {
  showScreen('waiting');
});

// Eventos de Rede
net.on('error', (data) => {
  showToast(data.message || 'Erro no servidor.');
});

net.on('joined_room', (room) => {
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
  game.resetArena(data.ringRadii);
  game.setMatchPlayers(data.players, net.playerId);
  game.setActive(true);

  hudRoom.textContent = data.roomId;
  hudTimer.textContent = formatTime(data.duration);
  hudAlive.textContent = `${data.players.length}/${data.players.length}`;
  hudWarning.classList.add('hidden');
  hudEliminated.classList.add('hidden');
  hudDashFill.style.width = '100%';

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
  }
});

net.on('bump', (data) => {
  if (data.aId === net.playerId || data.bId === net.playerId || data.strong) {
    game.triggerBumpShake(data.strong);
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
  if (!screens.lobby.classList.contains('active')) {
    game.setActive(false);
    showToast('Conexão perdida com o servidor.');
    showScreen('lobby');
  }
});

// Controles Mobile (Joystick + Botões)
let joyTouchId = null;
const maxJoyRadius = 36;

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

function resetJoystick() {
  joyTouchId = null;
  joystickStick.style.transform = 'translate(0px, 0px)';
  game.setMobileMove(0, 0);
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
