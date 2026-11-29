import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

interface MenuScene3DProps {
  quality?: 'high' | 'balanced';
}

function createBrickTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#D95B4D';
  ctx.fillRect(0, 0, 256, 256);

  ctx.fillStyle = 'rgba(245, 232, 208, 0.35)';
  const rowH = 32;
  for (let y = 0; y < 256; y += rowH) {
    ctx.fillRect(0, y, 256, 4);
    const offset = (y / rowH) % 2 === 0 ? 0 : 32;
    for (let x = offset; x < 256; x += 64) {
      ctx.fillRect(x, y, 4, rowH);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createWoodTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#A96D43';
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = 'rgba(84, 46, 20, 0.35)';
  ctx.lineWidth = 3;
  for (let y = 12; y < 256; y += 22) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(85, y + 6, 170, y - 6, 256, y);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(60, 30, 10, 0.25)';
  ctx.fillRect(0, 126, 256, 3);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createMetalTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 256, 256);
  grad.addColorStop(0, '#8A8E9B');
  grad.addColorStop(0.5, '#777B87');
  grad.addColorStop(1, '#616570');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.fillRect(16, 16, 10, 10);
  ctx.fillRect(230, 16, 10, 10);
  ctx.fillRect(16, 230, 10, 10);
  ctx.fillRect(230, 230, 10, 10);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export const MenuScene3D: React.FC<MenuScene3DProps> = ({ quality = 'high' }) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas');
        const gl = probe.getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl && quality === 'high',
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(
      isSoftwareGl || quality === 'balanced'
        ? 1
        : Math.min(window.devicePixelRatio || 1, 2),
    );
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(container.clientWidth, container.clientHeight);
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglFailed(true);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#78C6FA');
    scene.fog = new THREE.Fog('#AEE1FC', 22, 65);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(
      42,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.1,
      120,
    );
    camera.position.set(0.4, 4.4, 15.6);
    camera.lookAt(0, 3.1, 0);

    // Three-point + Hemisphere Outdoor Lighting
    const hemiLight = new THREE.HemisphereLight('#D8F3FF', '#4D8C3B', 0.85);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight('#FFF3D6', 1.85);
    sunLight.position.set(11, 16, 10);
    sunLight.castShadow = !isSoftwareGl;
    sunLight.shadow.mapSize.width = 1024;
    sunLight.shadow.mapSize.height = 1024;
    sunLight.shadow.camera.near = 2;
    sunLight.shadow.camera.far = 42;
    sunLight.shadow.camera.left = -12;
    sunLight.shadow.camera.right = 12;
    sunLight.shadow.camera.top = 12;
    sunLight.shadow.camera.bottom = -4;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.02;
    scene.add(sunLight);

    const rimLight = new THREE.DirectionalLight('#93E2FF', 0.55);
    rimLight.position.set(-10, 8, -9);
    scene.add(rimLight);

    // Procedural Materials
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const brickTex = createBrickTexture();
    brickTex.anisotropy = maxAniso;
    const woodTex = createWoodTexture();
    woodTex.anisotropy = maxAniso;
    const metalTex = createMetalTexture();
    metalTex.anisotropy = maxAniso;

    const brickMat = new THREE.MeshStandardMaterial({
      map: brickTex,
      roughness: 0.78,
      metalness: 0.04,
    });
    const woodMat = new THREE.MeshStandardMaterial({
      map: woodTex,
      roughness: 0.68,
      metalness: 0.05,
    });
    const metalMat = new THREE.MeshStandardMaterial({
      map: metalTex,
      color: '#777B87',
      roughness: 0.28,
      metalness: 0.82,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#BAE6FD',
      roughness: 0.1,
      metalness: 0.05,
      transparent: true,
      opacity: 0.78,
      clearcoat: 1.0,
    });
    const grassMat = new THREE.MeshStandardMaterial({
      color: '#5BBF4A',
      roughness: 0.88,
      metalness: 0.0,
    });
    const distantHillMat = new THREE.MeshStandardMaterial({
      color: '#46A246',
      roughness: 0.92,
      metalness: 0.0,
    });
    const dirtPadMat = new THREE.MeshStandardMaterial({
      color: '#D4B084',
      roughness: 0.9,
      metalness: 0.0,
    });
    const accentOrangeMat = new THREE.MeshStandardMaterial({
      color: '#FFB83D',
      roughness: 0.38,
      metalness: 0.15,
    });
    const accentTurquoiseMat = new THREE.MeshStandardMaterial({
      color: '#48C9D8',
      roughness: 0.35,
      metalness: 0.15,
    });
    const accentPurpleMat = new THREE.MeshStandardMaterial({
      color: '#7548E8',
      roughness: 0.4,
      metalness: 0.12,
    });
    const cloudMat = new THREE.MeshStandardMaterial({
      color: '#FFFFFF',
      roughness: 0.95,
      metalness: 0,
    });

    const disposables: { dispose: () => void }[] = [
      brickTex,
      woodTex,
      metalTex,
      brickMat,
      woodMat,
      metalMat,
      glassMat,
      grassMat,
      distantHillMat,
      dirtPadMat,
      accentOrangeMat,
      accentTurquoiseMat,
      accentPurpleMat,
      cloudMat,
      envTex,
    ];

    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      disposables.push(g);
      return g;
    };

    // Ground & Rolling Natural Green Hills
    const groundPlane = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(110, 80)), grassMat);
    groundPlane.rotation.x = -Math.PI / 2;
    groundPlane.position.set(0, -0.02, -8);
    groundPlane.receiveShadow = true;
    scene.add(groundPlane);

    const hillConfigs = [
      { x: -12, y: -1.6, z: -12, rx: 11, ry: 4.5, rz: 8, mat: distantHillMat },
      { x: 11, y: -1.4, z: -13, rx: 12, ry: 5.0, rz: 9, mat: distantHillMat },
      { x: 0, y: -2.2, z: -18, rx: 18, ry: 5.8, rz: 10, mat: distantHillMat },
      { x: -7.5, y: -1.1, z: -4.5, rx: 6.5, ry: 2.2, rz: 5, mat: grassMat },
      { x: 8.0, y: -1.0, z: -5.0, rx: 7.0, ry: 2.4, rz: 5.5, mat: grassMat },
    ];
    for (const h of hillConfigs) {
      const hill = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(1, 24, 16)), h.mat);
      hill.scale.set(h.rx, h.ry, h.rz);
      hill.position.set(h.x, h.y, h.z);
      hill.receiveShadow = true;
      scene.add(hill);
    }

    // Construction Site Pad
    const sitePad = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(4.6, 5.0, 0.3, 32)),
      dirtPadMat,
    );
    sitePad.position.set(0, 0.14, 0);
    sitePad.receiveShadow = true;
    scene.add(sitePad);

    // Warning stripes curb posts around construction site
    for (let i = -3; i <= 3; i += 2) {
      const post = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.08, 0.09, 0.55, 10)),
        i % 4 === 0 ? accentOrangeMat : metalMat,
      );
      post.position.set(i * 1.15, 0.52, 3.6);
      post.castShadow = true;
      scene.add(post);
    }

    // Central Hero Quirky Tower (Composite Group, grounded at y=0.29)
    const heroTower = new THREE.Group();
    heroTower.position.set(0, 0.29, 0);
    scene.add(heroTower);

    // Lower solid base (stationary slight anchor)
    const basePlinth = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(3.2, 0.55, 2.4)),
      metalMat,
    );
    basePlinth.position.set(0, 0.275, 0);
    basePlinth.castShadow = true;
    basePlinth.receiveShadow = true;
    heroTower.add(basePlinth);

    // Wobbling Upper Tower Pivot
    const towerUpper = new THREE.Group();
    towerUpper.position.set(0, 0.55, 0);
    heroTower.add(towerUpper);

    // Floor 1: Brick Left Pillar + Wood Right Pillar + Arch Beam
    const leftBrickWall = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.05, 1.55, 1.55)),
      brickMat,
    );
    leftBrickWall.position.set(-0.75, 0.775, 0);
    leftBrickWall.castShadow = true;
    leftBrickWall.receiveShadow = true;
    towerUpper.add(leftBrickWall);

    const rightWoodWall = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.95, 1.55, 1.45)),
      woodMat,
    );
    rightWoodWall.position.set(0.75, 0.775, 0);
    rightWoodWall.castShadow = true;
    rightWoodWall.receiveShadow = true;
    towerUpper.add(rightWoodWall);

    const doorFrame = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.65, 1.05, 0.2)),
      woodMat,
    );
    doorFrame.position.set(0, 0.525, 0.52);
    doorFrame.castShadow = true;
    towerUpper.add(doorFrame);

    // Floor 1 Slab
    const slab1 = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(3.1, 0.28, 1.8)),
      woodMat,
    );
    slab1.position.set(0.08, 1.69, 0);
    slab1.rotation.z = -0.025;
    slab1.castShadow = true;
    slab1.receiveShadow = true;
    towerUpper.add(slab1);

    // Floor 2: Crooked Wood + Glass Window + Metal Truss
    const floor2Body = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(2.2, 1.35, 1.4)),
      brickMat,
    );
    floor2Body.position.set(-0.12, 2.5, 0);
    floor2Body.rotation.z = 0.03;
    floor2Body.castShadow = true;
    floor2Body.receiveShadow = true;
    towerUpper.add(floor2Body);

    const floor2Window = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.75, 0.72, 1.48)),
      glassMat,
    );
    floor2Window.position.set(-0.1, 2.52, 0);
    towerUpper.add(floor2Window);

    const balconyDeck = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.1, 0.16, 1.3)),
      metalMat,
    );
    balconyDeck.position.set(1.35, 2.18, 0.08);
    balconyDeck.rotation.z = 0.06;
    balconyDeck.castShadow = true;
    towerUpper.add(balconyDeck);

    // Metal Pipe Column supporting balcony
    const pipeCol = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.11, 0.11, 1.35, 14)),
      metalMat,
    );
    pipeCol.position.set(1.45, 2.86, 0.4);
    pipeCol.castShadow = true;
    towerUpper.add(pipeCol);

    // Floor 3: Quirky Penthouse & Pitched Roof + Crooked Chimney
    const penthouse = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.5, 1.05, 1.2)),
      woodMat,
    );
    penthouse.position.set(0.15, 3.68, 0);
    penthouse.rotation.z = -0.045;
    penthouse.castShadow = true;
    towerUpper.add(penthouse);

    const roof = new THREE.Mesh(
      trackGeo(new THREE.ConeGeometry(1.35, 1.15, 4)),
      brickMat,
    );
    roof.position.set(0.18, 4.72, 0);
    roof.rotation.y = Math.PI / 4;
    roof.rotation.z = -0.05;
    roof.castShadow = true;
    towerUpper.add(roof);

    const chimney = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.32, 0.72, 0.32)),
      metalMat,
    );
    chimney.position.set(-0.42, 4.75, -0.15);
    chimney.rotation.z = 0.12;
    chimney.castShadow = true;
    towerUpper.add(chimney);

    // Secondary Side Towers & Crane for scene depth
    const leftTower = new THREE.Group();
    leftTower.position.set(-6.2, 0.0, -4.5);
    const ltBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.8, 2.4, 1.6)), brickMat);
    ltBase.position.y = 1.2;
    ltBase.castShadow = true;
    const ltTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.3, 1.4, 1.2)), woodMat);
    ltTop.position.set(0.1, 3.1, 0);
    ltTop.rotation.z = -0.04;
    ltTop.castShadow = true;
    const ltRoof = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(1.1, 1.0, 4)), metalMat);
    ltRoof.position.set(0.1, 4.3, 0);
    ltRoof.rotation.y = Math.PI / 4;
    leftTower.add(ltBase, ltTop, ltRoof);
    scene.add(leftTower);

    const rightTower = new THREE.Group();
    rightTower.position.set(6.4, 0.0, -4.8);
    const rtBase = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.85, 1.0, 2.6, 12)), metalMat);
    rtBase.position.y = 1.3;
    rtBase.castShadow = true;
    const rtMid = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.7, 0.3, 1.5)), woodMat);
    rtMid.position.y = 2.75;
    const rtTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.1, 1.2, 1.1)), brickMat);
    rtTop.position.y = 3.5;
    rtTop.rotation.z = 0.05;
    rightTower.add(rtBase, rtMid, rtTop);
    scene.add(rightTower);

    // Floating Platforms
    const floatPlatforms: { group: THREE.Group; baseY: number; phase: number }[] = [];
    const platConfigs = [
      { x: -4.2, y: 3.4, z: -0.6, phase: 0 },
      { x: 4.5, y: 4.1, z: -1.1, phase: 2.1 },
    ];
    for (const pc of platConfigs) {
      const pg = new THREE.Group();
      pg.position.set(pc.x, pc.y, pc.z);
      const deck = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.85, 0.28, 1.15)), woodMat);
      deck.castShadow = true;
      const glow = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(1.55, 0.14, 0.9)),
        accentTurquoiseMat,
      );
      glow.position.y = -0.18;
      pg.add(deck, glow);
      scene.add(pg);
      floatPlatforms.push({ group: pg, baseY: pc.y, phase: pc.phase });
    }

    // Animated Geometric Shapes around the Tower
    const spinningCube = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.9, 0.9, 0.9)),
      accentOrangeMat,
    );
    spinningCube.position.set(-4.2, 4.35, -0.6);
    spinningCube.castShadow = true;
    scene.add(spinningCube);

    const floatingCone = new THREE.Mesh(
      trackGeo(new THREE.ConeGeometry(0.55, 1.1, 16)),
      accentPurpleMat,
    );
    floatingCone.position.set(4.5, 4.95, -1.1);
    floatingCone.castShadow = true;
    scene.add(floatingCone);

    const floatingCyl = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.42, 0.42, 1.15, 18)),
      accentTurquoiseMat,
    );
    floatingCyl.position.set(-3.1, 1.85, 1.4);
    floatingCyl.rotation.z = 0.38;
    floatingCyl.castShadow = true;
    scene.add(floatingCyl);

    const floatingTri = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.58, 0.58, 0.72, 3)),
      woodMat,
    );
    floatingTri.position.set(3.2, 2.3, 1.5);
    floatingTri.castShadow = true;
    scene.add(floatingTri);

    // Bouncing & Rolling Ball on ground
    const rollingBall = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.5, 24, 24)),
      accentOrangeMat,
    );
    rollingBall.position.set(-2.5, 0.79, 2.4);
    rollingBall.castShadow = true;
    scene.add(rollingBall);

    // Falling Brick causing gentle tower wobble
    const fallingBrick = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.7, 0.36, 0.4)),
      brickMat,
    );
    fallingBrick.castShadow = true;
    scene.add(fallingBrick);

    // Drifting Fluffy 3D Clouds
    const clouds: { group: THREE.Group; speed: number; baseX: number }[] = [];
    const cloudSpots = [
      { x: -9, y: 8.2, z: -10, s: 1.1, speed: 0.32 },
      { x: 2, y: 9.4, z: -14, s: 1.4, speed: 0.22 },
      { x: 10, y: 7.6, z: -9, s: 0.95, speed: 0.38 },
    ];
    for (const cs of cloudSpots) {
      const cg = new THREE.Group();
      const c1 = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.9, 12, 12)), cloudMat);
      const c2 = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.7, 12, 12)), cloudMat);
      c2.position.set(0.85, -0.15, 0);
      const c3 = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.65, 12, 12)), cloudMat);
      c3.position.set(-0.8, -0.2, 0);
      cg.add(c1, c2, c3);
      cg.scale.setScalar(cs.s);
      cg.position.set(cs.x, cs.y, cs.z);
      scene.add(cg);
      clouds.push({ group: cg, speed: cs.speed, baseX: cs.x });
    }

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Mouse Parallax State
    const pointer = { x: 0, y: 0 };
    const onPointerMove = (e: PointerEvent) => {
      pointer.x = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      pointer.y = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
    };
    window.addEventListener('pointermove', onPointerMove);

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth;
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    // Animation State
    const clock = new THREE.Clock();
    let brickCycle = 0;
    let wobbleAmp = 0.018;
    let wobbleTime = 0;
    let frameId = 0;
    let disposed = false;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext | null;
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 50);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const tick = () => {
      if (disposed) return;
      const delta = Math.min(0.1, clock.getDelta());
      const elapsed = clock.getElapsedTime();

      // 1. Subtle camera parallax with smooth damping
      const targetCamX = 0.4 + pointer.x * 0.65;
      const targetCamY = 4.4 - pointer.y * 0.35;
      camera.position.x = THREE.MathUtils.damp(camera.position.x, targetCamX, 3.2, delta);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, targetCamY, 3.2, delta);
      camera.lookAt(0, 3.0, 0);

      // 2. Spinning cube & floating shapes
      spinningCube.rotation.x += delta * 0.7;
      spinningCube.rotation.y += delta * 1.1;
      spinningCube.position.y = 4.35 + Math.sin(elapsed * 2.1) * 0.22;

      floatingCone.rotation.y += delta * 0.9;
      floatingCone.position.y = 4.95 + Math.sin(elapsed * 1.8 + 1.2) * 0.25;

      floatingCyl.rotation.x += delta * 0.45;
      floatingCyl.position.y = 1.85 + Math.sin(elapsed * 1.7 + 2.4) * 0.18;

      floatingTri.rotation.y -= delta * 0.65;
      floatingTri.position.y = 2.3 + Math.sin(elapsed * 2.0 + 0.7) * 0.2;

      for (const fp of floatPlatforms) {
        fp.group.position.y = fp.baseY + Math.sin(elapsed * 1.5 + fp.phase) * 0.2;
      }

      // 3. Rolling & bouncing ball across the foreground ground
      const ballX = Math.sin(elapsed * 0.65) * 3.1;
      const bounce = Math.abs(Math.sin(elapsed * 2.6)) * 0.55;
      rollingBall.position.x = ballX;
      rollingBall.position.y = 0.79 + bounce;
      rollingBall.rotation.z = -ballX * 1.6;

      // 4. Falling brick loop & tower wobble impact
      brickCycle = (brickCycle + delta * 0.28) % 1;
      if (brickCycle < 0.32) {
        const t = brickCycle / 0.32;
        fallingBrick.position.set(1.25, 8.2 - t * t * 5.2, 0.25);
        fallingBrick.rotation.set(t * 1.4, t * 0.8, t * 2.2);
        fallingBrick.visible = true;
      } else if (brickCycle < 0.58) {
        const t = (brickCycle - 0.32) / 0.26;
        if (t < 0.08) {
          wobbleAmp = 0.048;
          wobbleTime = 0;
        }
        fallingBrick.position.set(
          1.25 + t * 2.1,
          3.0 + Math.sin(t * Math.PI) * 0.95 - t * 2.5,
          0.25 + t * 1.1,
        );
        fallingBrick.rotation.z += delta * 5.2;
      } else {
        fallingBrick.visible = false;
      }

      wobbleTime += delta;
      wobbleAmp = THREE.MathUtils.damp(wobbleAmp, 0.012, 1.4, delta);
      towerUpper.rotation.z = Math.sin(elapsed * 3.6 + wobbleTime) * wobbleAmp;

      // 5. Drifting clouds
      for (const cl of clouds) {
        cl.group.position.x += cl.speed * delta;
        if (cl.group.position.x > 19) cl.group.position.x = -19;
      }

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      for (const d of disposables) d.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [quality]);

  if (webglFailed) {
    return (
      <div
        className="fixed inset-0 -z-10"
        style={{
          background:
            'linear-gradient(180deg, #6EC1FA 0%, #B4E2FC 62%, #5BBF4A 62.5%, #46A246 100%)',
        }}
      />
    );
  }

  return (
    <div
      ref={mountRef}
      className="fixed inset-0 z-0 pointer-events-none overflow-hidden"
      aria-hidden="true"
    />
  );
};
