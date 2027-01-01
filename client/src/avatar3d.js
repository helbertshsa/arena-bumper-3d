import * as THREE from 'three';

export function createAccessoryMesh(accessoryId, colorHex) {
  if (!accessoryId || accessoryId === 'none') return null;

  const accGroup = new THREE.Group();

  if (accessoryId === 'cap') {
    const capMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      roughness: 0.42,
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
      emissiveIntensity: 0.4,
      metalness: 0.68,
      roughness: 0.24,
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
      const fin = new THREE.Mesh(
        new THREE.BoxGeometry(0.09, 0.24 - Math.abs(i) * 0.05, 0.16),
        mohawkMat
      );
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

export function buildAvatarGroup({ color, customization }) {
  const group = new THREE.Group();
  const bodyType = customization?.bodyType || 'bumper';
  const accessoryId = customization?.accessoryId || 'none';
  const mainColor = new THREE.Color(color);

  const bodyMat = new THREE.MeshStandardMaterial({
    color: mainColor,
    roughness: 0.28,
    metalness: 0.22,
  });

  const visorMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.15,
    metalness: 0.72,
  });

  let headTopY = 0.56;

  if (bodyType === 'bumper') {
    // Para-choque envolvente de borracha escura com faixa metálica
    const bumperGeom = new THREE.TorusGeometry(0.45, 0.1, 8, 22);
    bumperGeom.rotateX(Math.PI / 2);
    const bumperMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.72,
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

    // Faixa esportiva no capô
    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.04, 0.36),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3 })
    );
    stripe.position.set(0, -0.01, 0.24);
    group.add(stripe);

    // Piloto
    const driverMesh = new THREE.Mesh(new THREE.SphereGeometry(0.27, 14, 10), bodyMat);
    driverMesh.position.y = 0.14;
    driverMesh.castShadow = true;
    group.add(driverMesh);

    // Visor frontal
    const visorMesh = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.13, 0.16), visorMat);
    visorMesh.position.set(0, 0.16, 0.22);
    group.add(visorMesh);

    // Faróis dianteiros duplos
    const headlightMat = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xfacc15,
      emissiveIntensity: 0.9,
    });
    for (const sx of [-0.15, 0.15]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.07, 0.08), headlightMat);
      hl.position.set(sx, -0.12, 0.48);
      group.add(hl);
    }

    // Lanternas traseiras vermelhas
    const tailMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xdc2626,
      emissiveIntensity: 0.65,
    });
    for (const sx of [-0.14, 0.14]) {
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.06, 0.06), tailMat);
      tl.position.set(sx, -0.12, -0.47);
      group.add(tl);
    }

    // Antena traseira leve com ponta luminosa
    const antennaPole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.022, 0.42, 6),
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.7, roughness: 0.3 })
    );
    antennaPole.position.set(-0.22, 0.12, -0.34);
    group.add(antennaPole);

    const antennaTip = new THREE.Mesh(
      new THREE.SphereGeometry(0.045, 8, 8),
      new THREE.MeshStandardMaterial({
        color: mainColor,
        emissive: mainColor,
        emissiveIntensity: 0.9,
      })
    );
    antennaTip.position.set(-0.22, 0.34, -0.34);
    group.add(antennaTip);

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

  const accMesh = createAccessoryMesh(accessoryId, color);
  if (accMesh) {
    accMesh.position.y = headTopY;
    group.add(accMesh);
  }

  return group;
}
