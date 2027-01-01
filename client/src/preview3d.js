import * as THREE from 'three';
import { buildAvatarGroup } from './avatar3d.js';
import { getColorHex } from './customization.js';

export class AvatarPreview3D {
  constructor(container) {
    this.container = container;
    this.visible = false;
    this.rafId = null;
    this.angle = 0.55;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 30);
    this.camera.position.set(0, 1.4, 3.0);
    this.camera.lookAt(0, 0.05, 0);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.container.appendChild(this.renderer.domElement);

    const hemi = new THREE.HemisphereLight(0xbae6fd, 0x0f172a, 1.3);
    this.scene.add(hemi);

    const dir = new THREE.DirectionalLight(0xffffff, 1.4);
    dir.position.set(3, 5, 4);
    this.scene.add(dir);

    // Base luminosa sob o avatar
    const pedGeom = new THREE.CylinderGeometry(0.85, 0.95, 0.12, 28);
    const pedMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.4,
      metalness: 0.3,
    });
    const pedestal = new THREE.Mesh(pedGeom, pedMat);
    pedestal.position.y = -0.42;
    this.scene.add(pedestal);

    const ringGeom = new THREE.TorusGeometry(0.86, 0.028, 8, 32);
    ringGeom.rotateX(Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    const ring = new THREE.Mesh(ringGeom, ringMat);
    ring.position.y = -0.36;
    this.scene.add(ring);

    this.avatarGroup = null;
    this.resize();
  }

  resize() {
    const w = Math.max(180, this.container.clientWidth || 260);
    const h = Math.max(180, this.container.clientHeight || 220);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  setCustomization(custom) {
    if (this.avatarGroup) {
      this.scene.remove(this.avatarGroup);
      this.avatarGroup = null;
    }
    this.avatarGroup = buildAvatarGroup({
      color: getColorHex(custom.colorId),
      customization: custom,
    });
    this.avatarGroup.position.y = 0.02;
    this.scene.add(this.avatarGroup);
  }

  setVisible(isVisible) {
    this.visible = isVisible;
    if (isVisible) {
      this.resize();
      if (!this.rafId) this.animate();
    } else if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  animate = () => {
    if (!this.visible) {
      this.rafId = null;
      return;
    }
    this.rafId = requestAnimationFrame(this.animate);
    this.angle += 0.014;
    this.camera.position.x = Math.sin(this.angle) * 2.9;
    this.camera.position.z = Math.cos(this.angle) * 2.9;
    this.camera.position.y = 1.25;
    this.camera.lookAt(0, 0.05, 0);
    this.renderer.render(this.scene, this.camera);
  };
}
