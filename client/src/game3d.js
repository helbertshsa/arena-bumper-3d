import * as THREE from 'three';

const DEFAULT_RING_RADII = [12, 9.5, 7, 4.5, 2.5];
const RING_COLORS = [0x1e293b, 0x26354d, 0x334155, 0x3b4d66, 0x475569];

export class Game3D {
  constructor(container, onInput) {
    this.container = container;
    this.onInput = onInput;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0b1120);
    this.scene.fog = new THREE.Fog(0x0b1120, 22, 48);

    this.camera = new THREE.PerspectiveCamera(
      52,
      window.innerWidth / window.innerHeight,
      0.1,
      100
    );
    this.baseCameraPos = new THREE.Vector3(0, 15, 17);
    this.camera.position.copy(this.baseCameraPos);
    this.camera.lookAt(0, 0, 0);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.container.appendChild(this.renderer.domElement);

    this.setupLights();

    this.rings = [];
    this.ringRadii = [...DEFAULT_RING_RADII];
    this.currentRingIndex = 0;
    this.warningRingIndex = -1;
    this.buildArena(this.ringRadii);

    this.players = new Map();
    this.localPlayerId = null;

    this.keys = new Set();
    this.joyMove = { x: 0, z: 0 };
    this.jumpQueued = false;
    this.dashQueued = false;
    this.active = false;
    this.shakeTime = 0;
    this.shakeStrength = 0;

    this.clock = new THREE.Clock();
    this.inputAccumulator = 0;

    this.bindEvents();
    this.animate();
  }

  setupLights() {
    const hemi = new THREE.HemisphereLight(0xbae6fd, 0x0f172a, 1.15);
    this.scene.add(hemi);

    const dir = new THREE.DirectionalLight(0xffffff, 1.25);
    dir.position.set(10, 18, 12);
    this.scene.add(dir);
  }

  buildArena(radii) {
    for (const r of this.rings) {
      this.scene.remove(r.mesh);
      r.mesh.geometry.dispose();
      r.mesh.material.dispose();
    }
    this.rings = [];
    this.ringRadii = [...radii];

    // Cria anéis do maior (externo, índice 0) para o menor (centro, último índice)
    for (let i = 0; i < radii.length; i++) {
      const outer = radii[i];
      const inner = i < radii.length - 1 ? radii[i + 1] : 0;

      let geom;
      if (inner === 0) {
        geom = new THREE.CylinderGeometry(outer, outer, 0.5, 36);
      } else {
        const shape = new THREE.Shape();
        shape.absarc(0, 0, outer, 0, Math.PI * 2, false);
        const hole = new THREE.Path();
        hole.absarc(0, 0, inner, 0, Math.PI * 2, true);
        shape.holes.push(hole);

        geom = new THREE.ExtrudeGeometry(shape, {
          depth: 0.5,
          bevelEnabled: false,
          curveSegments: 36,
        });
        geom.rotateX(Math.PI / 2);
        geom.translate(0, 0.25, 0);
      }

      const baseColor = RING_COLORS[i % RING_COLORS.length];
      const mat = new THREE.MeshStandardMaterial({
        color: baseColor,
        roughness: 0.75,
        metalness: 0.1,
      });

      const mesh = new THREE.Mesh(geom, mat);
      mesh.position.y = -0.25;
      this.scene.add(mesh);

      this.rings.push({
        index: i,
        mesh,
        baseColor,
        falling: false,
        fallVy: 0,
      });
    }
  }

  resetArena(radii = DEFAULT_RING_RADII) {
    this.currentRingIndex = 0;
    this.warningRingIndex = -1;
    this.buildArena(radii);
  }

  clearPlayers() {
    for (const p of this.players.values()) {
      this.scene.remove(p.group);
      this.scene.remove(p.shadow);
    }
    this.players.clear();
  }

  setMatchPlayers(playersList, localPlayerId) {
    this.clearPlayers();
    this.localPlayerId = localPlayerId;

    for (const pData of playersList) {
      const group = new THREE.Group();

      // Corpo cápsula
      const bodyGeom = new THREE.CapsuleGeometry(0.38, 0.44, 4, 12);
      const bodyMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(pData.color),
        roughness: 0.4,
        metalness: 0.15,
      });
      const bodyMesh = new THREE.Mesh(bodyGeom, bodyMat);
      bodyMesh.position.y = 0.1;
      group.add(bodyMesh);

      // Visor frontal
      const visorGeom = new THREE.BoxGeometry(0.46, 0.18, 0.22);
      const visorMat = new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        roughness: 0.2,
        metalness: 0.6,
      });
      const visorMesh = new THREE.Mesh(visorGeom, visorMat);
      visorMesh.position.set(0, 0.28, 0.3);
      group.add(visorMesh);

      group.position.set(pData.x, pData.y, pData.z);
      group.rotation.y = pData.yaw || 0;
      this.scene.add(group);

      // Sombra simples no chão (blob shadow)
      const shadowGeom = new THREE.CircleGeometry(0.46, 18);
      shadowGeom.rotateX(-Math.PI / 2);
      const shadowMat = new THREE.MeshBasicMaterial({
        color: 0x000000,
        transparent: true,
        opacity: 0.36,
        depthWrite: false,
      });
      const shadow = new THREE.Mesh(shadowGeom, shadowMat);
      shadow.position.set(pData.x, 0.02, pData.z);
      this.scene.add(shadow);

      this.players.set(pData.id, {
        id: pData.id,
        group,
        bodyMesh,
        shadow,
        targetPos: new THREE.Vector3(pData.x, pData.y, pData.z),
        targetYaw: pData.yaw || 0,
        alive: true,
        grounded: true,
        dashing: false,
        prevGrounded: true,
        squash: new THREE.Vector3(1, 1, 1),
      });
    }
  }

  applyServerState(state) {
    // Atualiza anéis caídos e aviso vermelho
    this.warningRingIndex = state.warningRingIndex;
    if (state.ringIndex > this.currentRingIndex) {
      for (let i = this.currentRingIndex; i < state.ringIndex; i++) {
        if (this.rings[i]) this.rings[i].falling = true;
      }
      this.currentRingIndex = state.ringIndex;
    }

    const currentRadius = state.currentRadius;

    for (const sp of state.players) {
      const p = this.players.get(sp.id);
      if (!p) continue;

      p.targetPos.set(sp.x, sp.y, sp.z);
      p.targetYaw = sp.yaw;
      p.alive = sp.alive;
      p.group.visible = sp.alive;

      const overPlatform = Math.hypot(sp.x, sp.z) <= currentRadius + 0.15;
      p.shadow.visible = sp.alive && overPlatform;

      // Efeito squash/stretch ao pular, pousar ou dar dash
      if (p.prevGrounded && !sp.grounded && sp.vy > 1) {
        p.squash.set(0.8, 1.32, 0.8);
      } else if (!p.prevGrounded && sp.grounded) {
        p.squash.set(1.28, 0.72, 1.28);
      }
      if (!p.dashing && sp.dashing) {
        p.squash.set(0.82, 0.85, 1.35);
      }

      p.prevGrounded = sp.grounded;
      p.grounded = sp.grounded;
      p.dashing = sp.dashing;
    }
  }

  triggerBumpShake(strong = false) {
    this.shakeTime = strong ? 0.24 : 0.14;
    this.shakeStrength = strong ? 0.42 : 0.18;
  }

  setActive(isActive) {
    this.active = isActive;
    if (!isActive) {
      this.keys.clear();
      this.joyMove = { x: 0, z: 0 };
    }
  }

  bindEvents() {
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });

    window.addEventListener('keydown', (e) => {
      if (!this.active) return;
      const code = e.code;
      this.keys.add(code);
      if (code === 'Space') {
        e.preventDefault();
        this.jumpQueued = true;
      }
      if (code === 'ShiftLeft' || code === 'ShiftRight') {
        this.dashQueued = true;
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });
  }

  setMobileMove(x, z) {
    this.joyMove.x = x;
    this.joyMove.z = z;
  }

  triggerMobileJump() {
    if (this.active) this.jumpQueued = true;
  }

  triggerMobileDash() {
    if (this.active) this.dashQueued = true;
  }

  sampleInput() {
    let x = this.joyMove.x;
    let z = this.joyMove.z;

    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) z -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) z += 1;

    const len = Math.hypot(x, z);
    if (len > 1) {
      x /= len;
      z /= len;
    }

    const jump = this.jumpQueued;
    const dash = this.dashQueued;
    this.jumpQueued = false;
    this.dashQueued = false;

    return { move: { x, z }, jump, dash };
  }

  animate = () => {
    requestAnimationFrame(this.animate);
    const dt = Math.min(0.05, this.clock.getDelta());
    const elapsed = this.clock.elapsedTime;

    // Envia inputs a 20Hz quando partida ativa
    if (this.active && this.onInput) {
      this.inputAccumulator += dt;
      if (this.inputAccumulator >= 0.05) {
        this.inputAccumulator = 0;
        this.onInput(this.sampleInput());
      }
    }

    // Animação dos anéis (piscar vermelho 3s antes + queda)
    for (const ring of this.rings) {
      if (ring.falling) {
        ring.fallVy -= 18 * dt;
        ring.mesh.position.y += ring.fallVy * dt;
        ring.mesh.material.transparent = true;
        ring.mesh.material.opacity = Math.max(0, ring.mesh.material.opacity - dt * 0.9);
      } else if (ring.index === this.warningRingIndex) {
        const blink = Math.sin(elapsed * 16) > 0;
        ring.mesh.material.color.setHex(blink ? 0xef4444 : ring.baseColor);
      } else {
        ring.mesh.material.color.setHex(ring.baseColor);
      }
    }

    // Suavização (lerp) dos personagens e blob shadows
    const lerpAlpha = Math.min(1, dt * 14);
    for (const p of this.players.values()) {
      if (!p.alive) continue;

      p.group.position.lerp(p.targetPos, lerpAlpha);

      // Interpolação angular suave
      let diff = p.targetYaw - p.group.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      p.group.rotation.y += diff * lerpAlpha;

      // Retorno suave da escala (squash & stretch)
      p.squash.lerp(new THREE.Vector3(1, 1, 1), Math.min(1, dt * 10));
      p.group.scale.copy(p.squash);

      // Atualiza sombra no chão
      p.shadow.position.x = p.group.position.x;
      p.shadow.position.z = p.group.position.z;
      const heightFactor = Math.max(0.45, 1 - Math.max(0, p.group.position.y - 0.5) * 0.2);
      p.shadow.scale.setScalar(heightFactor);
    }

    // Tremida leve na câmera ao bater
    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      const s = this.shakeStrength * (this.shakeTime / 0.24);
      this.camera.position.set(
        this.baseCameraPos.x + (Math.random() - 0.5) * s,
        this.baseCameraPos.y + (Math.random() - 0.5) * s,
        this.baseCameraPos.z + (Math.random() - 0.5) * s
      );
    } else {
      this.camera.position.lerp(this.baseCameraPos, Math.min(1, dt * 8));
    }

    this.renderer.render(this.scene, this.camera);
  };
}
