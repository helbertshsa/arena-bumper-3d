import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

// Carrega variáveis de .env local se existir (sem sobrescrever variáveis já definidas no ambiente)
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const envPath = path.join(__dirname, '.env');
if (fs.existsSync(envPath)) {
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim();
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

const PORT = Number(process.env.PORT) || 3001;
const RAW_ORIGINS = process.env.CLIENT_ORIGIN || '*';
const ALLOWED_ORIGINS = RAW_ORIGINS.split(',')
  .map((o) => o.trim())
  .filter(Boolean);

function isOriginAllowed(origin) {
  if (ALLOWED_ORIGINS.includes('*')) return true;
  if (!origin) return true; // Clientes sem header Origin (ex: healthcheck/CLI)
  return ALLOWED_ORIGINS.includes(origin);
}

function setCorsHeaders(req, res) {
  const origin = req.headers.origin;
  if (ALLOWED_ORIGINS.includes('*')) {
    res.setHeader('Access-Control-Allow-Origin', '*');
  } else if (origin && isOriginAllowed(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

// Constantes do jogo
const TICK_RATE = 20; // 20Hz
const DT = 1 / TICK_RATE;
const MAX_PUBLIC_PLAYERS = 6;
const PUBLIC_COUNTDOWN_SECONDS = 10;
const MATCH_DURATION = 90; // segundos
const MIN_RANKING_DURATION = 15; // segundos mínimos para pontuar no ranking
const SHRINK_INTERVAL = 15; // segundos
const WARNING_SECONDS = 3; // piscar vermelho 3s antes
const RING_RADII = [12, 9.5, 7, 4.5, 2.5];
const ELIMINATION_Y = -4;

const PLAYER_RADIUS = 0.5;
const MOVE_SPEED = 7.2;
const ACCEL = 22;
const FRICTION = 10;
const GRAVITY = -22;
const JUMP_VELOCITY = 9.2;
const DASH_IMPULSE = 14.5;
const DASH_DURATION = 0.28;
const DASH_COOLDOWN = 2.0;
const BUMP_BASE_IMPULSE = 6.5;
const BUMP_DASH_IMPULSE = 15.5;

const ORB_SPAWN_INTERVAL = 8.5;
const MAX_ORBS_ON_ARENA = 2;
const ORB_PICKUP_RADIUS = 1.05;
const LASER_RANGE = 10.5;
const LASER_HALF_WIDTH = 0.85;
const LASER_KNOCKBACK = 15.0;

const VALID_BODY_TYPES = new Set(['bumper', 'sphere']);
const VALID_ACCESSORIES = new Set(['none', 'cap', 'crown', 'mohawk', 'pompadour']);

const COLOR_PALETTE = [
  { id: 'sky', hex: '#38bdf8' },
  { id: 'pink', hex: '#f472b6' },
  { id: 'green', hex: '#4ade80' },
  { id: 'amber', hex: '#fbbf24' },
  { id: 'purple', hex: '#a78bfa' },
  { id: 'coral', hex: '#fb7185' },
  { id: 'orange', hex: '#fb923c' },
  { id: 'teal', hex: '#2dd4bf' },
];

/** @type {Map<string, object>} */
const rooms = new Map();
/** @type {Map<import('ws').WebSocket, { playerId: string, roomId: string | null, accountId: string | null, isGuest: boolean }>} */
const clients = new Map();
/** @type {Set<string>} */
const recordedMatchIds = new Set();

let nextPlayerSeq = 1;
let nextPublicSeq = 1;

function generatePrivateCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  if (rooms.has(code)) return generatePrivateCode();
  return code;
}

function getColorById(colorId) {
  return COLOR_PALETTE.find((c) => c.id === colorId) || null;
}

function resolveAvailableColor(room, requestedColorId, excludePlayerId = null) {
  const takenIds = new Set();
  for (const p of room.players.values()) {
    if (p.id !== excludePlayerId && !p.disconnected) {
      takenIds.add(p.customization.colorId);
    }
  }
  const preferred = getColorById(requestedColorId);
  if (preferred && !takenIds.has(preferred.id)) {
    return preferred;
  }
  const firstFree = COLOR_PALETTE.find((c) => !takenIds.has(c.id));
  return firstFree || COLOR_PALETTE[0];
}

function sanitizeCustomization(raw, room, excludePlayerId = null, isGuest = false) {
  if (isGuest) {
    const randomPool = COLOR_PALETTE.filter((c) => {
      for (const p of room.players.values()) {
        if (p.id !== excludePlayerId && !p.disconnected && p.customization.colorId === c.id) {
          return false;
        }
      }
      return true;
    });
    const pick =
      randomPool.length > 0
        ? randomPool[Math.floor(Math.random() * randomPool.length)]
        : resolveAvailableColor(room, null, excludePlayerId);
    return {
      colorId: pick.id,
      bodyType: 'sphere',
      accessoryId: 'none',
    };
  }
  const chosenColor = resolveAvailableColor(room, raw?.colorId, excludePlayerId);
  const bodyType = VALID_BODY_TYPES.has(raw?.bodyType) ? raw.bodyType : 'bumper';
  const accessoryId = VALID_ACCESSORIES.has(raw?.accessoryId) ? raw.accessoryId : 'none';
  return {
    colorId: chosenColor.id,
    bodyType,
    accessoryId,
  };
}

function isGoogleAccountActiveElsewhere(accountId, currentWs) {
  if (!accountId) return false;
  for (const [ws, meta] of clients.entries()) {
    if (ws !== currentWs && !meta.isGuest && meta.accountId === accountId && meta.roomId) {
      const room = rooms.get(meta.roomId);
      const player = room?.players.get(meta.playerId);
      if (player && !player.disconnected) {
        return true;
      }
    }
  }
  return false;
}

function createRoom(id, isPublic) {
  const room = {
    id,
    isPublic,
    state: 'waiting', // 'waiting' | 'playing' | 'ended'
    players: new Map(), // playerId -> playerState
    hostId: null,
    matchId: null,
    matchTime: 0,
    ringIndex: 0,
    currentRadius: RING_RADII[0],
    countdownInterval: null,
    countdownSeconds: null,
    resetTimer: null,
    eliminatedOrder: [],
    distinctGoogleAccounts: new Set(),
    orbs: [],
    orbSpawnTimer: 4.5,
    nextOrbSeq: 1,
  };
  rooms.set(id, room);
  return room;
}

function getActivePlayersCount(room) {
  let count = 0;
  for (const p of room.players.values()) {
    if (!p.disconnected) count++;
  }
  return count;
}

function purgeDisconnectedPlayers(room) {
  for (const [pid, p] of room.players.entries()) {
    if (p.disconnected) {
      room.players.delete(pid);
    }
  }
}

function findOrCreatePublicRoom() {
  for (const room of rooms.values()) {
    if (
      room.isPublic &&
      room.state === 'waiting' &&
      getActivePlayersCount(room) < MAX_PUBLIC_PLAYERS
    ) {
      return room;
    }
  }
  const id = `PUB-${nextPublicSeq++}`;
  return createRoom(id, true);
}

function createPlayerState(id, name, room, auth = {}, customizationRaw = {}) {
  const isGuest = auth?.isGuest !== false || !auth?.accountId;
  const accountId = !isGuest ? String(auth.accountId).slice(0, 128) : null;
  const customization = sanitizeCustomization(customizationRaw, room, null, isGuest);
  const colorObj = getColorById(customization.colorId) || COLOR_PALETTE[0];

  return {
    id,
    name: (name || `Jogador ${id.slice(-3)}`).slice(0, 18),
    color: colorObj.hex,
    customization,
    isGuest,
    accountId,
    disconnected: false,
    x: 0,
    y: 0.5,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: 0,
    grounded: true,
    alive: true,
    dashCooldown: 0,
    dashTimer: 0,
    inputX: 0,
    inputZ: 0,
    jumpQueued: false,
    dashQueued: false,
    usePowerQueued: false,
    powerUp: null,
    lastHitBy: null,
  };
}

function spawnPlayersInCircle(room) {
  const list = Array.from(room.players.values());
  const count = list.length;
  const spawnRadius = Math.min(6.5, Math.max(2.5, count * 1.1));
  list.forEach((p, idx) => {
    const angle = (idx / count) * Math.PI * 2;
    p.x = Math.cos(angle) * spawnRadius;
    p.z = Math.sin(angle) * spawnRadius;
    p.y = 0.5;
    p.vx = 0;
    p.vy = 0;
    p.vz = 0;
    p.yaw = Math.atan2(-p.x, -p.z); // olhando para o centro
    p.grounded = true;
    p.alive = !p.disconnected;
    p.dashCooldown = 0;
    p.dashTimer = 0;
    p.inputX = 0;
    p.inputZ = 0;
    p.jumpQueued = false;
    p.dashQueued = false;
    p.usePowerQueued = false;
    p.powerUp = null;
    p.lastHitBy = null;
  });
}

function sendToClient(ws, type, payload = {}) {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify({ type, ...payload }));
  }
}

function broadcastRoom(room, type, payload = {}) {
  const msg = JSON.stringify({ type, ...payload });
  for (const [ws, meta] of clients.entries()) {
    if (meta.roomId === room.id && ws.readyState === ws.OPEN) {
      ws.send(msg);
    }
  }
}

function serializeRoomLobby(room) {
  return {
    roomId: room.id,
    isPublic: room.isPublic,
    state: room.state,
    hostId: room.hostId,
    maxPlayers: MAX_PUBLIC_PLAYERS,
    countdownSeconds: room.countdownSeconds,
    players: Array.from(room.players.values())
      .filter((p) => !p.disconnected)
      .map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        customization: p.customization,
        isGuest: p.isGuest,
      })),
  };
}

function cancelPublicCountdown(room) {
  if (room.countdownInterval) {
    clearInterval(room.countdownInterval);
    room.countdownInterval = null;
  }
  if (room.countdownSeconds !== null) {
    room.countdownSeconds = null;
    broadcastRoom(room, 'countdown_cancelled', {});
  }
}

function startPublicCountdownIfReady(room) {
  if (!room.isPublic || room.state !== 'waiting') return;
  if (getActivePlayersCount(room) < 2 || room.countdownInterval) return;

  room.countdownSeconds = PUBLIC_COUNTDOWN_SECONDS;
  broadcastRoom(room, 'countdown', { seconds: room.countdownSeconds });

  room.countdownInterval = setInterval(() => {
    if (room.state !== 'waiting' || getActivePlayersCount(room) < 2) {
      cancelPublicCountdown(room);
      return;
    }
    room.countdownSeconds -= 1;
    if (room.countdownSeconds <= 0) {
      clearInterval(room.countdownInterval);
      room.countdownInterval = null;
      room.countdownSeconds = null;
      startMatch(room);
    } else {
      broadcastRoom(room, 'countdown', { seconds: room.countdownSeconds });
    }
  }, 1000);
}

function startMatch(room) {
  purgeDisconnectedPlayers(room);
  if (room.state !== 'waiting' || room.players.size < 2) return;
  if (room.countdownInterval) {
    clearInterval(room.countdownInterval);
    room.countdownInterval = null;
  }
  room.countdownSeconds = null;
  room.state = 'playing';
  room.matchId = crypto.randomUUID();
  room.matchTime = 0;
  room.ringIndex = 0;
  room.currentRadius = RING_RADII[0];
  room.eliminatedOrder = [];
  room.orbs = [];
  room.orbSpawnTimer = 4.5;
  room.distinctGoogleAccounts = new Set();

  for (const p of room.players.values()) {
    if (!p.isGuest && p.accountId) {
      room.distinctGoogleAccounts.add(p.accountId);
    }
  }

  spawnPlayersInCircle(room);

  broadcastRoom(room, 'match_start', {
    roomId: room.id,
    matchId: room.matchId,
    isPublic: room.isPublic,
    duration: MATCH_DURATION,
    ringRadii: RING_RADII,
    shrinkInterval: SHRINK_INTERVAL,
    players: Array.from(room.players.values()).map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      customization: p.customization,
      isGuest: p.isGuest,
      x: p.x,
      y: p.y,
      z: p.z,
      yaw: p.yaw,
      alive: p.alive,
      disconnected: p.disconnected,
    })),
  });
}

/**
 * Função pronta para integrar o resultado da partida com o Supabase no backend.
 * Para ativar em produção, configure SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no servidor.
 */
async function registrarResultadoRanking(vencedor, matchId) {
  if (!vencedor || !matchId) return;
  if (recordedMatchIds.has(matchId)) return;
  recordedMatchIds.add(matchId);
  if (recordedMatchIds.size > 500) {
    const first = recordedMatchIds.values().next().value;
    recordedMatchIds.delete(first);
  }

  console.log(`[Ranking] Vitória oficial: ${vencedor.name} (${vencedor.id}) | matchId=${matchId}`);

  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !supabaseKey) {
    return;
  }

  try {
    await fetch(`${supabaseUrl}/rest/v1/rpc/incrementar_vitoria`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: supabaseKey,
        Authorization: `Bearer ${supabaseKey}`,
      },
      body: JSON.stringify({
        jogador_nome: vencedor.name,
      }),
    });
  } catch (err) {
    console.error('[Ranking] Falha ao enviar para Supabase:', err.message);
  }
}

function endMatch(room, reason) {
  if (room.state !== 'playing') return;
  room.state = 'ended';

  const alivePlayers = Array.from(room.players.values()).filter((p) => p.alive && !p.disconnected);
  let winner = null;

  if (alivePlayers.length === 1) {
    winner = alivePlayers[0];
  } else if (alivePlayers.length > 1) {
    // Tempo acabou: vence quem estiver mais próximo do centro da arena
    alivePlayers.sort(
      (a, b) => a.x * a.x + a.z * a.z - (b.x * b.x + b.z * b.z)
    );
    winner = alivePlayers[0];
  } else if (room.eliminatedOrder.length > 0) {
    const lastId = room.eliminatedOrder[room.eliminatedOrder.length - 1];
    winner = room.players.get(lastId) || null;
  }

  const podium = [];
  if (winner) {
    podium.push({
      id: winner.id,
      name: winner.name,
      color: winner.color,
      isGuest: winner.isGuest,
      place: 1,
    });
  }
  const rest = Array.from(room.players.values())
    .filter((p) => !winner || p.id !== winner.id)
    .reverse();
  rest.forEach((p, idx) => {
    podium.push({
      id: p.id,
      name: p.name,
      color: p.color,
      isGuest: p.isGuest,
      place: idx + 2,
    });
  });

  // Regras anti-farm: Partida Rápida pública, >= 2 contas Google distintas, >= 15s, vencedor Google
  const matchDurationSec = Math.round(room.matchTime);
  let rankingEligible = false;
  let rankingNote = '';

  if (!room.isPublic) {
    rankingNote = 'Salas privadas não contabilizam pontos no ranking oficial.';
  } else if (room.matchTime < MIN_RANKING_DURATION) {
    rankingNote = `Partida durou menos de ${MIN_RANKING_DURATION}s (sem pontuação no ranking).`;
  } else if (room.distinctGoogleAccounts.size < 2) {
    rankingNote = 'São necessárias pelo menos 2 contas Google distintas para pontuar no ranking.';
  } else if (!winner || winner.isGuest) {
    rankingNote = 'Jogadores convidados não pontuam no ranking oficial.';
  } else {
    rankingEligible = true;
    registrarResultadoRanking({ id: winner.id, name: winner.name }, room.matchId);
  }

  broadcastRoom(room, 'match_end', {
    reason,
    matchId: room.matchId,
    rankingEligible,
    rankingNote,
    winner: winner
      ? {
          id: winner.id,
          name: winner.name,
          color: winner.color,
          isGuest: winner.isGuest,
        }
      : null,
    podium,
    duration: matchDurationSec,
  });

  // Reseta a sala para espera após 8 segundos se ainda houver jogadores conectados
  room.resetTimer = setTimeout(() => {
    room.resetTimer = null;
    for (const [pid, p] of room.players.entries()) {
      if (p.disconnected) {
        room.players.delete(pid);
      }
    }
    if (room.players.size === 0) {
      rooms.delete(room.id);
      return;
    }
    room.state = 'waiting';
    if (!room.players.has(room.hostId)) {
      room.hostId = room.players.keys().next().value;
    }
    broadcastRoom(room, 'room_update', serializeRoomLobby(room));
    startPublicCountdownIfReady(room);
  }, 8000);
}

function removePlayerFromRoom(ws) {
  const meta = clients.get(ws);
  if (!meta || !meta.roomId) return;

  const room = rooms.get(meta.roomId);
  meta.roomId = null;
  if (!room) return;

  const player = room.players.get(meta.playerId);

  if (room.state === 'waiting' || room.state === 'ended') {
    room.players.delete(meta.playerId);

    const activePlayers = Array.from(room.players.values()).filter((p) => !p.disconnected);
    if (activePlayers.length === 0) {
      cancelPublicCountdown(room);
      if (room.resetTimer) clearTimeout(room.resetTimer);
      rooms.delete(room.id);
      return;
    }

    if (room.hostId === meta.playerId) {
      room.hostId = activePlayers[0].id;
    }

    if (room.state === 'waiting') {
      if (activePlayers.length < 2) {
        cancelPublicCountdown(room);
      }
      broadcastRoom(room, 'room_update', serializeRoomLobby(room));
    }
    return;
  }

  // Durante a partida ('playing'): elimina imediatamente, desativa colisão e ativa modo fantasma
  if (room.state === 'playing' && player) {
    player.disconnected = true;
    player.alive = false;
    player.vx = 0;
    player.vy = 0;
    player.vz = 0;
    player.dashTimer = 0;
    player.powerUp = null;
    if (!room.eliminatedOrder.includes(player.id)) {
      room.eliminatedOrder.push(player.id);
    }

    if (room.hostId === player.id) {
      const nextActive = Array.from(room.players.values()).find((p) => !p.disconnected);
      if (nextActive) room.hostId = nextActive.id;
    }

    broadcastRoom(room, 'player_eliminated', {
      playerId: player.id,
      name: player.name,
      disconnected: true,
    });
    broadcastRoom(room, 'player_disconnected', {
      playerId: player.id,
      name: player.name,
    });

    const connectedCount = Array.from(room.players.values()).filter((p) => !p.disconnected).length;
    if (connectedCount === 0) {
      if (room.resetTimer) clearTimeout(room.resetTimer);
      rooms.delete(room.id);
      return;
    }

    const aliveCount = Array.from(room.players.values()).filter(
      (p) => p.alive && !p.disconnected
    ).length;
    if (aliveCount <= 1) {
      endMatch(room, 'last_standing');
    }
  }
}

function stepRoomPhysics(room) {
  room.matchTime += DT;

  // Verifica encolhimento da arena a cada 15s
  const targetRingIndex = Math.min(
    RING_RADII.length - 1,
    Math.floor(room.matchTime / SHRINK_INTERVAL)
  );
  if (targetRingIndex !== room.ringIndex) {
    room.ringIndex = targetRingIndex;
    room.currentRadius = RING_RADII[room.ringIndex];
  }

  const timeIntoInterval = room.matchTime % SHRINK_INTERVAL;
  const nextShrinkIn = SHRINK_INTERVAL - timeIntoInterval;
  const hasNextRing = room.ringIndex < RING_RADII.length - 1;
  const warningRingIndex =
    hasNextRing && nextShrinkIn <= WARNING_SECONDS ? room.ringIndex : -1;

  const alivePlayers = [];

  for (const p of room.players.values()) {
    if (!p.alive || p.disconnected) continue;

    // Cooldowns
    if (p.dashCooldown > 0) p.dashCooldown = Math.max(0, p.dashCooldown - DT);
    if (p.dashTimer > 0) p.dashTimer = Math.max(0, p.dashTimer - DT);

    // Input de movimento normalizado
    let ix = p.inputX;
    let iz = p.inputZ;
    const len = Math.hypot(ix, iz);
    if (len > 1) {
      ix /= len;
      iz /= len;
    }

    if (len > 0.05) {
      p.yaw = Math.atan2(ix, iz);
      p.vx += ix * ACCEL * DT;
      p.vz += iz * ACCEL * DT;
    }

    // Atrito no chão (ou menor no ar)
    const damping = p.grounded ? FRICTION : FRICTION * 0.25;
    p.vx -= p.vx * Math.min(1, damping * DT);
    p.vz -= p.vz * Math.min(1, damping * DT);

    // Limita velocidade máxima normal quando não está em dash
    if (p.dashTimer <= 0) {
      const horizSpeed = Math.hypot(p.vx, p.vz);
      if (horizSpeed > MOVE_SPEED) {
        const scale = MOVE_SPEED / horizSpeed;
        p.vx *= scale;
        p.vz *= scale;
      }
    }

    // Pulo
    if (p.jumpQueued && p.grounded) {
      p.vy = JUMP_VELOCITY;
      p.grounded = false;
    }
    p.jumpQueued = false;

    // Dash (empurrão)
    if (p.dashQueued && p.dashCooldown <= 0) {
      const dirX = len > 0.05 ? ix : Math.sin(p.yaw);
      const dirZ = len > 0.05 ? iz : Math.cos(p.yaw);
      p.vx = dirX * DASH_IMPULSE;
      p.vz = dirZ * DASH_IMPULSE;
      p.dashTimer = DASH_DURATION;
      p.dashCooldown = DASH_COOLDOWN;
    }
    p.dashQueued = false;

    // Poder: Laser Ciclope
    if (p.usePowerQueued && p.powerUp === 'cyclops_laser') {
      p.powerUp = null;
      const dirX = Math.sin(p.yaw);
      const dirZ = Math.cos(p.yaw);
      const hitIds = [];

      for (const target of room.players.values()) {
        if (target.id === p.id || !target.alive || target.disconnected) continue;
        const dx = target.x - p.x;
        const dz = target.z - p.z;
        const proj = dx * dirX + dz * dirZ;
        if (proj > 0 && proj <= LASER_RANGE) {
          const perp = Math.abs(dx * dirZ - dz * dirX);
          if (perp <= LASER_HALF_WIDTH) {
            target.vx += dirX * LASER_KNOCKBACK;
            target.vz += dirZ * LASER_KNOCKBACK;
            target.vy = Math.max(target.vy, 3.8);
            target.lastHitBy = p.id;
            hitIds.push(target.id);
          }
        }
      }

      broadcastRoom(room, 'laser_fired', {
        playerId: p.id,
        x: Number(p.x.toFixed(3)),
        y: Number(p.y.toFixed(3)),
        z: Number(p.z.toFixed(3)),
        yaw: Number(p.yaw.toFixed(3)),
        length: LASER_RANGE,
        hitIds,
      });
    }
    p.usePowerQueued = false;

    // Gravidade e integração
    p.vy += GRAVITY * DT;
    p.x += p.vx * DT;
    p.y += p.vy * DT;
    p.z += p.vz * DT;

    // Checa se está sobre a plataforma circular atual
    const distFromCenter = Math.hypot(p.x, p.z);
    const onPlatform = distFromCenter <= room.currentRadius + 0.15;

    if (onPlatform && p.y <= 0.5 && p.y >= -0.4 && p.vy <= 0) {
      p.y = 0.5;
      p.vy = 0;
      p.grounded = true;
    } else {
      p.grounded = false;
    }

    // Eliminação ao cair abaixo de y < -4
    if (p.y < ELIMINATION_Y) {
      p.alive = false;
      room.eliminatedOrder.push(p.id);
      broadcastRoom(room, 'player_eliminated', {
        playerId: p.id,
        name: p.name,
      });
    } else {
      alivePlayers.push(p);
    }
  }

  // Colisão entre jogadores vivos (desconectados já estão excluídos)
  const minDist = PLAYER_RADIUS * 2;
  for (let i = 0; i < alivePlayers.length; i++) {
    for (let j = i + 1; j < alivePlayers.length; j++) {
      const a = alivePlayers[i];
      const b = alivePlayers[j];
      if (Math.abs(a.y - b.y) > 1.2) continue;

      let dx = b.x - a.x;
      let dz = b.z - a.z;
      let dist = Math.hypot(dx, dz);

      if (dist < minDist) {
        if (dist < 0.001) {
          dx = 1;
          dz = 0;
          dist = 1;
        }
        const nx = dx / dist;
        const nz = dz / dist;
        const overlap = minDist - dist;

        // Separa os jogadores igualmente
        a.x -= nx * overlap * 0.5;
        a.z -= nz * overlap * 0.5;
        b.x += nx * overlap * 0.5;
        b.z += nz * overlap * 0.5;

        const aDashing = a.dashTimer > 0;
        const bDashing = b.dashTimer > 0;

        const impulseOnB = aDashing ? BUMP_DASH_IMPULSE : BUMP_BASE_IMPULSE;
        const impulseOnA = bDashing ? BUMP_DASH_IMPULSE : BUMP_BASE_IMPULSE;

        b.vx += nx * impulseOnB;
        b.vz += nz * impulseOnB;
        a.vx -= nx * impulseOnA;
        a.vz -= nz * impulseOnA;

        if (aDashing) {
          b.vy = Math.max(b.vy, 3.2);
          b.lastHitBy = a.id;
        }
        if (bDashing) {
          a.vy = Math.max(a.vy, 3.2);
          a.lastHitBy = b.id;
        }

        broadcastRoom(room, 'bump', {
          aId: a.id,
          bId: b.id,
          strong: aDashing || bDashing,
          x: (a.x + b.x) * 0.5,
          z: (a.z + b.z) * 0.5,
        });
      }
    }
  }

  // Spawna orbes de poder periodicamente nos anéis ativos
  room.orbs = room.orbs.filter((orb) => Math.hypot(orb.x, orb.z) <= room.currentRadius - 0.6);
  room.orbSpawnTimer -= DT;
  if (room.orbSpawnTimer <= 0) {
    room.orbSpawnTimer = ORB_SPAWN_INTERVAL;
    if (room.orbs.length < MAX_ORBS_ON_ARENA && room.currentRadius > 2.0) {
      const maxR = Math.max(0.8, room.currentRadius - 1.4);
      const ang = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * maxR;
      room.orbs.push({
        id: `orb_${room.nextOrbSeq++}`,
        type: 'cyclops_laser',
        x: Number((Math.cos(ang) * r).toFixed(2)),
        y: 0.65,
        z: Number((Math.sin(ang) * r).toFixed(2)),
      });
    }
  }

  // Coleta de orbes por jogadores vivos
  for (let i = room.orbs.length - 1; i >= 0; i--) {
    const orb = room.orbs[i];
    for (const p of alivePlayers) {
      if (Math.hypot(p.x - orb.x, p.z - orb.z) <= ORB_PICKUP_RADIUS && Math.abs(p.y - orb.y) <= 1.2) {
        p.powerUp = orb.type;
        room.orbs.splice(i, 1);
        broadcastRoom(room, 'orb_collected', {
          playerId: p.id,
          orbId: orb.id,
          type: orb.type,
        });
        break;
      }
    }
  }

  // Envia snapshot do estado a 20Hz
  const timeLeft = Math.max(0, MATCH_DURATION - room.matchTime);
  broadcastRoom(room, 'state', {
    timeLeft: Math.ceil(timeLeft),
    matchTime: Number(room.matchTime.toFixed(2)),
    ringIndex: room.ringIndex,
    currentRadius: room.currentRadius,
    warningRingIndex,
    orbs: room.orbs,
    players: Array.from(room.players.values()).map((p) => ({
      id: p.id,
      x: Number(p.x.toFixed(3)),
      y: Number(p.y.toFixed(3)),
      z: Number(p.z.toFixed(3)),
      vx: Number(p.vx.toFixed(2)),
      vy: Number(p.vy.toFixed(2)),
      vz: Number(p.vz.toFixed(2)),
      yaw: Number(p.yaw.toFixed(3)),
      grounded: p.grounded,
      alive: p.alive,
      disconnected: p.disconnected,
      dashing: p.dashTimer > 0,
      dashCooldown: Number(p.dashCooldown.toFixed(2)),
      powerUp: p.powerUp,
    })),
  });

  // Verifica fim de partida
  if (alivePlayers.length <= 1) {
    endMatch(room, 'last_standing');
  } else if (room.matchTime >= MATCH_DURATION) {
    endMatch(room, 'time_up');
  }
}

// Loop autoritativo global a 20Hz
setInterval(() => {
  for (const room of rooms.values()) {
    if (room.state === 'playing') {
      stepRoomPhysics(room);
    }
  }
}, 1000 / TICK_RATE);

// Servidor HTTP com rota /health para Render e CORS configurado por CLIENT_ORIGIN
const server = http.createServer((req, res) => {
  setCorsHeaders(req, res);

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        status: 'ok',
        rooms: rooms.size,
        clients: clients.size,
      })
    );
    return;
  }

  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Arena Bumper 3D Server ativo.');
});

const wss = new WebSocketServer({ noServer: true });

server.on('upgrade', (request, socket, head) => {
  const origin = request.headers.origin;
  if (!isOriginAllowed(origin)) {
    socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
    socket.destroy();
    return;
  }

  wss.handleUpgrade(request, socket, head, (ws) => {
    wss.emit('connection', ws, request);
  });
});

wss.on('connection', (ws) => {
  const playerId = `p_${nextPlayerSeq++}`;
  ws.isAlive = true;
  ws.on('pong', () => {
    ws.isAlive = true;
  });
  clients.set(ws, { playerId, roomId: null, accountId: null, isGuest: true });

  sendToClient(ws, 'welcome', { playerId });

  ws.on('message', (raw) => {
    let data;
    try {
      data = JSON.parse(raw.toString());
    } catch {
      return;
    }

    const meta = clients.get(ws);
    if (!meta) return;

    switch (data.type) {
      case 'join_public': {
        const auth = data.auth || {};
        const isGuest = auth.isGuest !== false || !auth.accountId;
        const accountId = !isGuest ? String(auth.accountId).slice(0, 128) : null;

        if (!isGuest && isGoogleAccountActiveElsewhere(accountId, ws)) {
          sendToClient(ws, 'error', {
            message: 'Esta conta Google já está conectada em outra aba ou dispositivo.',
          });
          return;
        }

        removePlayerFromRoom(ws);
        meta.isGuest = isGuest;
        meta.accountId = accountId;

        const room = findOrCreatePublicRoom();
        const player = createPlayerState(playerId, data.name, room, auth, data.customization);
        room.players.set(playerId, player);
        if (!room.hostId) room.hostId = playerId;
        meta.roomId = room.id;

        sendToClient(ws, 'joined_room', serializeRoomLobby(room));
        broadcastRoom(room, 'room_update', serializeRoomLobby(room));

        startPublicCountdownIfReady(room);
        break;
      }

      case 'create_private': {
        const auth = data.auth || {};
        const isGuest = auth.isGuest !== false || !auth.accountId;
        const accountId = !isGuest ? String(auth.accountId).slice(0, 128) : null;

        if (!isGuest && isGoogleAccountActiveElsewhere(accountId, ws)) {
          sendToClient(ws, 'error', {
            message: 'Esta conta Google já está conectada em outra aba ou dispositivo.',
          });
          return;
        }

        removePlayerFromRoom(ws);
        meta.isGuest = isGuest;
        meta.accountId = accountId;

        const code = generatePrivateCode();
        const room = createRoom(code, false);
        const player = createPlayerState(playerId, data.name, room, auth, data.customization);
        room.players.set(playerId, player);
        room.hostId = playerId;
        meta.roomId = room.id;

        sendToClient(ws, 'joined_room', serializeRoomLobby(room));
        break;
      }

      case 'join_private': {
        const auth = data.auth || {};
        const isGuest = auth.isGuest !== false || !auth.accountId;
        const accountId = !isGuest ? String(auth.accountId).slice(0, 128) : null;

        if (!isGuest && isGoogleAccountActiveElsewhere(accountId, ws)) {
          sendToClient(ws, 'error', {
            message: 'Esta conta Google já está conectada em outra aba ou dispositivo.',
          });
          return;
        }

        const code = String(data.code || '')
          .trim()
          .toUpperCase();
        const room = rooms.get(code);
        if (!room || room.isPublic) {
          sendToClient(ws, 'error', { message: 'Sala privada não encontrada.' });
          return;
        }
        if (room.state !== 'waiting') {
          sendToClient(ws, 'error', { message: 'A partida já está em andamento.' });
          return;
        }
        if (room.players.size >= MAX_PUBLIC_PLAYERS) {
          sendToClient(ws, 'error', { message: 'A sala está cheia.' });
          return;
        }

        removePlayerFromRoom(ws);
        meta.isGuest = isGuest;
        meta.accountId = accountId;

        const player = createPlayerState(playerId, data.name, room, auth, data.customization);
        room.players.set(playerId, player);
        meta.roomId = room.id;

        sendToClient(ws, 'joined_room', serializeRoomLobby(room));
        broadcastRoom(room, 'room_update', serializeRoomLobby(room));
        break;
      }

      case 'update_customization': {
        const room = meta.roomId ? rooms.get(meta.roomId) : null;
        if (!room || room.state !== 'waiting') return;
        const player = room.players.get(playerId);
        if (!player) return;
        if (player.isGuest) {
          sendToClient(ws, 'error', {
            message: 'Entre com Google para personalizar seu Bumper.',
          });
          return;
        }

        const requestedColorId = data.customization?.colorId;
        const chosen = getColorById(requestedColorId);
        if (!chosen) return;

        // Bloqueia cor se já estiver em uso por outro jogador na mesma sala
        const inUse = Array.from(room.players.values()).some(
          (other) =>
            other.id !== playerId &&
            !other.disconnected &&
            other.customization.colorId === chosen.id
        );
        if (inUse) {
          sendToClient(ws, 'error', { message: 'Essa cor já foi escolhida por outro jogador.' });
          return;
        }

        player.customization = sanitizeCustomization(data.customization, room, playerId, false);
        player.color = chosen.hex;
        broadcastRoom(room, 'room_update', serializeRoomLobby(room));
        break;
      }

      case 'voice_offer':
      case 'voice_answer':
      case 'voice_ice': {
        if (meta.isGuest) return;
        const room = meta.roomId ? rooms.get(meta.roomId) : null;
        if (!room || !data.targetId) return;
        for (const [targetWs, targetMeta] of clients.entries()) {
          if (
            targetMeta.roomId === room.id &&
            targetMeta.playerId === data.targetId &&
            !targetMeta.isGuest &&
            targetWs.readyState === targetWs.OPEN
          ) {
            sendToClient(targetWs, data.type, {
              fromId: playerId,
              offer: data.offer,
              answer: data.answer,
              candidate: data.candidate,
            });
            break;
          }
        }
        break;
      }

      case 'voice_speaking': {
        if (meta.isGuest) return;
        const room = meta.roomId ? rooms.get(meta.roomId) : null;
        if (!room) return;
        const msg = JSON.stringify({
          type: 'voice_speaking',
          playerId,
          speaking: Boolean(data.speaking),
        });
        for (const [targetWs, targetMeta] of clients.entries()) {
          if (
            targetMeta.roomId === room.id &&
            !targetMeta.isGuest &&
            targetWs.readyState === targetWs.OPEN
          ) {
            targetWs.send(msg);
          }
        }
        break;
      }

      case 'start_match': {
        const room = meta.roomId ? rooms.get(meta.roomId) : null;
        if (!room) return;
        if (room.hostId !== playerId) {
          sendToClient(ws, 'error', { message: 'Apenas o anfitrião pode iniciar.' });
          return;
        }
        if (getActivePlayersCount(room) < 2) {
          sendToClient(ws, 'error', { message: 'São necessários pelo menos 2 jogadores.' });
          return;
        }
        startMatch(room);
        break;
      }

      case 'leave_room': {
        removePlayerFromRoom(ws);
        sendToClient(ws, 'left_room');
        break;
      }

      case 'input': {
        const room = meta.roomId ? rooms.get(meta.roomId) : null;
        if (!room || room.state !== 'playing') return;
        const player = room.players.get(playerId);
        if (!player || !player.alive || player.disconnected) return;

        if (data.move) {
          player.inputX = Number(data.move.x) || 0;
          player.inputZ = Number(data.move.z) || 0;
        }
        if (data.jump) {
          player.jumpQueued = true;
        }
        if (data.dash) {
          player.dashQueued = true;
        }
        if (data.usePower) {
          player.usePowerQueued = true;
        }
        break;
      }
    }
  });

  ws.on('close', () => {
    removePlayerFromRoom(ws);
    clients.delete(ws);
  });
});

// Heartbeat WebSocket a cada 5s para detectar abas fechadas/quedas rapidamente
setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) {
      removePlayerFromRoom(ws);
      clients.delete(ws);
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, 5000);

server.listen(PORT, () => {
  console.log(`Arena Bumper 3D Server ouvindo na porta ${PORT}`);
  console.log(`Origens permitidas (CLIENT_ORIGIN): ${ALLOWED_ORIGINS.join(', ')}`);
});
