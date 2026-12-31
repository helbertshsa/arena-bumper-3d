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
  'KeyF',
]);

function lerpAngle(current, target, alpha) {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * alpha;
}

export class Game3D {
  constructor(container, onInput) {
    this.container = container;
    this.onInput = onInput;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x070d1a);
    this.scene.fog = new THREE.FogExp2(0x070d1a, 0.017);

    this.camera = new THREE.PerspectiveCamera(
      52,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.1,
      120
    );
    this.baseCameraPos = new THREE.Vector3(0, 15, 17);
    this.cameraLookTarget = new THREE.Vector3(0, 0, 0);
    this.cameraMode = 'arena'; // 'arena' | 'third_person'
    this.camYaw = 0;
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
    this.orbs = new Map();
    this.lasers = [];
    this.particles = [];
    this.shockwaves = [];
    this.particleGeom = new THREE.SphereGeometry(0.11, 6, 6);
    this.shockwaveGeom = new THREE.RingGeometry(0.42, 0.56, 24);
    this.shockwaveGeom.rotateX(-Math.PI / 2);
    this.orbGeom = new THREE.SphereGeometry(0.32, 14, 12);
    this.orbRingGeom = new THREE.TorusGeometry(0.44, 0.04, 8, 24);
    this.localPlayerId = null;

    this.keys = new Set();
    this.joyMove = { x: 0, z: 0 };
    this.jumpQueued = false;
    this.dashQueued = false;
    this.usePowerQueued = false;
    this.active = false;
    this.shakeTime = 0;
    this.shakeStrength = 0;

    this.clock = new THREE.Clock();
    this.inputAccumulator = 0;

    this.bindEvents();
    this.animate();
  }

  setCameraMode(mode) {
    this.cameraMode = mode === 'third_person' ? 'third_person' : 'arena';
    if (this.cameraMode === 'third_person') {
      const local = this.players.get(this.localPlayerId);
      if (local) {
        this.camYaw = local.group.rotation.y;
      }
    }
    return this.cameraMode;
  }

  toggleCameraMode() {
    return this.setCameraMode(this.cameraMode === 'arena' ? 'third_person' : 'arena');
  }

  updateCameraFraming() {
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    this.camera.aspect = aspect;

    if (aspect < 1) {
      const factor = Math.min(1.55, 1 / Math.max(0.55, aspect));
      this.camera.fov = Math.min(72, 52 + (factor - 1) * 28);
      this.baseCameraPos.set(
        0,
        15 * (0.95 + (factor - 1) * 0.45),
        17 * (0.95 + (factor - 1) * 0.55)
      );
    } else {
      this.camera.fov = 52;
      this.baseCameraPos.set(0, 15, 17);
    }

    if (this.cameraMode === 'arena') {
      this.camera.position.copy(this.baseCameraPos);
      this.camera.lookAt(0, 0, 0);
    }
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
    const grid = new THREE.GridHelper(90, 45, 0x1e3a8a, 0x0f172a);
    grid.position.y = -6.5;
    this.scene.add(grid);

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
    this.clearOrbs();
    this.buildArena(radii);
  }

  clearOrbs() {
    for (const orb of this.orbs.values()) {
      this.scene.remove(orb.group);
      orb.core.material.dispose();
      orb.ring.material.dispose();
    }
    this.orbs.clear();
  }

  clearPlayers() {
    for (const p of this.players.values()) {
      this.scene.remove(p.group);
      this.scene.remove(p.shadow);
      this.scene.remove(p.dashHalo);
      if (p.wifiSprite) {
        p.wifiSprite.material.dispose();
      }
      p.dashHalo.geometry.dispose();
      p.dashHalo.material.dispose();
    }
    this.players.clear();
  }

  getWifiOffTexture() {
    if (this.wifiOffTexture) return this.wifiOffTexture;
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');

    ctx.clearRect(0, 0, 128, 128);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.beginPath();
    ctx.arc(64, 64, 52, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 5;
    ctx.stroke();

    ctx.strokeStyle = '#e2e8f0';
    ctx.lineCap = 'round';
    ctx.lineWidth = 7;
    [34, 22, 11].forEach((r) => {
      ctx.beginPath();
      ctx.arc(64, 82, r, -Math.PI * 0.78, -Math.PI * 0.22);
      ctx.stroke();
    });
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.arc(64, 85, 5, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(32, 96);
    ctx.lineTo(96, 32);
    ctx.stroke();

    this.wifiOffTexture = new THREE.CanvasTexture(canvas);
    return this.wifiOffTexture;
  }

  createAccessoryMesh(accessoryId, colorHex) {
    if (!accessoryId || accessoryId === 'none') return null;

    const accGroup = new THREE.Group();

    if (accessoryId === 'cap') {
      const capMat = new THREE.MeshStandardMaterial({
        color: 0xef4444,
        roughness: 0.45,
      });
      const crown = new THREE.Mesh(
        new THREE.SphereGeometry(0.27, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
        capMat
      );
      crown.castShadow = true;
      accGroup.add(crown);

      const brim = new THREE.Mesh(
        new THREE.BoxGeometry(0.38, 0.05, 0.26),
        new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.5 })
      );
      brim.position.set(0, 0.02, 0.22);
      accGroup.add(brim);
    } else if (accessoryId === 'crown') {
      const goldMat = new THREE.MeshStandardMaterial({
        color: 0xfbbf24,
        emissive: 0x78350f,
        emissiveIntensity: 0.35,
        metalness: 0.65,
        roughness: 0.25,
      });
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.21, 0.14, 10), goldMat);
      base.position.y = 0.06;
      accGroup.add(base);

      for (let i = 0; i < 4; i++) {
        const ang = (i / 4) * Math.PI * 2;
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.16, 4), goldMat);
        spike.position.set(Math.cos(ang) * 0.17, 0.18, Math.sin(ang) * 0.17);
        accGroup.add(spike);
      }
    } else if (accessoryId === 'mohawk') {
      const mohawkMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(colorHex).offsetHSL(0.45, 0.1, 0.05),
        roughness: 0.35,
      });
      for (let i = -1; i <= 1; i++) {
        const fin = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.24 - Math.abs(i) * 0.05, 0.16), mohawkMat);
        fin.position.set(0, 0.12, i * 0.14);
        accGroup.add(fin);
      }
    } else if (accessoryId === 'pompadour') {
      const hairMat = new THREE.MeshStandardMaterial({
        color: 0x1e1b4b,
        roughness: 0.45,
      });
      const puff = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.2, 0.34), hairMat);
      puff.position.set(0, 0.1, 0.08);
      puff.rotation.x = -0.2;
      accGroup.add(puff);
    }

    return accGroup;
  }

  buildPlayerAvatar(pData) {
    const group = new THREE.Group();
    const bodyType = pData.customization?.bodyType || 'bumper';
    const accessoryId = pData.customization?.accessoryId || 'none';
    const mainColor = new THREE.Color(pData.color);

    const bodyMat = new THREE.MeshStandardMaterial({
      color: mainColor,
      roughness: 0.28,
      metalness: 0.22,
    });

    const visorMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.15,
      metalness: 0.7,
    });

    let headTopY = 0.56;

    if (bodyType === 'bumper') {
      // Para-choque envolvente de borracha escura
      const bumperGeom = new THREE.TorusGeometry(0.44, 0.1, 8, 22);
      bumperGeom.rotateX(Math.PI / 2);
      const bumperMat = new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        roughness: 0.7,
        metalness: 0.15,
      });
      const bumperMesh = new THREE.Mesh(bumperGeom, bumperMat);
      bumperMesh.position.y = -0.22;
      bumperMesh.castShadow = true;
      group.add(bumperMesh);

      // Chassi do carrinho
      const chassisMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.42, 0.46, 0.24, 18),
        bodyMat
      );
      chassisMesh.position.y = -0.14;
      chassisMesh.castShadow = true;
      group.add(chassisMesh);

      // Cabeça / piloto
      const driverMesh = new THREE.Mesh(new THREE.SphereGeometry(0.27, 14, 10), bodyMat);
      driverMesh.position.y = 0.14;
      driverMesh.castShadow = true;
      group.add(driverMesh);

      // Visor / farol frontal indicando direção
      const visorMesh = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.13, 0.16), visorMat);
      visorMesh.position.set(0, 0.16, 0.22);
      group.add(visorMesh);

      const headlight = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 0.07, 0.08),
        new THREE.MeshStandardMaterial({
          color: 0xfef08a,
          emissive: 0xfacc15,
          emissiveIntensity: 0.85,
        })
      );
      headlight.position.set(0, -0.12, 0.48);
      group.add(headlight);

      headTopY = 0.36;
    } else {
      // Esfera / Cápsula clássica
      const bodyMesh = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.38, 0.44, 6, 14),
        bodyMat
      );
      bodyMesh.position.y = 0.1;
      bodyMesh.castShadow = true;
      group.add(bodyMesh);

      const visorMesh = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.18, 0.22), visorMat);
      visorMesh.position.set(0, 0.28, 0.3);
      visorMesh.castShadow = true;
      group.add(visorMesh);

      headTopY = 0.62;
    }

    const accMesh = this.createAccessoryMesh(accessoryId, pData.color);
    if (accMesh) {
      accMesh.position.y = headTopY;
      group.add(accMesh);
    }

    return group;
  }

  setMatchPlayers(playersList, localPlayerId) {
    this.clearPlayers();
    this.localPlayerId = localPlayerId;

    for (const pData of playersList) {
      const group = this.buildPlayerAvatar(pData);

      const wifiMat = new THREE.SpriteMaterial({
        map: this.getWifiOffTexture(),
        transparent: true,
        depthTest: false,
      });
      const wifiSprite = new THREE.Sprite(wifiMat);
      wifiSprite.position.set(0, 1.35, 0);
      wifiSprite.scale.set(0.85, 0.85, 0.85);
      wifiSprite.visible = Boolean(pData.disconnected);
      group.add(wifiSprite);

      group.position.set(pData.x, pData.y, pData.z);
      group.rotation.y = pData.yaw || 0;
      this.scene.add(group);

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

      const playerObj = {
        id: pData.id,
        colorHex: pData.color,
        group,
        wifiSprite,
        shadow,
        dashHalo,
        targetPos: new THREE.Vector3(pData.x, pData.y, pData.z),
        targetYaw: pData.yaw || 0,
        alive: pData.alive !== false,
        disconnected: Boolean(pData.disconnected),
        ghostBaseY: 1.15,
        grounded: true,
        dashing: false,
        dashReady: true,
        prevGrounded: true,
        squash: new THREE.Vector3(1, 1, 1),
      };

      this.players.set(pData.id, playerObj);
      if (playerObj.disconnected) {
        playerObj.disconnected = false;
        this.setPlayerDisconnected(pData.id);
      }
    }

    if (this.cameraMode === 'third_person') {
      const local = this.players.get(localPlayerId);
      if (local) this.camYaw = local.group.rotation.y;
    }
  }

  setPlayerDisconnected(playerId) {
    const p = this.players.get(playerId);
    if (!p) return;
    if (!p.disconnected) {
      p.disconnected = true;
      p.ghostBaseY = Math.max(1.05, p.group.position.y + 0.45);
      p.group.traverse((child) => {
        if (child.isMesh && child.material) {
          child.material = child.material.clone();
          child.material.transparent = true;
          child.material.opacity = 0.32;
          if (child.material.emissive) {
            child.material.emissive.setHex(0x94a3b8);
            child.material.emissiveIntensity = 0.35;
          }
        }
      });
    }
    p.alive = false;
    p.group.visible = true;
    p.shadow.visible = false;
    p.dashHalo.visible = false;
    if (p.wifiSprite) {
      p.wifiSprite.visible = true;
    }
  }

  syncOrbs(orbsList = []) {
    const activeIds = new Set(orbsList.map((o) => o.id));
    for (const [id, orbObj] of this.orbs.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(orbObj.group);
        orbObj.core.material.dispose();
        orbObj.ring.material.dispose();
        this.orbs.delete(id);
      }
    }

    for (const o of orbsList) {
      if (this.orbs.has(o.id)) continue;
      const group = new THREE.Group();
      const coreMat = new THREE.MeshStandardMaterial({
        color: 0xff2a2a,
        emissive: 0xef4444,
        emissiveIntensity: 1.4,
        roughness: 0.2,
      });
      const core = new THREE.Mesh(this.orbGeom, coreMat);
      group.add(core);

      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xfca5a5,
        transparent: true,
        opacity: 0.85,
      });
      const ring = new THREE.Mesh(this.orbRingGeom, ringMat);
      ring.rotation.x = Math.PI / 3;
      group.add(ring);

      group.position.set(o.x, o.y, o.z);
      this.scene.add(group);
      this.orbs.set(o.id, { group, core, ring, baseY: o.y });
    }
  }

  spawnLaserBeam({ x, y, z, yaw, length = 10.5, hitIds = [] }) {
    const beamGroup = new THREE.Group();
    const coreGeom = new THREE.CylinderGeometry(0.11, 0.11, length, 10);
    coreGeom.rotateX(Math.PI / 2);
    coreGeom.translate(0, 0, length * 0.5);

    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xffdddd,
      transparent: true,
      opacity: 0.95,
    });
    const coreMesh = new THREE.Mesh(coreGeom, coreMat);
    beamGroup.add(coreMesh);

    const outerGeom = new THREE.CylinderGeometry(0.28, 0.28, length, 10);
    outerGeom.rotateX(Math.PI / 2);
    outerGeom.translate(0, 0, length * 0.5);

    const outerMat = new THREE.MeshBasicMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    const outerMesh = new THREE.Mesh(outerGeom, outerMat);
    beamGroup.add(outerMesh);

    beamGroup.position.set(x, y + 0.25, z);
    beamGroup.rotation.y = yaw;
    this.scene.add(beamGroup);

    this.lasers.push({
      group: beamGroup,
      coreGeom,
      coreMat,
      outerGeom,
      outerMat,
      life: 0.28,
      maxLife: 0.28,
    });

    for (const hid of hitIds) {
      const target = this.players.get(hid);
      if (target) {
        this.spawnImpactParticles(target.group.position.x, target.group.position.z, true);
      }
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
    this.spawnShockwave(
      x,
      z,
      strong ? 0xf472b6 : 0x38bdf8,
      strong ? 3.4 : 2.1,
      strong ? 0.38 : 0.28
    );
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

    if (Array.isArray(state.orbs)) {
      this.syncOrbs(state.orbs);
    }

    const currentRadius = state.currentRadius;

    for (const sp of state.players) {
      const p = this.players.get(sp.id);
      if (!p) continue;

      if (sp.disconnected) {
        this.setPlayerDisconnected(sp.id);
        continue;
      }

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
      this.usePowerQueued = false;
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
      if (e.code === 'KeyF') {
        this.usePowerQueued = true;
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
    });

    // Botão direito -> Dash | Botão esquerdo no canvas -> Usar Poder (sem conflitar com HUD)
    this.renderer.domElement.addEventListener('contextmenu', (e) => {
      if (this.active) e.preventDefault();
    });

    this.renderer.domElement.addEventListener('mousedown', (e) => {
      if (!this.active) return;
      if (e.button === 2) {
        e.preventDefault();
        this.dashQueued = true;
      } else if (e.button === 0) {
        this.usePowerQueued = true;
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

  triggerUsePower() {
    if (this.active) this.usePowerQueued = true;
  }

  sampleInput() {
    let rawX = this.joyMove.x;
    let rawZ = this.joyMove.z;

    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) rawX -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) rawX += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) rawZ -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) rawZ += 1;

    const len = Math.hypot(rawX, rawZ);
    if (len > 1) {
      rawX /= len;
      rawZ /= len;
    }

    let x = rawX;
    let z = rawZ;

    // Em 3ª pessoa, converte o vetor local (frente/trás/esquerda/direita) para a direção da câmera
    if (this.cameraMode === 'third_person' && (Math.abs(rawX) > 0.01 || Math.abs(rawZ) > 0.01)) {
      const fwdX = Math.sin(this.camYaw);
      const fwdZ = Math.cos(this.camYaw);
      const rightX = -Math.cos(this.camYaw);
      const rightZ = Math.sin(this.camYaw);

      const forwardAmt = -rawZ; // W / cima = frente
      const rightAmt = rawX; // D / direita = direita

      x = fwdX * forwardAmt + rightX * rightAmt;
      z = fwdZ * forwardAmt + rightZ * rightAmt;
    }

    const jump = this.jumpQueued;
    const dash = this.dashQueued;
    const usePower = this.usePowerQueued;
    this.jumpQueued = false;
    this.dashQueued = false;
    this.usePowerQueued = false;

    return { move: { x, z }, jump, dash, usePower };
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

    // Animação das orbes de poder
    for (const orb of this.orbs.values()) {
      orb.group.position.y = orb.baseY + Math.sin(elapsed * 3.2) * 0.14;
      orb.ring.rotation.z += dt * 2.4;
      orb.ring.rotation.y += dt * 1.6;
    }

    // Animação dos feixes de Laser
    for (let i = this.lasers.length - 1; i >= 0; i--) {
      const l = this.lasers[i];
      l.life -= dt;
      if (l.life <= 0) {
        this.scene.remove(l.group);
        l.coreGeom.dispose();
        l.coreMat.dispose();
        l.outerGeom.dispose();
        l.outerMat.dispose();
        this.lasers.splice(i, 1);
        continue;
      }
      const ratio = l.life / l.maxLife;
      l.coreMat.opacity = ratio;
      l.outerMat.opacity = ratio * 0.55;
      l.group.scale.set(ratio, ratio, 1);
    }

    // Deriva suave da poeira espacial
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

    // Partículas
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

    // Suavização dos personagens, fantasmas e blob shadows
    const lerpAlpha = Math.min(1, dt * 14);
    for (const p of this.players.values()) {
      if (p.disconnected) {
        p.group.position.y = p.ghostBaseY + Math.sin(elapsed * 2.8) * 0.22;
        p.group.rotation.y += dt * 0.5;
        continue;
      }
      if (!p.alive) continue;

      p.group.position.lerp(p.targetPos, lerpAlpha);
      p.group.rotation.y = lerpAngle(p.group.rotation.y, p.targetYaw, lerpAlpha);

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

    // Câmera (Aérea padrão ou 3ª Pessoa suave)
    const localPlayer = this.players.get(this.localPlayerId);
    const useThirdPerson =
      this.active &&
      this.cameraMode === 'third_person' &&
      localPlayer &&
      localPlayer.alive &&
      !localPlayer.disconnected;

    let desiredCamPos = this.baseCameraPos;
    let desiredLook = new THREE.Vector3(0, 0, 0);

    if (useThirdPerson) {
      this.camYaw = lerpAngle(this.camYaw, localPlayer.group.rotation.y, Math.min(1, dt * 4.2));
      const dist = 7.2;
      const height = 4.6;
      const px = localPlayer.group.position.x;
      const py = localPlayer.group.position.y;
      const pz = localPlayer.group.position.z;

      desiredCamPos = new THREE.Vector3(
        px - Math.sin(this.camYaw) * dist,
        py + height,
        pz - Math.cos(this.camYaw) * dist
      );
      desiredLook = new THREE.Vector3(
        px + Math.sin(this.camYaw) * 2.2,
        py + 0.65,
        pz + Math.cos(this.camYaw) * 2.2
      );
    }

    this.camera.position.lerp(desiredCamPos, Math.min(1, dt * 8));
    this.cameraLookTarget.lerp(desiredLook, Math.min(1, dt * 10));

    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      const s = this.shakeStrength * (this.shakeTime / 0.24);
      this.camera.position.x += (Math.random() - 0.5) * s;
      this.camera.position.y += (Math.random() - 0.5) * s;
      this.camera.position.z += (Math.random() - 0.5) * s;
    }

    this.camera.lookAt(this.cameraLookTarget);
    this.renderer.render(this.scene, this.camera);
  };
}
