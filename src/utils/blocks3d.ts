import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { ELEMENT_MAP, MATERIAL_3D_MAP } from '../../shared/catalog.ts';
import type { MaterialId, ShapeId } from '../../shared/types.ts';

export interface MaterialBank {
  materials: Record<MaterialId, THREE.MeshStandardMaterial>;
  glassMaterial: THREE.MeshPhysicalMaterial;
  frameAccent: THREE.MeshStandardMaterial;
  goldKnob: THREE.MeshStandardMaterial;
  textures: THREE.Texture[];
  dispose: () => void;
}

function makePatternTex(
  baseHex: string,
  drawFn: (ctx: CanvasRenderingContext2D) => void,
  anisotropy: number,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);
  drawFn(ctx);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = anisotropy;
  return tex;
}

export function createMaterialBank(anisotropy = 4): MaterialBank {
  const textures: THREE.Texture[] = [];

  const brickTex = makePatternTex(
    '#D95B4D',
    (ctx) => {
      ctx.fillStyle = 'rgba(245, 232, 208, 0.36)';
      for (let y = 0; y < 256; y += 32) {
        ctx.fillRect(0, y, 256, 4);
        const off = (y / 32) % 2 === 0 ? 0 : 32;
        for (let x = off; x < 256; x += 64) ctx.fillRect(x, y, 4, 32);
      }
    },
    anisotropy,
  );
  textures.push(brickTex);

  const woodTex = makePatternTex(
    '#A96D43',
    (ctx) => {
      ctx.strokeStyle = 'rgba(65, 34, 12, 0.32)';
      ctx.lineWidth = 3;
      for (let y = 10; y < 256; y += 20) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.bezierCurveTo(80, y + 5, 170, y - 5, 256, y);
        ctx.stroke();
      }
    },
    anisotropy,
  );
  textures.push(woodTex);

  const metalTex = makePatternTex(
    '#777B87',
    (ctx) => {
      const g = ctx.createLinearGradient(0, 0, 256, 256);
      g.addColorStop(0, '#8E93A0');
      g.addColorStop(0.5, '#777B87');
      g.addColorStop(1, '#5D616C');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 256, 256);
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.fillRect(16, 16, 8, 8);
      ctx.fillRect(232, 16, 8, 8);
      ctx.fillRect(16, 232, 8, 8);
      ctx.fillRect(232, 232, 8, 8);
    },
    anisotropy,
  );
  textures.push(metalTex);

  const tinTex = makePatternTex(
    '#9BA2B0',
    (ctx) => {
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      for (let x = 0; x < 256; x += 16) ctx.fillRect(x, 0, 5, 256);
    },
    anisotropy,
  );
  textures.push(tinTex);

  const stoneTex = makePatternTex(
    '#6D6864',
    (ctx) => {
      ctx.fillStyle = 'rgba(30, 26, 22, 0.18)';
      for (let i = 0; i < 65; i++) {
        ctx.fillRect((i * 47) % 240, (i * 83) % 240, 12, 8);
      }
    },
    anisotropy,
  );
  textures.push(stoneTex);

  const glassMaterial = new THREE.MeshPhysicalMaterial({
    color: '#7DD3FC',
    roughness: 0.08,
    metalness: 0.05,
    transparent: true,
    opacity: 0.68,
    clearcoat: 1.0,
  });

  const frameAccent = new THREE.MeshStandardMaterial({
    color: '#F5E8D0',
    roughness: 0.6,
    metalness: 0.05,
  });

  const goldKnob = new THREE.MeshStandardMaterial({
    color: '#FFB83D',
    roughness: 0.25,
    metalness: 0.85,
  });

  const materials: Record<MaterialId, THREE.MeshStandardMaterial> = {
    brick: new THREE.MeshStandardMaterial({ map: brickTex, roughness: 0.82, metalness: 0.04 }),
    wood: new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.72, metalness: 0.04 }),
    log: new THREE.MeshStandardMaterial({ map: woodTex, color: '#945B34', roughness: 0.78, metalness: 0.03 }),
    metal: new THREE.MeshStandardMaterial({ map: metalTex, roughness: 0.28, metalness: 0.82 }),
    tin: new THREE.MeshStandardMaterial({ map: tinTex, roughness: 0.34, metalness: 0.68 }),
    glass: new THREE.MeshStandardMaterial({
      color: '#48C9D8',
      roughness: 0.12,
      metalness: 0.08,
      transparent: true,
      opacity: 0.68,
    }),
    stone: new THREE.MeshStandardMaterial({ map: stoneTex, roughness: 0.9, metalness: 0.02 }),
    plank: new THREE.MeshStandardMaterial({ map: woodTex, color: '#C68B59', roughness: 0.7, metalness: 0.02 }),
  };

  return {
    materials,
    glassMaterial,
    frameAccent,
    goldKnob,
    textures,
    dispose: () => {
      textures.forEach((t) => t.dispose());
      Object.values(materials).forEach((m) => m.dispose());
      glassMaterial.dispose();
      frameAccent.dispose();
      goldKnob.dispose();
    },
  };
}

export function createElementMesh3D(
  shapeId: ShapeId,
  materialId: MaterialId,
  bank: MaterialBank,
  ownerColor?: string,
  scale?: [number, number, number],
): THREE.Group {
  const def = ELEMENT_MAP[shapeId] ?? ELEMENT_MAP.cube;
  const [w, h, d] = def.size;
  const primaryMat = materialId === 'glass' ? bank.glassMaterial : bank.materials[materialId] ?? bank.materials.wood;
  const group = new THREE.Group();

  const addShadowMesh = (geo: THREE.BufferGeometry, mat: THREE.Material, pos?: [number, number, number], rot?: [number, number, number]) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    if (pos) m.position.set(...pos);
    if (rot) m.rotation.set(...rot);
    group.add(m);
    return m;
  };

  switch (def.kind) {
    case 'cylinder': {
      if (shapeId === 'round_log') {
        addShadowMesh(new THREE.CylinderGeometry(h / 2, h / 2, w, 16), primaryMat, [0, 0, 0], [0, 0, Math.PI / 2]);
      } else {
        addShadowMesh(new THREE.CylinderGeometry(w / 2, w / 2, h, 18), primaryMat);
      }
      break;
    }
    case 'cone': {
      addShadowMesh(new THREE.ConeGeometry(w / 2, h, 16), primaryMat);
      break;
    }
    case 'prism': {
      const geo = new THREE.CylinderGeometry(w * 0.56, w * 0.56, d, 3);
      geo.rotateX(Math.PI / 2);
      addShadowMesh(geo, primaryMat);
      break;
    }
    case 'roof': {
      const shape = new THREE.Shape();
      shape.moveTo(-w / 2, -h / 2);
      shape.lineTo(w / 2, -h / 2);
      shape.lineTo(0, h / 2);
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 1 });
      geo.translate(0, 0, -d / 2);
      addShadowMesh(geo, primaryMat);
      break;
    }
    case 'window': {
      const bar = Math.min(0.08, Math.min(w, h) * 0.13);
      const inner = bar * 0.55;
      addShadowMesh(new THREE.BoxGeometry(w, bar, d), bank.frameAccent, [0, h / 2 - bar / 2, 0]);
      addShadowMesh(new THREE.BoxGeometry(w, bar, d), bank.frameAccent, [0, -h / 2 + bar / 2, 0]);
      addShadowMesh(new THREE.BoxGeometry(bar, h, d), bank.frameAccent, [-w / 2 + bar / 2, 0, 0]);
      addShadowMesh(new THREE.BoxGeometry(bar, h, d), bank.frameAccent, [w / 2 - bar / 2, 0, 0]);
      addShadowMesh(new THREE.BoxGeometry(inner, h - bar * 1.6, d * 0.6), bank.frameAccent, [0, 0, 0]);
      addShadowMesh(new THREE.BoxGeometry(w - bar * 1.6, inner, d * 0.6), bank.frameAccent, [0, 0, 0]);
      addShadowMesh(new THREE.BoxGeometry(w - bar * 2, h - bar * 2, d * 0.35), bank.glassMaterial);
      break;
    }
    case 'door': {
      const knobR = Math.min(0.048, w * 0.08);
      addShadowMesh(new THREE.BoxGeometry(w, h, d), primaryMat);
      addShadowMesh(new THREE.BoxGeometry(w * 0.72, h * 0.35, d + 0.025), bank.frameAccent, [0, h * 0.18, 0]);
      addShadowMesh(new THREE.SphereGeometry(knobR, 10, 10), bank.goldKnob, [w * 0.28, -h * 0.03, d / 2 + knobR * 0.5]);
      addShadowMesh(new THREE.SphereGeometry(knobR, 10, 10), bank.goldKnob, [w * 0.28, -h * 0.03, -d / 2 - knobR * 0.5]);
      break;
    }
    case 'balcony': {
      const floorH = Math.min(0.1, h * 0.28);
      const railH = Math.min(0.05, h * 0.14);
      const step = Math.max(0.22, w * 0.24);
      addShadowMesh(new THREE.BoxGeometry(w, floorH, d), primaryMat, [0, -h / 2 + floorH / 2, 0]);
      addShadowMesh(new THREE.BoxGeometry(w, railH, railH), bank.frameAccent, [0, h / 2 - railH / 2, d / 2 - railH]);
      for (let rx = -w / 2 + 0.09; rx <= w / 2 - 0.08; rx += step) {
        addShadowMesh(new THREE.BoxGeometry(railH * 0.85, h - floorH, railH * 0.85), bank.frameAccent, [rx, 0, d / 2 - railH]);
      }
      break;
    }
    case 'stairs': {
      for (let i = 0; i < 3; i++) {
        const stepH = h / 3;
        const stepW = w * (1 - i * 0.28);
        const y = -h / 2 + stepH * (i + 0.5);
        const x = (w - stepW) / 2;
        addShadowMesh(new THREE.BoxGeometry(stepW, stepH, d), primaryMat, [x, y, 0]);
      }
      break;
    }
    case 'box':
    default: {
      addShadowMesh(new THREE.BoxGeometry(w, h, d), primaryMat);
      if (shapeId === 'chimney') {
        const capH = Math.min(0.09, h * 0.14);
        addShadowMesh(new THREE.BoxGeometry(w + 0.08, capH, d + 0.08), bank.materials.stone, [0, h / 2, 0]);
      }
      break;
    }
  }

  // Subtle owner color stripe badge on top/front corner
  if (ownerColor) {
    const badgeR = Math.min(0.055, Math.min(w, h) * 0.12);
    const badgeMat = new THREE.MeshStandardMaterial({ color: ownerColor, roughness: 0.4 });
    const badge = new THREE.Mesh(new THREE.SphereGeometry(badgeR, 8, 8), badgeMat);
    badge.position.set(-w * 0.34, h * 0.34, d * 0.48);
    group.add(badge);
  }

  if (scale) {
    group.scale.set(scale[0], scale[1], scale[2]);
  }

  return group;
}

export function createDynamiteMesh3D(): THREE.Group {
  const group = new THREE.Group();
  const redMat = new THREE.MeshStandardMaterial({ color: '#DC2626', roughness: 0.42, metalness: 0.08 });
  const bandMat = new THREE.MeshStandardMaterial({ color: '#1F2937', roughness: 0.6, metalness: 0.3 });
  const tipMat = new THREE.MeshStandardMaterial({ color: '#FACC15', emissive: '#EA580C', emissiveIntensity: 0.55, roughness: 0.3 });
  const fuseMat = new THREE.MeshStandardMaterial({ color: '#D6C3A5', roughness: 0.9 });

  const offsets: [number, number][] = [
    [-0.1, -0.06],
    [0.1, -0.06],
    [0, 0.09],
  ];
  for (const [ox, oz] of offsets) {
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.68, 14), redMat);
    stick.position.set(ox, 0, oz);
    stick.castShadow = true;
    group.add(stick);
  }
  for (const by of [-0.18, 0.18]) {
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.06, 0.34), bandMat);
    band.position.set(0, by, 0.015);
    band.castShadow = true;
    group.add(band);
  }
  const fuse = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.24, 8), fuseMat);
  fuse.position.set(0, 0.44, 0.02);
  fuse.rotation.z = 0.28;
  group.add(fuse);

  const spark = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 10), tipMat);
  spark.position.set(-0.04, 0.56, 0.02);
  group.add(spark);

  return group;
}

export function createMiniDynamiteMesh3D(scale = 1): THREE.Group {
  const group = new THREE.Group();
  const baseMat = new THREE.MeshStandardMaterial({ color: '#1E293B', roughness: 0.45, metalness: 0.45 });
  const bodyMat = new THREE.MeshStandardMaterial({ color: '#F97316', roughness: 0.36, metalness: 0.1 });
  const stripeMat = new THREE.MeshStandardMaterial({ color: '#DC2626', roughness: 0.38, metalness: 0.08 });
  const ringMat = new THREE.MeshStandardMaterial({ color: '#FACC15', roughness: 0.3, metalness: 0.25 });
  const fuseMat = new THREE.MeshStandardMaterial({ color: '#D6C3A5', roughness: 0.9 });
  const sparkMat = new THREE.MeshBasicMaterial({ color: '#FDE047' });

  // Magnetic clamp pad that attaches directly to the selected block surface
  const clamp = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 0.06, 16), baseMat);
  clamp.position.set(0, 0.03, 0);
  clamp.castShadow = true;
  group.add(clamp);

  const clampRing = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.018, 8, 20), ringMat);
  clampRing.rotation.x = Math.PI / 2;
  clampRing.position.set(0, 0.055, 0);
  group.add(clampRing);

  // Compact twin-cap mini charge cylinder
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.105, 0.32, 14), stripeMat);
  stick.position.set(0, 0.21, 0);
  stick.castShadow = true;
  group.add(stick);

  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.112, 0.112, 0.075, 14), bodyMat);
  collar.position.set(0, 0.21, 0);
  group.add(collar);

  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.045, 14), baseMat);
  cap.position.set(0, 0.385, 0);
  group.add(cap);

  // Short curved fuse & animated glowing spark
  const fuse = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.14, 8), fuseMat);
  fuse.position.set(0.02, 0.46, 0);
  fuse.rotation.z = -0.32;
  group.add(fuse);

  const spark = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 10), sparkMat);
  spark.position.set(0.055, 0.53, 0);
  spark.userData.isSpark = true;
  group.add(spark);

  group.scale.setScalar(scale);
  return group;
}

export function createCannonBodyForElement(
  shapeId: ShapeId,
  materialId: MaterialId,
  position: [number, number, number],
  quaternion: [number, number, number, number],
  cannonMat: CANNON.Material,
  scale?: [number, number, number],
): CANNON.Body {
  const def = ELEMENT_MAP[shapeId] ?? ELEMENT_MAP.cube;
  const matDef = MATERIAL_3D_MAP[materialId] ?? MATERIAL_3D_MAP.wood;
  const sx = scale?.[0] ?? 1;
  const sy = scale?.[1] ?? 1;
  const sz = scale?.[2] ?? 1;
  const w = def.size[0] * sx;
  const h = def.size[1] * sy;
  const d = def.size[2] * sz;
  const volume = Math.max(0.03, w * h * d);
  const mass = Number((volume * matDef.massMultiplier * 4.5).toFixed(2));

  let shape: CANNON.Shape;
  if (def.kind === 'cylinder') {
    if (shapeId === 'round_log') {
      shape = new CANNON.Box(new CANNON.Vec3(w / 2, h / 2, d / 2));
    } else {
      shape = new CANNON.Cylinder(w / 2, w / 2, h, 10);
    }
  } else if (def.kind === 'cone') {
    shape = new CANNON.Cylinder(Math.min(0.06, w * 0.12), w / 2, h, 10);
  } else {
    shape = new CANNON.Box(new CANNON.Vec3(w / 2, h / 2, d / 2));
  }

  const body = new CANNON.Body({
    mass,
    material: cannonMat,
    position: new CANNON.Vec3(...position),
    quaternion: new CANNON.Quaternion(...quaternion),
    linearDamping: 0.22,
    angularDamping: 0.45,
    allowSleep: true,
    sleepSpeedLimit: 0.22,
    sleepTimeLimit: 0.45,
  });
  body.addShape(shape);
  return body;
}
