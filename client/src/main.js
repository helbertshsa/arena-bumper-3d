import {
  clearUser,
  getSavedUser,
  initGoogleAuth,
  loginAsGuest,
} from './auth.js';
import { soundFX } from './audio.js';
import {
  ACCESSORIES,
  BODY_TYPES,
  COLOR_PALETTE,
  getGuestRandomCustomization,
  loadProfileCustomization,
  saveProfileCustomization,
} from './customization.js';
import { Game3D } from './game3d.js';
import { NetworkClient } from './network.js';
import { AvatarPreview3D } from './preview3d.js';
import {
  buscarRanking,
  isSupabaseRankingEnabled,
  salvarVitoria,
} from './ranking.js';
import { TrainingMatch } from './training.js';
import { VoiceChatManager } from './voice.js';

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
const btnTraining = document.getElementById('btn-training');
const btnCreatePrivate = document.getElementById('btn-create-private');
const inputRoomCode = document.getElementById('input-room-code');
const btnJoinPrivate = document.getElementById('btn-join-private');
const btnOpenCustomize = document.getElementById('btn-open-customize');
const rankingList = document.getElementById('ranking-list');
const rankingSource = document.getElementById('ranking-source');

// Elementos Modal de Personalização
const customizeModal = document.getElementById('customize-modal');
const btnCloseCustomize = document.getElementById('btn-close-customize');
const btnSaveCustomize = document.getElementById('btn-save-customize');
const preview3dContainer = document.getElementById('customize-preview-3d');
const modalColorPicker = document.getElementById('modal-color-picker');
const modalBodyPicker = document.getElementById('modal-body-picker');
const modalAccPicker = document.getElementById('modal-acc-picker');

// Elementos Sala de Espera
const waitingTypeBadge = document.getElementById('waiting-type-badge');
const waitingRoomCode = document.getElementById('waiting-room-code');
const waitingStatus = document.getElementById('waiting-status');
const btnWaitingCustomize = document.getElementById('btn-waiting-customize');
const btnVoiceMicWait = document.getElementById('btn-voice-mic-wait');
const btnVoiceListenWait = document.getElementById('btn-voice-listen-wait');
const waitingPlayers = document.getElementById('waiting-players');
const btnLeaveRoom = document.getElementById('btn-leave-room');
const btnStartMatch = document.getElementById('btn-start-match');

// Elementos HUD
const btnExitTraining = document.getElementById('btn-exit-training');
const btnVoiceMicHud = document.getElementById('btn-voice-mic');
const btnVoiceListenHud = document.getElementById('btn-voice-listen');
const btnCameraMode = document.getElementById('btn-camera-mode');
const btnUsePower = document.getElementById('btn-use-power');
const hudAlive = document.getElementById('hud-alive');
const hudTimer = document.getElementById('hud-timer');
const hudRoom = document.getElementById('hud-room');
const hudWarning = document.getElementById('hud-warning');
const hudEliminated = document.getElementById('hud-eliminated');
const hudDashFill = document.getElementById('hud-dash-fill');

// Elementos Mobile
const joystickZone = document.getElementById('joystick-zone');
const joystickStick = document.getElementById('joystick-stick');
const btnMobilePower = document.getElementById('btn-mobile-power');
const btnMobileJump = document.getElementById('btn-mobile-jump');
const btnMobileDash = document.getElementById('btn-mobile-dash');
const mobileDashCd = document.getElementById('mobile-dash-cd');

// Elementos Pódio
const podiumTitle = document.getElementById('podium-title');
const podiumSubtitle = document.getElementById('podium-subtitle');
const podiumRankingNote = document.getElementById('podium-ranking-note');
const podiumList = document.getElementById('podium-list');
const btnPodiumLobby = document.getElementById('btn-podium-lobby');
const btnPodiumWait = document.getElementById('btn-podium-wait');

// Botões de Som / Mudo
const btnMuteLobby = document.getElementById('btn-mute-lobby');
const btnMuteHud = document.getElementById('btn-mute-hud');

const ICON_SOUND_ON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path><path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path></svg>`;
const ICON_SOUND_OFF = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><line x1="23" y1="9" x2="17" y2="15"></line><line x1="17" y1="9" x2="23" y2="15"></line></svg>`;

function syncMuteButtons() {
  const muted = soundFX.isMuted;
  for (const btn of [btnMuteLobby, btnMuteHud]) {
    if (!btn) continue;
    btn.classList.toggle('is-muted', muted);
    btn.setAttribute('aria-pressed', muted ? 'true' : 'false');
    btn.title = muted ? 'Ativar som' : 'Silenciar som';
    const iconSlot = btn.querySelector('.mute-icon');
    if (iconSlot) iconSlot.innerHTML = muted ? ICON_SOUND_OFF : ICON_SOUND_ON;
  }
}

for (const btn of [btnMuteLobby, btnMuteHud]) {
  if (!btn) continue;
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    soundFX.toggleMute();
    syncMuteButtons();
    if (!soundFX.isMuted) {
      soundFX.playClick();
    }
  });
}
syncMuteButtons();

// Estado de áudio da partida
let lastRingIndex = 0;
let lastWarningRing = -1;
let prevLocalGrounded = true;
let prevLocalDashing = false;

function getGoogleAccountId() {
  if (!currentUser || currentUser.isGuest !== false) return null;
  return currentUser.id || currentUser.email || null;
}

// Limpeza cirúrgica de chaves legadas em localStorage/sessionStorage (preserva sb-* do Supabase e preferência de mudo)
function purgeLegacyStorage() {
  const isLegacyKey = (key) => {
    if (!key || key.startsWith('sb-') || key === 'arena_bumper_muted') return false;
    return (
      key.startsWith('arena_bumper_') ||
      key.startsWith('bumper_custom') ||
      key.startsWith('guest_')
    );
  };
  for (const storage of [window.localStorage, window.sessionStorage]) {
    try {
      const toDelete = [];
      for (let i = 0; i < storage.length; i++) {
        const k = storage.key(i);
        if (isLegacyKey(k)) toDelete.push(k);
      }
      for (const k of toDelete) storage.removeItem(k);
    } catch {
      // ignora erro de storage restrito
    }
  }
}
purgeLegacyStorage();

// Estado da aplicação (em memória)
let currentUser = getSavedUser();
let currentCustomization = getGuestRandomCustomization();
let draftCustomization = { ...currentCustomization };
let currentRoom = null;
let trainingMatch = null;
let isBusy = false;
let pendingCancelFn = null;
const recordedMatchIds = new Set();

const CONNECT_TIMEOUT_MS = 18000;
const LOBBY_ACTION_BTNS = [
  btnQuickPlay,
  btnTraining,
  btnCreatePrivate,
  btnJoinPrivate,
  btnGuest,
  btnLogout,
  btnOpenCustomize,
];

const net = new NetworkClient();
const game = new Game3D(
  document.getElementById('game-container'),
  (input) => {
    if (trainingMatch?.running) {
      trainingMatch.setLocalInput(input);
    } else {
      net.sendInput(input);
    }
  },
  (mode) => {
    btnCameraMode.textContent = mode === 'third_person' ? 'Câmera: 3ª Pessoa' : 'Câmera: Arena';
  }
);

const preview3D = new AvatarPreview3D(preview3dContainer);
const voice = new VoiceChatManager(net, {
  onSpeakingChange: (playerId, speaking) => {
    game.setPlayerSpeaking(playerId, speaking);
  },
  onStatusMessage: (msg) => {
    showToast(msg);
  },
});

function syncVoiceButtons() {
  const micOn = voice.micEnabled;
  const listenOn = voice.listenEnabled;

  for (const btn of [btnVoiceMicWait, btnVoiceMicHud]) {
    if (!btn) continue;
    btn.textContent = micOn ? 'Mic: On' : 'Mic: Off';
    btn.classList.toggle('btn-voice-on', micOn);
  }
  for (const btn of [btnVoiceListenWait, btnVoiceListenHud]) {
    if (!btn) continue;
    btn.textContent = btn === btnVoiceListenWait
      ? (listenOn ? 'Ouvir Voz: On' : 'Ouvir Voz: Mudo')
      : (listenOn ? 'Voz: On' : 'Voz: Mudo');
    btn.classList.toggle('btn-voice-muted', !listenOn);
  }
}

for (const btn of [btnVoiceMicWait, btnVoiceMicHud]) {
  btn?.addEventListener('click', async (e) => {
    e.stopPropagation();
    soundFX.playClick();
    await voice.setMicEnabled(!voice.micEnabled);
    syncVoiceButtons();
  });
}

for (const btn of [btnVoiceListenWait, btnVoiceListenHud]) {
  btn?.addEventListener('click', (e) => {
    e.stopPropagation();
    soundFX.playClick();
    voice.setListenEnabled(!voice.listenEnabled);
    syncVoiceButtons();
  });
}
syncVoiceButtons();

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
  soundFX.playClick();
  if (pendingCancelFn) {
    pendingCancelFn();
  } else {
    setLobbyBusy(false);
  }
});

function updateUserUI() {
  const isGoogleUser = Boolean(getGoogleAccountId());
  voice.setVoiceAllowed(isGoogleUser);
  btnVoiceMicWait.classList.toggle('hidden', !isGoogleUser);
  btnVoiceListenWait.classList.toggle('hidden', !isGoogleUser);
  syncVoiceButtons();

  if (currentUser) {
    userBadge.classList.remove('hidden');
    authControls.classList.add('hidden');
    userNameLabel.textContent = currentUser.name;
    userStatusLabel.textContent = currentUser.isGuest ? 'Convidado' : 'Conta Google';
    userAvatar.style.display = currentUser.avatar ? 'block' : 'none';
    if (currentUser.avatar) userAvatar.src = currentUser.avatar;
    btnOpenCustomize.classList.toggle('hidden', !isGoogleUser);
  } else {
    userBadge.classList.add('hidden');
    authControls.classList.remove('hidden');
    btnOpenCustomize.classList.add('hidden');
  }

  if (!isGoogleUser) {
    currentCustomization = getGuestRandomCustomization();
  }
}

function getAuthPayload() {
  const accountId = getGoogleAccountId();
  return {
    isGuest: !accountId,
    accountId,
  };
}

function renderColorPicker(container, selectedColorId, takenColorIds, onSelect) {
  if (!container) return;
  container.innerHTML = '';
  for (const color of COLOR_PALETTE) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'color-swatch';
    btn.style.backgroundColor = color.hex;
    btn.title = color.name;
    btn.setAttribute('aria-label', `Cor ${color.name}`);
    const isSelected = color.id === selectedColorId;
    const isTaken = takenColorIds.has(color.id) && !isSelected;
    if (isSelected) btn.classList.add('selected');
    if (isTaken) {
      btn.classList.add('taken');
      btn.disabled = true;
      btn.title = `${color.name} (em uso)`;
    }
    btn.addEventListener('click', () => {
      if (btn.disabled) return;
      soundFX.playClick();
      onSelect(color.id);
    });
    container.appendChild(btn);
  }
}

function renderPillPicker(container, items, selectedId, onSelect) {
  if (!container) return;
  container.innerHTML = '';
  for (const item of items) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pill-option';
    btn.textContent = item.name;
    if (item.id === selectedId) btn.classList.add('selected');
    btn.addEventListener('click', () => {
      soundFX.playClick();
      onSelect(item.id);
    });
    container.appendChild(btn);
  }
}

function renderCustomizeModalPickers(takenColorIds = new Set()) {
  renderColorPicker(
    modalColorPicker,
    draftCustomization.colorId,
    takenColorIds,
    (colorId) => {
      draftCustomization = { ...draftCustomization, colorId };
      preview3D.setCustomization(draftCustomization);
      renderCustomizeModalPickers(takenColorIds);
    }
  );
  renderPillPicker(modalBodyPicker, BODY_TYPES, draftCustomization.bodyType, (bodyType) => {
    draftCustomization = { ...draftCustomization, bodyType };
    preview3D.setCustomization(draftCustomization);
    renderCustomizeModalPickers(takenColorIds);
  });
  renderPillPicker(modalAccPicker, ACCESSORIES, draftCustomization.accessoryId, (accessoryId) => {
    draftCustomization = { ...draftCustomization, accessoryId };
    preview3D.setCustomization(draftCustomization);
    renderCustomizeModalPickers(takenColorIds);
  });
}

function openCustomizeModal() {
  const accountId = getGoogleAccountId();
  if (!accountId) {
    showToast('Entre com Google para personalizar seu Bumper.');
    return;
  }
  draftCustomization = { ...currentCustomization };
  const takenColorIds = new Set();
  if (currentRoom && screens.waiting.classList.contains('active')) {
    for (const p of currentRoom.players) {
      if (p.id !== net.playerId && p.customization?.colorId) {
        takenColorIds.add(p.customization.colorId);
      }
    }
  }
  customizeModal.classList.remove('hidden');
  preview3D.setCustomization(draftCustomization);
  preview3D.setVisible(true);
  renderCustomizeModalPickers(takenColorIds);
}

function closeCustomizeModal() {
  customizeModal.classList.add('hidden');
  preview3D.setVisible(false);
}

btnOpenCustomize.addEventListener('click', () => {
  if (isBusy) return;
  soundFX.playClick();
  openCustomizeModal();
});

btnWaitingCustomize.addEventListener('click', () => {
  soundFX.playClick();
  openCustomizeModal();
});

btnCloseCustomize.addEventListener('click', () => {
  soundFX.playClick();
  closeCustomizeModal();
});

btnSaveCustomize.addEventListener('click', async () => {
  soundFX.playClick();
  const accountId = getGoogleAccountId();
  if (!accountId) {
    closeCustomizeModal();
    return;
  }
  currentCustomization = { ...draftCustomization };
  btnSaveCustomize.disabled = true;
  await saveProfileCustomization({
    accountId,
    name: currentUser?.name,
    customization: currentCustomization,
  });
  btnSaveCustomize.disabled = false;
  if (currentRoom && screens.waiting.classList.contains('active')) {
    net.updateCustomization(currentCustomization);
  }
  closeCustomizeModal();
  showToast('Personalização salva na nuvem!');
});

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
    li.innerHTML = `<span>#${idx + 1} ${row.name}</span><strong>${row.wins} pts.</strong>`;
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

  const isGoogleUser = Boolean(getGoogleAccountId());
  btnWaitingCustomize.classList.toggle('hidden', !isGoogleUser);
  btnVoiceMicWait.classList.toggle('hidden', !isGoogleUser);
  btnVoiceListenWait.classList.toggle('hidden', !isGoogleUser);

  const meInRoom = room.players.find((p) => p.id === net.playerId);
  if (isGoogleUser && meInRoom?.customization) {
    currentCustomization = {
      ...currentCustomization,
      ...meInRoom.customization,
    };
  }

  if (isGoogleUser) {
    voice.setRoomPeers(room.players, net.playerId);
  } else {
    voice.leaveRoom();
  }
  syncVoiceButtons();

  const isHost = room.hostId === net.playerId;
  const enoughPlayers = room.players.length >= 2;
  btnStartMatch.disabled = !(isHost && enoughPlayers);
  btnStartMatch.style.display = isHost ? 'inline-block' : 'none';

  if (!enoughPlayers) {
    waitingStatus.textContent = 'Aguardando pelo menos 2 jogadores...';
  } else if (room.isPublic && room.countdownSeconds != null) {
    waitingStatus.textContent = `Partida iniciando em ${room.countdownSeconds}s...`;
  } else if (room.isPublic) {
    waitingStatus.textContent = 'Jogadores prontos! Aguardando contagem...';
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
  soundFX.playClick();
  currentUser = loginAsGuest(inputNickname.value);
  updateUserUI();
});

btnLogout.addEventListener('click', () => {
  if (isBusy) return;
  soundFX.playClick();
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
  soundFX.playClick();
  const name = ensurePlayerName();
  connectAndRun(btnQuickPlay, 'Buscando Partida Rápida...', () =>
    net.joinPublic(name, getAuthPayload(), currentCustomization)
  );
});

btnTraining.addEventListener('click', () => {
  if (isBusy || !screens.lobby.classList.contains('active')) return;
  soundFX.playClick();
  const name = ensurePlayerName();
  startLocalTraining(name);
});

btnCreatePrivate.addEventListener('click', () => {
  if (isBusy || !screens.lobby.classList.contains('active')) return;
  soundFX.playClick();
  const name = ensurePlayerName();
  connectAndRun(btnCreatePrivate, 'Criando Sala Privada...', () =>
    net.createPrivate(name, getAuthPayload(), currentCustomization)
  );
});

btnJoinPrivate.addEventListener('click', () => {
  if (isBusy || !screens.lobby.classList.contains('active')) return;
  soundFX.playClick();
  const code = inputRoomCode.value.trim().toUpperCase();
  if (code.length !== 4) {
    showToast('Digite um código de sala com 4 letras.');
    return;
  }
  const name = ensurePlayerName();
  connectAndRun(btnJoinPrivate, `Entrando na sala ${code}...`, () =>
    net.joinPrivate(code, name, getAuthPayload(), currentCustomization)
  );
});

btnCameraMode.addEventListener('click', (e) => {
  e.stopPropagation();
  soundFX.playClick();
  const mode = game.toggleCameraMode();
  btnCameraMode.textContent = mode === 'third_person' ? 'Câmera: 3ª Pessoa' : 'Câmera: Arena';
});

btnUsePower.addEventListener('click', (e) => {
  e.stopPropagation();
  game.triggerUsePower();
});

btnExitTraining.addEventListener('click', () => {
  soundFX.playClick();
  soundFX.stopMusic();
  if (trainingMatch) {
    trainingMatch.stop();
    trainingMatch = null;
  }
  game.setActive(false);
  game.clearPlayers();
  btnExitTraining.classList.add('hidden');
  showScreen('lobby');
});

btnLeaveRoom.addEventListener('click', () => {
  if (isBusy) return;
  soundFX.playClick();
  soundFX.stopMusic();
  voice.leaveRoom();
  syncVoiceButtons();
  net.leaveRoom();
  currentRoom = null;
  game.setActive(false);
  game.clearPlayers();
  setLobbyBusy(false);
  showScreen('lobby');
});

btnStartMatch.addEventListener('click', () => {
  if (btnStartMatch.disabled) return;
  soundFX.playClick();
  btnStartMatch.disabled = true;
  net.startMatch();
});

btnPodiumLobby.addEventListener('click', () => {
  soundFX.playClick();
  soundFX.stopMusic();
  if (trainingMatch) {
    trainingMatch.stop();
    trainingMatch = null;
    game.setActive(false);
    game.clearPlayers();
    btnExitTraining.classList.add('hidden');
    showScreen('lobby');
    return;
  }
  voice.leaveRoom();
  syncVoiceButtons();
  net.leaveRoom();
  currentRoom = null;
  game.setActive(false);
  game.clearPlayers();
  setLobbyBusy(false);
  refreshRanking();
  showScreen('lobby');
});

btnPodiumWait.addEventListener('click', () => {
  soundFX.playClick();
  if (trainingMatch) {
    const name = ensurePlayerName();
    startLocalTraining(name);
    return;
  }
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
  soundFX.playCountdown(false);
});

net.on('countdown_cancelled', () => {
  waitingStatus.textContent = 'Contagem cancelada. Aguardando pelo menos 2 jogadores...';
});

function handleMatchStartUI(data, localId, isTraining = false) {
  setLobbyBusy(false);
  lastRingIndex = 0;
  lastWarningRing = -1;
  prevLocalGrounded = true;
  prevLocalDashing = false;
  soundFX.playCountdown(true);
  soundFX.startMusic();

  game.setCameraMode('arena');
  btnCameraMode.textContent = 'Câmera: Arena';
  game.resetArena(data.ringRadii);
  game.setMatchPlayers(data.players, localId);
  game.setActive(true);

  const showVoiceHud = !isTraining && Boolean(getGoogleAccountId());
  btnExitTraining.classList.toggle('hidden', !isTraining);
  btnVoiceMicHud.classList.toggle('hidden', !showVoiceHud);
  btnVoiceListenHud.classList.toggle('hidden', !showVoiceHud);
  btnUsePower.classList.add('hidden');
  btnMobilePower.classList.add('hidden');
  hudRoom.textContent = data.roomId;
  hudTimer.textContent = formatTime(data.duration);
  hudAlive.textContent = `${data.players.length}/${data.players.length}`;
  hudWarning.classList.add('hidden');
  hudEliminated.classList.add('hidden');
  hudDashFill.style.width = '100%';
  btnMobileDash.classList.remove('cooling');
  mobileDashCd.textContent = 'PRONTO';

  showScreen('hud');
}

function handleStateUI(state, localId) {
  game.applyServerState(state);

  if (state.warningRingIndex >= 0 && state.warningRingIndex !== lastWarningRing) {
    soundFX.playRingWarning();
  }
  lastWarningRing = state.warningRingIndex;

  if (state.ringIndex > lastRingIndex) {
    soundFX.playRingFall();
    lastRingIndex = state.ringIndex;
  }

  const aliveCount = state.players.filter((p) => p.alive).length;
  hudAlive.textContent = `${aliveCount}/${state.players.length}`;
  hudTimer.textContent = formatTime(state.timeLeft);
  hudWarning.classList.toggle('hidden', state.warningRingIndex < 0);

  const me = state.players.find((p) => p.id === localId);
  if (me) {
    if (me.alive) {
      if (prevLocalGrounded && !me.grounded && me.vy > 1) {
        soundFX.playJump();
      }
      if (!prevLocalDashing && me.dashing) {
        soundFX.playDash();
      }
    }
    prevLocalGrounded = me.grounded;
    prevLocalDashing = me.dashing;

    hudEliminated.classList.toggle('hidden', me.alive);
    const hasLaser = me.alive && me.powerUp === 'cyclops_laser';
    btnUsePower.classList.toggle('hidden', !hasLaser);
    btnMobilePower.classList.toggle('hidden', !hasLaser);

    const dashPct = Math.max(0, Math.min(100, (1 - me.dashCooldown / 2.0) * 100));
    hudDashFill.style.width = `${dashPct}%`;

    const cooling = me.dashCooldown > 0.05;
    btnMobileDash.classList.toggle('cooling', cooling);
    mobileDashCd.textContent = cooling ? `${me.dashCooldown.toFixed(1)}s` : 'PRONTO';
  }
}

async function handleMatchEndUI(data, localId) {
  game.setActive(false);
  soundFX.stopMusic();
  btnExitTraining.classList.add('hidden');

  if (data.winner) {
    soundFX.playVictory();
    const iWon = data.winner.id === localId;
    podiumTitle.textContent = iWon ? 'Você Venceu!' : `${data.winner.name} Venceu!`;
    podiumSubtitle.textContent = `Partida encerrada em ${data.duration}s`;

    if (
      data.rankingEligible &&
      iWon &&
      data.matchId &&
      !recordedMatchIds.has(data.matchId)
    ) {
      recordedMatchIds.add(data.matchId);
      await salvarVitoria(data.winner);
      refreshRanking();
    }
  } else {
    podiumTitle.textContent = 'Empate!';
    podiumSubtitle.textContent = `Partida encerrada em ${data.duration}s`;
  }

  if (data.rankingNote) {
    podiumRankingNote.textContent = data.rankingNote;
    podiumRankingNote.classList.remove('hidden');
  } else {
    podiumRankingNote.classList.add('hidden');
  }

  btnPodiumWait.textContent = data.isTraining ? 'Jogar Novamente' : 'Aguardar Próxima';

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
}

function startLocalTraining(playerName) {
  if (trainingMatch) trainingMatch.stop();
  trainingMatch = new TrainingMatch({
    playerName,
    customization: currentCustomization,
    onStart: (data) => handleMatchStartUI(data, 'local_player', true),
    onState: (state) => handleStateUI(state, 'local_player'),
    onBump: (data) => {
      game.triggerBumpShake(data.strong, data.x ?? null, data.z ?? null);
      soundFX.playBump(data.strong ? 1.35 : 0.85);
    },
    onOrbCollected: ({ playerId }) => {
      if (playerId === 'local_player') {
        soundFX.playPowerUp();
        showToast('Poder coletado: Laser Ciclope!');
      }
    },
    onLaserFired: (data) => {
      game.spawnLaserBeam(data);
      soundFX.playLaser();
    },
    onEliminated: ({ playerId, name }) => {
      soundFX.playElimination();
      showToast(playerId === 'local_player' ? 'Você caiu da arena!' : `${name} foi eliminado!`);
    },
    onEnd: (data) => handleMatchEndUI(data, 'local_player'),
  });
  trainingMatch.start();
}

net.on('match_start', (data) => {
  handleMatchStartUI(data, net.playerId, false);
});

net.on('state', (state) => {
  handleStateUI(state, net.playerId);
});

net.on('bump', (data) => {
  if (data.aId === net.playerId || data.bId === net.playerId || data.strong) {
    game.triggerBumpShake(data.strong, data.x ?? null, data.z ?? null);
    soundFX.playBump(data.strong ? 1.35 : 0.85);
  }
});

net.on('orb_collected', ({ playerId }) => {
  if (playerId === net.playerId) {
    soundFX.playPowerUp();
    showToast('Poder coletado: Laser Ciclope!');
  }
});

net.on('laser_fired', (data) => {
  game.spawnLaserBeam(data);
  soundFX.playLaser();
});

net.on('player_eliminated', ({ playerId, name, disconnected }) => {
  soundFX.playElimination();
  if (playerId === net.playerId) {
    showToast('Você caiu da arena!');
  } else if (!disconnected) {
    showToast(`${name} foi eliminado!`);
  }
});

net.on('player_disconnected', ({ playerId, name }) => {
  game.setPlayerDisconnected(playerId);
  const parts = hudAlive.textContent.split('/');
  if (parts.length === 2) {
    const aliveNow = Math.max(0, Number(parts[0]) - 1);
    hudAlive.textContent = `${aliveNow}/${parts[1]}`;
  }
  showToast(`${name} desconectou da partida.`);
});

net.on('match_end', async (data) => {
  await handleMatchEndUI(data, net.playerId);
});

net.on('disconnected', () => {
  setLobbyBusy(false);
  soundFX.stopMusic();
  voice.leaveRoom();
  syncVoiceButtons();
  game.clearPlayers();
  if (!screens.lobby.classList.contains('active')) {
    game.setActive(false);
    showToast('Conexão perdida com o servidor.');
    showScreen('lobby');
  }
});

// Garante saída limpa ao fechar/recarregar aba (evita fantasma ou socket órfão)
window.addEventListener('pagehide', () => {
  voice.leaveRoom();
  net.leaveRoom();
  net.disconnect();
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

btnMobilePower.addEventListener('touchstart', (e) => {
  e.preventDefault();
  game.triggerUsePower();
});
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
  onLogin: async (user) => {
    currentUser = user;
    updateUserUI();
    const accountId = getGoogleAccountId();
    if (accountId) {
      currentCustomization = await loadProfileCustomization(accountId);
      if (!customizeModal.classList.contains('hidden')) {
        draftCustomization = { ...currentCustomization };
        preview3D.setCustomization(draftCustomization);
        renderCustomizeModalPickers();
      }
    }
    showToast(`Bem-vindo, ${user.name}!`);
  },
});
