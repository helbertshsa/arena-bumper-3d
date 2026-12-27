import * as THREE from 'three';

const DEFAULT_RING_RADII = [12, 9.5, 7, 4.5, 2.5];
const RING_COLORS = [0x1e293b, 0x26354d, 0x334155, 0x3b4d66, 0x475569];
const RING_EDGE_COLORS = [0x38bdf8, 0x60a5fa, 0x818cf8, 0xa78bfa, 0xf472b6];

const GAME_KEY_CODES = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
  'ControlLeft',
  'ControlRight',
  'KeyE',
]);

export class Game3D {
  constructor(container, onInput) {
    this.container = container;
    this.onInput = onInput;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x070d1a);
    this.scene.fog = new THREE.FogExp2(0x070d1a, 0.017);

    this.camera = new THREE.PerspectiveCamera(
      52,
      window.innerWidth / window.innerHeight,
      0.1,
      120
    );
    this.baseCameraPos = new THREE.Vector3(0, 15, 17);
    this.updateCameraFraming();

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.container.appendChild(this.renderer.domElement);

    this.setupLights();
    this.setupBackdrop();

    this.rings = [];
    this.ringRadii = [...DEFAULT_RING_RADII];
    this.currentRingIndex = 0;
    this.warningRingIndex = -1;
    this.buildArena(this.ringRadii);

    this.players = new Map();
    this.particles = [];
    this.shockwaves = [];
    this.particleGeom = new THREE.SphereGeometry(0.11, 6, 6);
    this.shockwaveGeom = new THREE.RingGeometry(0.42, 0.56, 24);
    this.shockwaveGeom.rotateX(-Math.PI / 2);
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

  updateCameraFraming() {
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    this.camera.aspect = aspect;

    if (aspect < 1) {
      const factor = Math.min(1.55, 1 / Math.max(0.55, aspect));
      this.camera.fov = Math.min(72, 52 + (factor - 1) * 28);
      this.baseCameraPos.set(0, 15 * (0.95 + (factor - 1) * 0.45), 17 * (0.95 + (factor - 1) * 0.55));
    } else {
      this.camera.fov = 52;
      this.baseCameraPos.set(0, 15, 17);
    }

    this.camera.position.copy(this.baseCameraPos);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateProjectionMatrix();
  }

  setupLights() {
    const hemi = new THREE.HemisphereLight(0xbae6fd, 0x0f172a, 1.15);
    this.scene.add(hemi);

    const dir = new THREE.DirectionalLight(0xffffff, 1.45);
    dir.position.set(11, 20, 13);
    dir.castShadow = true;
    dir.shadow.mapSize.width = 1024;
    dir.shadow.mapSize.height = 1024;
    dir.shadow.camera.near = 2;
    dir.shadow.camera.far = 55;
    const d = 15;
    dir.shadow.camera.left = -d;
    dir.shadow.camera.right = d;
    dir.shadow.camera.top = d;
    dir.shadow.camera.bottom = -d;
    dir.shadow.bias = -0.0005;
    this.scene.add(dir);

    const rim = new THREE.DirectionalLight(0x38bdf8, 0.45);
    rim.position.set(-12, 8, -14);
    this.scene.add(rim);
  }

  setupBackdrop() {
    // Grid futurista abaixo da arena
    const grid = new THREE.GridHelper(90, 45, 0x1e3a8a, 0x0f172a);
    grid.position.y = -6.5;
    this.scene.add(grid);

    // Estrelas / poeira espacial em deriva suave no fundo (limite fixo)
    const starCount = 140;
    const positions = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 80;
      positions[i * 3 + 1] = (Math.random() - 0.3) * 36 - 4;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 80;
    }
    const starsGeom = new THREE.BufferGeometry();
    starsGeom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const starsMat = new THREE.PointsMaterial({
      color: 0x7dd3fc,
      size: 0.22,
      transparent: true,
      opacity: 0.55,
    });
    this.stars = new THREE.Points(starsGeom, starsMat);
    this.scene.add(this.stars);
  }

  buildArena(radii) {
    for (const r of this.rings) {
      this.scene.remove(r.group);
      r.mesh.geometry.dispose();
      r.mesh.material.dispose();
      r.edgeMesh.geometry.dispose();
      r.edgeMesh.material.dispose();
    }
    this.rings = [];
    this.ringRadii = [...radii];

    for (let i = 0; i < radii.length; i++) {
      const outer = radii[i];
      const inner = i < radii.length - 1 ? radii[i + 1] : 0;

      let geom;
      if (inner === 0) {
        geom = new THREE.CylinderGeometry(outer, outer, 0.55, 42);
      } else {
        const shape = new THREE.Shape();
        shape.absarc(0, 0, outer, 0, Math.PI * 2, false);
        const hole = new THREE.Path();
        hole.absarc(0, 0, inner, 0, Math.PI * 2, true);
        shape.holes.push(hole);

        geom = new THREE.ExtrudeGeometry(shape, {
          depth: 0.55,
          bevelEnabled: false,
          curveSegments: 42,
        });
        geom.rotateX(Math.PI / 2);
        geom.translate(0, 0.275, 0);
      }

      const baseColor = RING_COLORS[i % RING_COLORS.length];
      const edgeColor = RING_EDGE_COLORS[i % RING_EDGE_COLORS.length];

      const mat = new THREE.MeshStandardMaterial({
        color: baseColor,
        roughness: 0.45,
        metalness: 0.28,
      });

      const mesh = new THREE.Mesh(geom, mat);
      mesh.receiveShadow = true;

      // Borda luminosa emissiva
      const edgeGeom = new THREE.TorusGeometry(outer - 0.03, 0.055, 8, 64);
      edgeGeom.rotateX(Math.PI / 2);
      const edgeMat = new THREE.MeshStandardMaterial({
        color: edgeColor,
        emissive: edgeColor,
        emissiveIntensity: 0.75,
        roughness: 0.3,
        metalness: 0.2,
      });
      const edgeMesh = new THREE.Mesh(edgeGeom, edgeMat);
      edgeMesh.position.y = 0.275;

      const group = new THREE.Group();
      group.position.y = -0.275;
      group.add(mesh);
      group.add(edgeMesh);
      this.scene.add(group);

      this.rings.push({
        index: i,
        group,
        mesh,
        edgeMesh,
        baseColor,
        edgeColor,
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
      this.scene.remove(p.dashHalo);
      p.dashHalo.geometry.dispose();
      p.dashHalo.material.dispose();
    }
    this.players.clear();
  }

  setMatchPlayers(playersList, localPlayerId) {
    this.clearPlayers();
    this.localPlayerId = localPlayerId;

    for (const pData of playersList) {
      const group = new THREE.Group();

      const bodyGeom = new THREE.CapsuleGeometry(0.38, 0.44, 6, 14);
      const bodyMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(pData.color),
        roughness: 0.28,
        metalness: 0.22,
      });
      const bodyMesh = new THREE.Mesh(bodyGeom, bodyMat);
      bodyMesh.position.y = 0.1;
      bodyMesh.castShadow = true;
      group.add(bodyMesh);

      const visorGeom = new THREE.BoxGeometry(0.46, 0.18, 0.22);
      const visorMat = new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        roughness: 0.15,
        metalness: 0.7,
      });
      const visorMesh = new THREE.Mesh(visorGeom, visorMat);
      visorMesh.position.set(0, 0.28, 0.3);
      visorMesh.castShadow = true;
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
        opacity: 0.34,
        depthWrite: false,
      });
      const shadow = new THREE.Mesh(shadowGeom, shadowMat);
      shadow.position.set(pData.x, 0.02, pData.z);
      this.scene.add(shadow);

      // Halo sutil no chão indicando disponibilidade do Dash
      const haloGeom = new THREE.RingGeometry(0.5, 0.59, 22);
      haloGeom.rotateX(-Math.PI / 2);
      const haloMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(pData.color),
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
      });
      const dashHalo = new THREE.Mesh(haloGeom, haloMat);
      dashHalo.position.set(pData.x, 0.03, pData.z);
      this.scene.add(dashHalo);

      this.players.set(pData.id, {
        id: pData.id,
        colorHex: pData.color,
        group,
        bodyMesh,
        shadow,
        dashHalo,
        targetPos: new THREE.Vector3(pData.x, pData.y, pData.z),
        targetYaw: pData.yaw || 0,
        alive: true,
        grounded: true,
        dashing: false,
        dashReady: true,
        prevGrounded: true,
        squash: new THREE.Vector3(1, 1, 1),
      });
    }
  }

  spawnParticle(x, y, z, color, vx, vy, vz, life = 0.38) {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.9,
    });
    const mesh = new THREE.Mesh(this.particleGeom, mat);
    mesh.position.set(x, y, z);
    this.scene.add(mesh);
    this.particles.push({ mesh, vx, vy, vz, life, maxLife: life });
  }

  spawnShockwave(x, z, color = 0x38bdf8, maxScale = 2.6, life = 0.34) {
    if (this.shockwaves.length >= 24) return;
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.75,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.shockwaveGeom, mat);
    mesh.position.set(x, 0.04, z);
    this.scene.add(mesh);
    this.shockwaves.push({ mesh, life, maxLife: life, maxScale });
  }

  spawnImpactParticles(x, z, strong = false) {
    this.spawnShockwave(x, z, strong ? 0xf472b6 : 0x38bdf8, strong ? 3.4 : 2.1, strong ? 0.38 : 0.28);
    const count = strong ? 14 : 7;
    const color = strong ? 0xf472b6 : 0x38bdf8;
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const spd = (strong ? 5.5 : 3.2) * (0.6 + Math.random() * 0.6);
      this.spawnParticle(
        x,
        0.55,
        z,
        color,
        Math.cos(ang) * spd,
        2 + Math.random() * 2.5,
        Math.sin(ang) * spd,
        strong ? 0.45 : 0.3
      );
    }
  }

  applyServerState(state) {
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
      p.dashReady = (sp.dashCooldown || 0) <= 0.05;
      p.dashHalo.visible = sp.alive && overPlatform;
      p.dashHalo.material.opacity = p.dashReady ? 0.7 : 0.16;

      if (p.prevGrounded && !sp.grounded && sp.vy > 1) {
        p.squash.set(0.8, 1.32, 0.8);
      } else if (!p.prevGrounded && sp.grounded) {
        p.squash.set(1.28, 0.72, 1.28);
        this.spawnShockwave(sp.x, sp.z, 0x94a3b8, 1.7, 0.24);
      }
      if (!p.dashing && sp.dashing) {
        p.squash.set(0.82, 0.85, 1.35);
      }

      if (sp.dashing && sp.alive) {
        this.spawnParticle(
          sp.x + (Math.random() - 0.5) * 0.3,
          sp.y + 0.1,
          sp.z + (Math.random() - 0.5) * 0.3,
          new THREE.Color(p.colorHex),
          (Math.random() - 0.5) * 1.4,
          0.8 + Math.random() * 1.2,
          (Math.random() - 0.5) * 1.4,
          0.26
        );
      }

      p.prevGrounded = sp.grounded;
      p.grounded = sp.grounded;
      p.dashing = sp.dashing;
    }
  }

  triggerBumpShake(strong = false, x = null, z = null) {
    this.shakeTime = strong ? 0.24 : 0.14;
    this.shakeStrength = strong ? 0.42 : 0.18;
    if (x !== null && z !== null) {
      this.spawnImpactParticles(x, z, strong);
    }
  }

  setActive(isActive) {
    this.active = isActive;
    if (!isActive) {
      this.keys.clear();
      this.joyMove = { x: 0, z: 0 };
      this.jumpQueued = false;
      this.dashQueued = false;
    }
  }

  bindEvents() {
    window.addEventListener('resize', () => {
      this.updateCameraFraming();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });

    window.addEventListener('keydown', (e) => {
      if (!this.active) return;

      if (GAME_KEY_CODES.has(e.code) || e.ctrlKey) {
        e.preventDefault();
      }

      this.keys.add(e.code);

      if (e.code === 'Space') {
        this.jumpQueued = true;
      }
      if (
        e.code === 'ControlLeft' ||
        e.code === 'ControlRight' ||
        e.code === 'KeyE'
      ) {
        this.dashQueued = true;
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
    });

    // Botão direito do mouse como alternativa secundária para Dash
    this.renderer.domElement.addEventListener('contextmenu', (e) => {
      if (this.active) e.preventDefault();
    });

    this.renderer.domElement.addEventListener('mousedown', (e) => {
      if (this.active && e.button === 2) {
        e.preventDefault();
        this.dashQueued = true;
      }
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

    if (this.active && this.onInput) {
      this.inputAccumulator += dt;
      if (this.inputAccumulator >= 0.05) {
        this.inputAccumulator = 0;
        this.onInput(this.sampleInput());
      }
    }

    // Animação dos anéis + bordas luminosas
    for (const ring of this.rings) {
      if (ring.falling) {
        ring.fallVy -= 18 * dt;
        ring.group.position.y += ring.fallVy * dt;
        ring.mesh.material.transparent = true;
        ring.mesh.material.opacity = Math.max(0, ring.mesh.material.opacity - dt * 0.9);
        ring.edgeMesh.material.transparent = true;
        ring.edgeMesh.material.opacity = ring.mesh.material.opacity;
      } else if (ring.index === this.warningRingIndex) {
        const pulse = 0.5 + 0.5 * Math.sin(elapsed * 18);
        const blink = pulse > 0.5;
        ring.mesh.material.color.setHex(blink ? 0xef4444 : ring.baseColor);
        ring.edgeMesh.material.color.setHex(blink ? 0xff4444 : 0xf97316);
        ring.edgeMesh.material.emissive.setHex(blink ? 0xef4444 : 0xf97316);
        ring.edgeMesh.material.emissiveIntensity = 0.9 + pulse * 1.4;
      } else {
        const breath = 0.65 + Math.sin(elapsed * 2.2 + ring.index * 0.9) * 0.2;
        ring.mesh.material.color.setHex(ring.baseColor);
        ring.edgeMesh.material.color.setHex(ring.edgeColor);
        ring.edgeMesh.material.emissive.setHex(ring.edgeColor);
        ring.edgeMesh.material.emissiveIntensity = breath;
      }
    }

    // Deriva suave da poeira espacial no fundo
    if (this.stars) {
      this.stars.rotation.y += dt * 0.02;
    }

    // Ondas de choque efêmeras no chão
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.life -= dt;
      if (sw.life <= 0) {
        this.scene.remove(sw.mesh);
        sw.mesh.material.dispose();
        this.shockwaves.splice(i, 1);
        continue;
      }
      const progress = 1 - sw.life / sw.maxLife;
      const scale = 0.8 + progress * (sw.maxScale - 0.8);
      sw.mesh.scale.setScalar(scale);
      sw.mesh.material.opacity = (1 - progress) * 0.72;
    }

    // Partículas (rastro de dash e impacto)
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        this.scene.remove(pt.mesh);
        pt.mesh.material.dispose();
        this.particles.splice(i, 1);
        continue;
      }
      pt.vy -= 9 * dt;
      pt.mesh.position.x += pt.vx * dt;
      pt.mesh.position.y += pt.vy * dt;
      pt.mesh.position.z += pt.vz * dt;
      const ratio = pt.life / pt.maxLife;
      pt.mesh.material.opacity = ratio;
      pt.mesh.scale.setScalar(ratio);
    }

    // Suavização (lerp) dos personagens e blob shadows
    const lerpAlpha = Math.min(1, dt * 14);
    for (const p of this.players.values()) {
      if (!p.alive) continue;

      p.group.position.lerp(p.targetPos, lerpAlpha);

      let diff = p.targetYaw - p.group.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      p.group.rotation.y += diff * lerpAlpha;

      p.squash.lerp(new THREE.Vector3(1, 1, 1), Math.min(1, dt * 10));
      p.group.scale.copy(p.squash);

      p.shadow.position.x = p.group.position.x;
      p.shadow.position.z = p.group.position.z;
      const heightFactor = Math.max(0.45, 1 - Math.max(0, p.group.position.y - 0.5) * 0.2);
      p.shadow.scale.setScalar(heightFactor);

      p.dashHalo.position.x = p.group.position.x;
      p.dashHalo.position.z = p.group.position.z;
      p.dashHalo.scale.setScalar(p.dashReady ? 1 + Math.sin(elapsed * 5) * 0.05 : 0.85);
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
