import { COLOR_PALETTE, getColorHex } from './customization.js';

const TICK_RATE = 20;
const DT = 1 / TICK_RATE;
const MATCH_DURATION = 90;
const SHRINK_INTERVAL = 15;
const WARNING_SECONDS = 3;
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
const ORB_SPAWN_INTERVAL = 7.5;
const MAX_ORBS = 2;
const ORB_PICKUP_RADIUS = 1.05;
const LASER_RANGE = 10.5;
const LASER_HALF_WIDTH = 0.85;
const LASER_KNOCKBACK = 15.0;

export class TrainingMatch {
  constructor({
    playerName,
    customization,
    onStart,
    onState,
    onBump,
    onOrbCollected,
    onLaserFired,
    onEliminated,
    onEnd,
  }) {
    this.playerName = playerName || 'Você';
    this.customization = customization;
    this.onStart = onStart;
    this.onState = onState;
    this.onBump = onBump;
    this.onOrbCollected = onOrbCollected;
    this.onLaserFired = onLaserFired;
    this.onEliminated = onEliminated;
    this.onEnd = onEnd;

    this.timer = null;
    this.running = false;
    this.matchTime = 0;
    this.ringIndex = 0;
    this.currentRadius = RING_RADII[0];
    this.players = [];
    this.orbs = [];
    this.orbSpawnTimer = 3.0;
    this.nextOrbSeq = 1;
    this.eliminatedOrder = [];
    this.localId = 'local_player';
  }

  start() {
    this.stop();
    this.running = true;
    this.matchTime = 0;
    this.ringIndex = 0;
    this.currentRadius = RING_RADII[0];
    this.orbs = [];
    this.orbSpawnTimer = 3.0;
    this.eliminatedOrder = [];

    const playerColor = getColorHex(this.customization?.colorId);
    const botColors = COLOR_PALETTE.filter((c) => c.id !== this.customization?.colorId);

    const defs = [
      {
        id: this.localId,
        name: this.playerName,
        color: playerColor,
        customization: this.customization,
        isBot: false,
      },
      {
        id: 'bot_1',
        name: 'Bot Alpha',
        color: botColors[0].hex,
        customization: { colorId: botColors[0].id, bodyType: 'bumper', accessoryId: 'cap' },
        isBot: true,
      },
      {
        id: 'bot_2',
        name: 'Bot Beta',
        color: botColors[1].hex,
        customization: { colorId: botColors[1].id, bodyType: 'sphere', accessoryId: 'mohawk' },
        isBot: true,
      },
    ];

    const spawnRadius = 4.5;
    this.players = defs.map((d, idx) => {
      const ang = (idx / defs.length) * Math.PI * 2;
      const x = Math.cos(ang) * spawnRadius;
      const z = Math.sin(ang) * spawnRadius;
      return {
        ...d,
        x,
        y: 0.5,
        z,
        vx: 0,
        vy: 0,
        vz: 0,
        yaw: Math.atan2(-x, -z),
        grounded: true,
        alive: true,
        disconnected: false,
        dashCooldown: 0,
        dashTimer: 0,
        inputX: 0,
        inputZ: 0,
        jumpQueued: false,
        dashQueued: false,
        usePowerQueued: false,
        powerUp: null,
      };
    });

    this.onStart?.({
      roomId: 'TREINO',
      duration: MATCH_DURATION,
      ringRadii: RING_RADII,
      players: this.players.map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        customization: p.customization,
        x: p.x,
        y: p.y,
        z: p.z,
        yaw: p.yaw,
        alive: p.alive,
        disconnected: false,
      })),
    });

    this.timer = setInterval(() => this.step(), 1000 / TICK_RATE);
  }

  stop() {
    this.running = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  setLocalInput({ move, jump, dash, usePower }) {
    if (!this.running) return;
    const local = this.players.find((p) => p.id === this.localId);
    if (!local || !local.alive) return;
    if (move) {
      local.inputX = Number(move.x) || 0;
      local.inputZ = Number(move.z) || 0;
    }
    if (jump) local.jumpQueued = true;
    if (dash) local.dashQueued = true;
    if (usePower) local.usePowerQueued = true;
  }

  updateBotAI(bot) {
    const distCenter = Math.hypot(bot.x, bot.z);
    const safeLimit = Math.max(1.0, this.currentRadius - 1.4);

    // Prioridade 1: voltar para o centro se estiver perto da borda
    if (distCenter > safeLimit) {
      const len = distCenter || 1;
      bot.inputX = -bot.x / len;
      bot.inputZ = -bot.z / len;
      if (!bot.grounded && distCenter > this.currentRadius - 0.3 && bot.dashCooldown <= 0) {
        bot.dashQueued = true;
      } else if (bot.grounded && distCenter > this.currentRadius - 0.6) {
        bot.jumpQueued = true;
      }
      return;
    }

    // Prioridade 2: perseguir o oponente vivo mais próximo
    let nearest = null;
    let bestDist = Infinity;
    for (const other of this.players) {
      if (other.id === bot.id || !other.alive) continue;
      const d = Math.hypot(other.x - bot.x, other.z - bot.z);
      if (d < bestDist) {
        bestDist = d;
        nearest = other;
      }
    }

    if (nearest) {
      const dx = nearest.x - bot.x;
      const dz = nearest.z - bot.z;
      const len = Math.hypot(dx, dz) || 1;
      bot.inputX = dx / len;
      bot.inputZ = dz / len;

      // Usa Dash quando estiver perto do alvo e não estiver na beirada
      if (bestDist < 2.5 && bot.dashCooldown <= 0 && distCenter < this.currentRadius - 1.6) {
        bot.dashQueued = true;
      }
      // Usa Laser Ciclope se estiver alinhado com o alvo
      if (bot.powerUp === 'cyclops_laser' && bestDist < LASER_RANGE * 0.85) {
        bot.usePowerQueued = true;
      }
    } else {
      bot.inputX = 0;
      bot.inputZ = 0;
    }
  }

  step() {
    if (!this.running) return;
    this.matchTime += DT;

    const targetRingIndex = Math.min(
      RING_RADII.length - 1,
      Math.floor(this.matchTime / SHRINK_INTERVAL)
    );
    if (targetRingIndex !== this.ringIndex) {
      this.ringIndex = targetRingIndex;
      this.currentRadius = RING_RADII[this.ringIndex];
    }

    const timeIntoInterval = this.matchTime % SHRINK_INTERVAL;
    const nextShrinkIn = SHRINK_INTERVAL - timeIntoInterval;
    const hasNextRing = this.ringIndex < RING_RADII.length - 1;
    const warningRingIndex =
      hasNextRing && nextShrinkIn <= WARNING_SECONDS ? this.ringIndex : -1;

    const alivePlayers = [];

    for (const p of this.players) {
      if (!p.alive) continue;

      if (p.dashCooldown > 0) p.dashCooldown = Math.max(0, p.dashCooldown - DT);
      if (p.dashTimer > 0) p.dashTimer = Math.max(0, p.dashTimer - DT);

      if (p.isBot) {
        this.updateBotAI(p);
      }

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

      const damping = p.grounded ? FRICTION : FRICTION * 0.25;
      p.vx -= p.vx * Math.min(1, damping * DT);
      p.vz -= p.vz * Math.min(1, damping * DT);

      if (p.dashTimer <= 0) {
        const horizSpeed = Math.hypot(p.vx, p.vz);
        if (horizSpeed > MOVE_SPEED) {
          const scale = MOVE_SPEED / horizSpeed;
          p.vx *= scale;
          p.vz *= scale;
        }
      }

      if (p.jumpQueued && p.grounded) {
        p.vy = JUMP_VELOCITY;
        p.grounded = false;
      }
      p.jumpQueued = false;

      if (p.dashQueued && p.dashCooldown <= 0) {
        const dirX = len > 0.05 ? ix : Math.sin(p.yaw);
        const dirZ = len > 0.05 ? iz : Math.cos(p.yaw);
        p.vx = dirX * DASH_IMPULSE;
        p.vz = dirZ * DASH_IMPULSE;
        p.dashTimer = DASH_DURATION;
        p.dashCooldown = DASH_COOLDOWN;
      }
      p.dashQueued = false;

      if (p.usePowerQueued && p.powerUp === 'cyclops_laser') {
        p.powerUp = null;
        const dirX = Math.sin(p.yaw);
        const dirZ = Math.cos(p.yaw);
        const hitIds = [];

        for (const target of this.players) {
          if (target.id === p.id || !target.alive) continue;
          const dx = target.x - p.x;
          const dz = target.z - p.z;
          const proj = dx * dirX + dz * dirZ;
          if (proj > 0 && proj <= LASER_RANGE) {
            const perp = Math.abs(dx * dirZ - dz * dirX);
            if (perp <= LASER_HALF_WIDTH) {
              target.vx += dirX * LASER_KNOCKBACK;
              target.vz += dirZ * LASER_KNOCKBACK;
              target.vy = Math.max(target.vy, 3.8);
              hitIds.push(target.id);
            }
          }
        }

        this.onLaserFired?.({
          playerId: p.id,
          x: p.x,
          y: p.y,
          z: p.z,
          yaw: p.yaw,
          length: LASER_RANGE,
          hitIds,
        });
      }
      p.usePowerQueued = false;

      p.vy += GRAVITY * DT;
      p.x += p.vx * DT;
      p.y += p.vy * DT;
      p.z += p.vz * DT;

      const distFromCenter = Math.hypot(p.x, p.z);
      const onPlatform = distFromCenter <= this.currentRadius + 0.15;

      if (onPlatform && p.y <= 0.5 && p.y >= -0.4 && p.vy <= 0) {
        p.y = 0.5;
        p.vy = 0;
        p.grounded = true;
      } else {
        p.grounded = false;
      }

      if (p.y < ELIMINATION_Y) {
        p.alive = false;
        this.eliminatedOrder.push(p.id);
        this.onEliminated?.({ playerId: p.id, name: p.name });
      } else {
        alivePlayers.push(p);
      }
    }

    // Colisões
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

          if (aDashing) b.vy = Math.max(b.vy, 3.2);
          if (bDashing) a.vy = Math.max(a.vy, 3.2);

          this.onBump?.({
            aId: a.id,
            bId: b.id,
            strong: aDashing || bDashing,
            x: (a.x + b.x) * 0.5,
            z: (a.z + b.z) * 0.5,
          });
        }
      }
    }

    // Spawna e coleta orbes de poder
    this.orbs = this.orbs.filter((o) => Math.hypot(o.x, o.z) <= this.currentRadius - 0.6);
    this.orbSpawnTimer -= DT;
    if (this.orbSpawnTimer <= 0) {
      this.orbSpawnTimer = ORB_SPAWN_INTERVAL;
      if (this.orbs.length < MAX_ORBS && this.currentRadius > 2.0) {
        const maxR = Math.max(0.8, this.currentRadius - 1.4);
        const ang = Math.random() * Math.PI * 2;
        const r = Math.sqrt(Math.random()) * maxR;
        this.orbs.push({
          id: `torb_${this.nextOrbSeq++}`,
          type: 'cyclops_laser',
          x: Math.cos(ang) * r,
          y: 0.65,
          z: Math.sin(ang) * r,
        });
      }
    }

    for (let i = this.orbs.length - 1; i >= 0; i--) {
      const orb = this.orbs[i];
      for (const p of alivePlayers) {
        if (Math.hypot(p.x - orb.x, p.z - orb.z) <= ORB_PICKUP_RADIUS && Math.abs(p.y - orb.y) <= 1.2) {
          p.powerUp = orb.type;
          this.orbs.splice(i, 1);
          this.onOrbCollected?.({ playerId: p.id, type: orb.type });
          break;
        }
      }
    }

    const timeLeft = Math.max(0, MATCH_DURATION - this.matchTime);
    this.onState?.({
      timeLeft: Math.ceil(timeLeft),
      matchTime: Number(this.matchTime.toFixed(2)),
      ringIndex: this.ringIndex,
      currentRadius: this.currentRadius,
      warningRingIndex,
      orbs: this.orbs,
      players: this.players.map((p) => ({
        id: p.id,
        x: p.x,
        y: p.y,
        z: p.z,
        vx: p.vx,
        vy: p.vy,
        vz: p.vz,
        yaw: p.yaw,
        grounded: p.grounded,
        alive: p.alive,
        disconnected: false,
        dashing: p.dashTimer > 0,
        dashCooldown: p.dashCooldown,
        powerUp: p.powerUp,
      })),
    });

    if (alivePlayers.length <= 1 || this.matchTime >= MATCH_DURATION) {
      this.finish(alivePlayers);
    }
  }

  finish(alivePlayers) {
    this.stop();
    let winner = null;
    if (alivePlayers.length === 1) {
      winner = alivePlayers[0];
    } else if (alivePlayers.length > 1) {
      alivePlayers.sort((a, b) => a.x * a.x + a.z * a.z - (b.x * b.x + b.z * b.z));
      winner = alivePlayers[0];
    }

    const podium = [];
    if (winner) {
      podium.push({ id: winner.id, name: winner.name, color: winner.color, place: 1 });
    }
    const rest = this.players.filter((p) => !winner || p.id !== winner.id).reverse();
    rest.forEach((p, idx) => {
      podium.push({ id: p.id, name: p.name, color: p.color, place: idx + 2 });
    });

    this.onEnd?.({
      isTraining: true,
      rankingEligible: false,
      rankingNote: 'Modo Treino offline não altera o ranking oficial.',
      winner: winner ? { id: winner.id, name: winner.name, color: winner.color } : null,
      podium,
      duration: Math.round(this.matchTime),
    });
  }
}
