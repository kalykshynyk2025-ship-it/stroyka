import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  ArrowLeft,
  Building2,
  Compass,
  Crown,
  Eye,
  Heart,
  Hammer,
  Shield,
  ThumbsUp,
  Trophy,
  Users,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { CITY_MILESTONES } from '../../shared/catalog.ts';
import type { CityState, PlayerProfile, TeamData } from '../../shared/types.ts';
import {
  createElementMesh3D,
  createMaterialBank,
  type MaterialBank,
} from '../utils/blocks3d.ts';

interface CityMap3DProps {
  city: CityState;
  player: PlayerProfile;
  myTeamId: string | null;
  onVisitTeam: (teamId: string) => void;
  onLikeTeam: (teamId: string) => void;
  onVoteTeam: (teamId: string) => void;
  onSetTargetHouses: (target: number) => void;
  onOpenTeams: () => void;
  onOpenLeaderboard: () => void;
  onBackToMenu: () => void;
}

function getPlotWorldCenter(plotIndex: number): [number, number] {
  const cols = 4;
  const spacingX = 14;
  const spacingZ = 13;
  const col = plotIndex % cols;
  const row = Math.floor(plotIndex / cols);
  const px = (col - 1.5) * spacingX;
  const pz = (row - 0.5) * spacingZ;
  const worldX = px + (px >= 0 ? 3 : -3);
  const worldZ = pz + (pz >= 0 ? 4 : -4);
  return [worldX, worldZ];
}

function buildVisualPlotAssignments(teams: TeamData[]): Map<string, number> {
  const used = new Set<number>();
  const map = new Map<string, number>();
  const ordered = [...teams].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  for (const t of ordered) {
    let slot = Number.isFinite(t.plotIndex) && t.plotIndex >= 0 ? Math.floor(t.plotIndex) : 0;
    while (used.has(slot)) slot += 1;
    used.add(slot);
    map.set(t.id, slot);
  }
  return map;
}

function createPlotLabelSprite(
  title: string,
  subtitle: string,
  accentColor: string,
  completed: boolean,
): { sprite: THREE.Sprite; texture: THREE.CanvasTexture; material: THREE.SpriteMaterial } {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Rounded card background
  const r = 28;
  ctx.fillStyle = 'rgba(245, 232, 208, 0.96)';
  ctx.beginPath();
  ctx.moveTo(r, 8);
  ctx.lineTo(504 - r, 8);
  ctx.quadraticCurveTo(504, 8, 504, 8 + r);
  ctx.lineTo(504, 152 - r);
  ctx.quadraticCurveTo(504, 152, 504 - r, 152);
  ctx.lineTo(r, 152);
  ctx.quadraticCurveTo(8, 152, 8, 152 - r);
  ctx.lineTo(8, 8 + r);
  ctx.quadraticCurveTo(8, 8, r, 8);
  ctx.closePath();
  ctx.fill();

  ctx.lineWidth = 6;
  ctx.strokeStyle = completed ? '#68D33B' : '#FFFFFF';
  ctx.stroke();

  // Team color dot
  ctx.fillStyle = accentColor;
  ctx.beginPath();
  ctx.arc(46, 56, 16, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#FFFFFF';
  ctx.stroke();

  // Title
  ctx.fillStyle = '#2E1065';
  ctx.font = 'bold 34px sans-serif';
  ctx.textBaseline = 'middle';
  const trimmedTitle = title.length > 20 ? `${title.slice(0, 19)}…` : title;
  ctx.fillText(trimmedTitle, 76, 56);

  // Subtitle
  ctx.fillStyle = completed ? '#15803D' : '#5B21B6';
  ctx.font = 'bold 24px sans-serif';
  ctx.fillText(subtitle, 34, 112);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(6.4, 2.0, 1);
  return { sprite, texture, material };
}

export const CityMap3D: React.FC<CityMap3DProps> = ({
  city,
  player,
  myTeamId,
  onVisitTeam,
  onLikeTeam,
  onVoteTeam,
  onSetTargetHouses,
  onOpenTeams,
  onOpenLeaderboard,
  onBackToMenu,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);
  const [sceneReadyTick, setSceneReadyTick] = useState(0);
  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(
    myTeamId ?? city.teams[0]?.id ?? null,
  );
  const cameraGoalRef = useRef<{
    pos: THREE.Vector3;
    target: THREE.Vector3;
    active: boolean;
  }>({
    pos: new THREE.Vector3(0, 26, 36),
    target: new THREE.Vector3(0, 1, 0),
    active: false,
  });
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const plotsGroupRef = useRef<THREE.Group | null>(null);
  const bankRef = useRef<MaterialBank | null>(null);
  const clickablePlotsRef = useRef<THREE.Object3D[]>([]);
  const disposablePlotResourcesRef = useRef<Array<{ dispose: () => void }>>([]);

  const visualSlotByTeamId = useMemo(
    () => buildVisualPlotAssignments(city.teams),
    [city.teams],
  );

  const selectedTeam: TeamData | undefined =
    city.teams.find((t) => t.id === selectedTeamId) ?? city.teams[0];

  const getVisualSlot = (team: TeamData) =>
    visualSlotByTeamId.get(team.id) ?? team.plotIndex;

  const focusOnTeam = (team: TeamData | undefined) => {
    if (!team) return;
    const [wx, wz] = getPlotWorldCenter(getVisualSlot(team));
    const maxY = team.blocks.reduce(
      (acc, b) => (b.onPlot ? Math.max(acc, b.position[1]) : acc),
      1.2,
    );
    cameraGoalRef.current = {
      target: new THREE.Vector3(wx, Math.min(4.5, maxY * 0.5 + 0.8), wz),
      pos: new THREE.Vector3(wx + 9.5, 9.2 + Math.min(4, maxY * 0.4), wz + 12.5),
      active: true,
    };
  };

  const resetCityOverview = () => {
    if (city.teams.length === 0) {
      cameraGoalRef.current = {
        pos: new THREE.Vector3(0, 26, 36),
        target: new THREE.Vector3(0, 1, 0),
        active: true,
      };
      return;
    }
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const t of city.teams) {
      const [wx, wz] = getPlotWorldCenter(getVisualSlot(t));
      minX = Math.min(minX, wx);
      maxX = Math.max(maxX, wx);
      minZ = Math.min(minZ, wz);
      maxZ = Math.max(maxZ, wz);
    }
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    const span = Math.max(24, maxX - minX + 18, maxZ - minZ + 18);
    cameraGoalRef.current = {
      target: new THREE.Vector3(cx, 1.0, cz),
      pos: new THREE.Vector3(cx, Math.min(48, span * 0.65), cz + Math.min(62, span * 0.85)),
      active: true,
    };
  };

  const zoomCamera = (factor: number) => {
    const cam = cameraRef.current;
    const ctrls = controlsRef.current;
    if (!cam || !ctrls) return;
    const target = ctrls.target.clone();
    const offset = cam.position.clone().sub(target);
    const nextLen = THREE.MathUtils.clamp(offset.length() * factor, 10, 95);
    offset.setLength(nextLen);
    cameraGoalRef.current = {
      target,
      pos: target.clone().add(offset),
      active: true,
    };
  };

  useEffect(() => {
    if (selectedTeam) {
      focusOnTeam(selectedTeam);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTeam?.id]);

  const completedHousesCount = city.teams.filter(
    (t) => t.completedHouse || t.blocks.filter((b) => b.onPlot).length >= 5,
  ).length;
  const progressPct = Math.min(
    100,
    Math.round((completedHousesCount / Math.max(1, city.targetHouses)) * 100),
  );
  const currentMilestone =
    [...CITY_MILESTONES].reverse().find((m) => completedHousesCount >= m.houses) ??
    { houses: city.targetHouses, label: 'Растущий квартал' };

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
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2),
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
    scene.background = new THREE.Color('#7CC8FA');
    scene.fog = new THREE.Fog('#B3E3FD', 45, 130);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(
      46,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.2,
      220,
    );
    camera.position.set(0, 26, 36);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.enablePan = true;
    controls.screenSpacePanning = false;
    controls.panSpeed = 0.9;
    controls.maxPolarAngle = Math.PI / 2 - 0.08;
    controls.minDistance = 10;
    controls.maxDistance = 95;
    controls.target.set(0, 1, 0);
    cameraRef.current = camera;
    controlsRef.current = controls;

    // Lighting
    scene.add(new THREE.HemisphereLight('#E0F4FF', '#4D8E3E', 0.88));
    const sun = new THREE.DirectionalLight('#FFF3D6', 1.75);
    sun.position.set(24, 38, 26);
    sun.castShadow = !isSoftwareGl;
    sun.shadow.mapSize.width = 1024;
    sun.shadow.mapSize.height = 1024;
    sun.shadow.camera.near = 4;
    sun.shadow.camera.far = 95;
    sun.shadow.camera.left = -35;
    sun.shadow.camera.right = 35;
    sun.shadow.camera.top = 35;
    sun.shadow.camera.bottom = -35;
    scene.add(sun);

    const bank = createMaterialBank(renderer.capabilities.getMaxAnisotropy());

    // Grass City Ground & Roads
    const grass = new THREE.Mesh(
      new THREE.PlaneGeometry(200, 200),
      new THREE.MeshStandardMaterial({ color: '#58BA48', roughness: 0.9 }),
    );
    grass.rotation.x = -Math.PI / 2;
    grass.receiveShadow = true;
    scene.add(grass);

    const roadMat = new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.85 });
    const stripeMat = new THREE.MeshStandardMaterial({ color: '#F5E8D0', roughness: 0.7 });

    // Horizontal & Vertical City Avenues
    const mainRoadX = new THREE.Mesh(new THREE.BoxGeometry(72, 0.06, 4.2), roadMat);
    mainRoadX.position.set(0, 0.03, 0);
    mainRoadX.receiveShadow = true;
    scene.add(mainRoadX);

    const mainRoadZ = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.06, 56), roadMat);
    mainRoadZ.position.set(0, 0.03, 0);
    mainRoadZ.receiveShadow = true;
    scene.add(mainRoadZ);

    // Central Plaza Monument
    const plaza = new THREE.Mesh(
      new THREE.CylinderGeometry(4.4, 4.8, 0.22, 24),
      new THREE.MeshStandardMaterial({ color: '#F5E8D0', roughness: 0.7 }),
    );
    plaza.position.set(0, 0.11, 0);
    plaza.receiveShadow = true;
    scene.add(plaza);

    const monument = new THREE.Mesh(
      new THREE.OctahedronGeometry(1.1, 0),
      new THREE.MeshStandardMaterial({ color: '#7548E8', roughness: 0.3, metalness: 0.4 }),
    );
    monument.position.set(0, 1.9, 0);
    monument.castShadow = true;
    scene.add(monument);

    // Park Trees around perimeter
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#A96D43', roughness: 0.8 });
    const leafMat = new THREE.MeshStandardMaterial({ color: '#2F8F3D', roughness: 0.85 });
    const treeCoords = [
      [-26, -12],
      [26, -12],
      [-26, 12],
      [26, 12],
      [-12, -20],
      [12, -20],
      [-12, 20],
      [12, 20],
    ];
    for (const [tx, tz] of treeCoords) {
      const tg = new THREE.Group();
      tg.position.set(tx, 0, tz);
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.36, 1.8, 8), trunkMat);
      trunk.position.y = 0.9;
      trunk.castShadow = true;
      const crown = new THREE.Mesh(new THREE.ConeGeometry(1.4, 2.8, 10), leafMat);
      crown.position.y = 2.7;
      crown.castShadow = true;
      tg.add(trunk, crown);
      scene.add(tg);
    }

    // Dynamic Team Plots Group (updated in separate effect without resetting camera/WebGL!)
    const plotsGroup = new THREE.Group();
    scene.add(plotsGroup);
    plotsGroupRef.current = plotsGroup;
    bankRef.current = bank;
    setSceneReadyTick((t) => t + 1);

    // Raycast click to select team plot in 3D
    const raycaster = new THREE.Raycaster();
    const mouse = new THREE.Vector2();
    let downPos = { x: 0, y: 0 };

    const onPointerDown = (e: PointerEvent) => {
      downPos = { x: e.clientX, y: e.clientY };
    };
    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(mouse, camera);
      const hits = raycaster.intersectObjects(clickablePlotsRef.current, true);
      if (hits.length > 0) {
        let obj: THREE.Object3D | null = hits[0].object;
        while (obj && !obj.userData.teamId) obj = obj.parent;
        if (obj?.userData.teamId) {
          setSelectedTeamId(obj.userData.teamId);
        }
      }
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    if (!isSoftwareGl) renderer.compile(scene, camera);

    const onResize = () => {
      if (!container) return;
      camera.aspect = container.clientWidth / Math.max(1, container.clientHeight);
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
    };
    window.addEventListener('resize', onResize);

    let frameId = 0;
    let disposed = false;
    const clock = new THREE.Clock();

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

    const onControlsStart = () => {
      cameraGoalRef.current.active = false;
    };
    controls.addEventListener('start', onControlsStart);

    const tick = () => {
      if (disposed) return;
      const dt = Math.min(0.05, clock.getDelta());
      monument.rotation.y += dt * 0.7;

      const goal = cameraGoalRef.current;
      if (goal.active) {
        const alpha = 1 - Math.exp(-dt * 5.2);
        camera.position.lerp(goal.pos, alpha);
        controls.target.lerp(goal.target, alpha);
        if (
          camera.position.distanceToSquared(goal.pos) < 0.04 &&
          controls.target.distanceToSquared(goal.target) < 0.02
        ) {
          goal.active = false;
        }
      }

      controls.update();
      renderer.render(scene, camera);

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      controls.removeEventListener('start', onControlsStart);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      controls.dispose();
      for (const r of disposablePlotResourcesRef.current) r.dispose();
      disposablePlotResourcesRef.current = [];
      clickablePlotsRef.current = [];
      plotsGroupRef.current = null;
      bankRef.current = null;
      cameraRef.current = null;
      controlsRef.current = null;
      bank.dispose();
      envTex.dispose();
      stripeMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Incrementally rebuild ONLY team plots & houses when Firestore teams/blocks change (keeps camera intact!)
  useEffect(() => {
    const plotsGroup = plotsGroupRef.current;
    const bank = bankRef.current;
    if (!plotsGroup || !bank) return;

    while (plotsGroup.children.length > 0) {
      plotsGroup.remove(plotsGroup.children[0]);
    }
    for (const r of disposablePlotResourcesRef.current) r.dispose();
    disposablePlotResourcesRef.current = [];
    const nextClickable: THREE.Object3D[] = [];
    const disposables: Array<{ dispose: () => void }> = [];

    const teamByVisualSlot = new Map<number, TeamData>();
    let maxAssignedSlot = -1;
    for (const t of city.teams) {
      const slot = visualSlotByTeamId.get(t.id) ?? t.plotIndex;
      teamByVisualSlot.set(slot, t);
      if (slot > maxAssignedSlot) maxAssignedSlot = slot;
    }

    const totalPlotsToShow = Math.max(8, maxAssignedSlot + 3, city.teams.length + 2);
    const padGeo = new THREE.BoxGeometry(9.4, 0.3, 7.4);
    const borderGeo = new THREE.BoxGeometry(9.8, 0.14, 7.8);
    disposables.push(padGeo, borderGeo);

    for (let idx = 0; idx < totalPlotsToShow; idx++) {
      const [worldX, worldZ] = getPlotWorldCenter(idx);
      const team = teamByVisualSlot.get(idx);
      const plotGroup = new THREE.Group();
      plotGroup.position.set(worldX, 0, worldZ);

      const padMat = new THREE.MeshStandardMaterial({
        color: team ? '#E5E0D8' : '#CBD5E1',
        roughness: 0.85,
      });
      disposables.push(padMat);
      const pad = new THREE.Mesh(padGeo, padMat);
      pad.position.y = 0.15;
      pad.receiveShadow = true;
      pad.userData.teamId = team?.id;
      plotGroup.add(pad);
      if (team) nextClickable.push(pad);

      const borderMat = new THREE.MeshStandardMaterial({
        color: team ? team.color : '#94A3B8',
        roughness: 0.5,
      });
      disposables.push(borderMat);
      const border = new THREE.Mesh(borderGeo, borderMat);
      border.position.y = 0.07;
      plotGroup.add(border);

      let highestY = 1.6;
      if (team) {
        const onPlotBlocks = team.blocks.filter((b) => b.onPlot);
        for (const blk of onPlotBlocks) {
          const mesh = createElementMesh3D(
            blk.shapeId,
            blk.materialId,
            bank,
            blk.ownerColor,
            blk.scale,
          );
          mesh.position.set(
            blk.position[0],
            Math.max(0.28, blk.position[1]),
            blk.position[2],
          );
          mesh.quaternion.set(...blk.quaternion);
          mesh.userData.teamId = team.id;
          plotGroup.add(mesh);
          nextClickable.push(mesh);
          highestY = Math.max(highestY, blk.position[1] + 1.4);
        }

        const statusLabel = team.completedHouse
          ? `Дом сдан · ${onPlotBlocks.length} бл.`
          : `Стройка · ${onPlotBlocks.length} бл. · ${team.score} очк.`;
        const label = createPlotLabelSprite(
          team.name,
          statusLabel,
          team.color,
          Boolean(team.completedHouse),
        );
        label.sprite.position.set(0, Math.min(10.5, highestY + 1.4), 0);
        label.sprite.userData.teamId = team.id;
        plotGroup.add(label.sprite);
        nextClickable.push(label.sprite);
        disposables.push(label.texture, label.material);
      }

      plotsGroup.add(plotGroup);
    }

    clickablePlotsRef.current = nextClickable;
    disposablePlotResourcesRef.current = disposables;
  }, [city.teams, visualSlotByTeamId, sceneReadyTick]);

  if (webglFailed) {
    return (
      <div className="min-h-screen w-full bg-gradient-to-b from-[#7CC8FA] to-[#58BA48] flex items-center justify-center p-6">
        <div className="bg-[#F5E8D0] border-4 border-white rounded-3xl p-6 max-w-md w-full text-center shadow-[0_10px_0_#542DC2] space-y-4">
          <h2 className="font-display text-xl font-black text-[#2E1065]">
            3D-карта города недоступна
          </h2>
          <p className="text-sm text-slate-700">
            Ваш браузер не смог инициализировать WebGL для карты города.
          </p>
          <button
            onClick={onBackToMenu}
            className="px-6 py-3 rounded-2xl bg-[#B7F542] text-[#7548E8] font-display font-black text-sm shadow-[0_4px_0_#7EB81B] cursor-pointer"
          >
            Вернуться в меню
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-screen w-screen overflow-hidden select-none">
      {/* Full 3D City Viewport */}
      <div ref={mountRef} className="absolute inset-0 z-0" />

      {/* Top City Progress HUD */}
      <header className="relative z-10 px-3 sm:px-5 pt-3 flex flex-wrap items-center justify-between gap-3 pointer-events-none">
        <div className="flex items-center gap-2 pointer-events-auto">
          <button
            onClick={onBackToMenu}
            className="h-10 px-3 rounded-2xl bg-[#F5E8D0]/[0.94] border-2 border-white text-[#7548E8] font-display font-extrabold text-xs flex items-center gap-1.5 shadow-[0_4px_0_rgba(117,72,232,0.2)] cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Меню</span>
          </button>

          <div className="bg-[#F5E8D0]/[0.94] border-2 border-white rounded-2xl px-3.5 py-2 shadow-[0_4px_0_rgba(117,72,232,0.2)] flex items-center gap-3">
            <Building2 className="w-5 h-5 text-[#7548E8]" />
            <div>
              <div className="font-display text-xs font-black text-[#2E1065] leading-tight">
                Общий город · {currentMilestone.label}
              </div>
              <div className="flex items-center gap-2 mt-0.5">
                <div className="w-24 h-2 bg-white rounded-full overflow-hidden border border-[#7548E8]/20">
                  <div
                    className="h-full bg-[#B7F542]"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <span className="font-mono text-[11px] font-extrabold text-[#7548E8] tabular-nums">
                  {completedHousesCount}/{city.targetHouses} домов
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 pointer-events-auto">
          {/* Configurable City Target */}
          <div className="hidden md:flex items-center gap-1 bg-[#F5E8D0]/[0.94] border-2 border-white rounded-2xl p-1 shadow-[0_4px_0_rgba(117,72,232,0.18)]">
            <span className="text-[11px] font-bold text-slate-600 px-2">Цель:</span>
            {[10, 30, 60, 100].map((t) => (
              <button
                key={t}
                onClick={() => onSetTargetHouses(t)}
                className={`px-2 py-1 rounded-xl font-mono text-[11px] font-extrabold cursor-pointer ${
                  city.targetHouses === t
                    ? 'bg-[#7548E8] text-white'
                    : 'text-[#2E1065] hover:bg-white/70'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 bg-[#F5E8D0]/[0.94] border-2 border-white rounded-2xl p-1 shadow-[0_4px_0_rgba(117,72,232,0.2)]">
            <button
              onClick={() => zoomCamera(0.78)}
              title="Приблизить карту"
              aria-label="Приблизить карту"
              className="h-8 w-8 rounded-xl bg-white/80 hover:bg-white text-[#7548E8] flex items-center justify-center cursor-pointer"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
            <button
              onClick={() => zoomCamera(1.28)}
              title="Отдалить карту"
              aria-label="Отдалить карту"
              className="h-8 w-8 rounded-xl bg-white/80 hover:bg-white text-[#7548E8] flex items-center justify-center cursor-pointer"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
          </div>

          <button
            onClick={resetCityOverview}
            className="h-10 px-3 rounded-2xl bg-[#F5E8D0]/[0.94] border-2 border-white text-[#2E1065] font-display font-extrabold text-xs flex items-center gap-1.5 shadow-[0_4px_0_rgba(117,72,232,0.2)] cursor-pointer"
          >
            <Compass className="w-4 h-4 text-[#7548E8]" />
            <span>Обзор всего города</span>
          </button>

          <button
            onClick={onOpenTeams}
            className="h-10 px-3.5 rounded-2xl bg-[#FFB83D] border-2 border-white text-[#3B1805] font-display font-extrabold text-xs flex items-center gap-1.5 shadow-[0_4px_0_#C97C10] cursor-pointer"
          >
            <Users className="w-4 h-4" />
            <span>Команды ({city.teams.length})</span>
          </button>

          <button
            onClick={onOpenLeaderboard}
            className="h-10 px-3.5 rounded-2xl bg-[#7548E8] border-2 border-white text-white font-display font-extrabold text-xs flex items-center gap-1.5 shadow-[0_4px_0_#4C24B5] cursor-pointer"
          >
            <Trophy className="w-4 h-4 text-[#B7F542]" />
            <span>Рейтинг</span>
          </button>
        </div>
      </header>

      {/* Bottom Selected Plot Inspection Card + Quick Team Switcher */}
      <div className="fixed bottom-4 inset-x-4 z-20 flex flex-col items-center gap-2.5 pointer-events-none">
        {city.teams.length === 0 && (
          <div className="max-w-md w-full bg-[#F5E8D0]/[0.96] border-2 border-white rounded-3xl p-4 text-center shadow-[0_6px_0_rgba(117,72,232,0.22)] pointer-events-auto space-y-2">
            <div className="font-display font-black text-sm text-[#2E1065]">
              Участки города ждут первых строителей!
            </div>
            <button
              onClick={onOpenTeams}
              className="px-4 py-2 rounded-xl bg-[#B7F542] text-[#7548E8] font-display font-black text-xs shadow-[0_3px_0_#7EB81B] cursor-pointer"
            >
              Создать команду и занять участок
            </button>
          </div>
        )}
        {selectedTeam && (() => {
          const captainMember = selectedTeam.members.find(
            (m) => m.id === selectedTeam.captainId || m.role === 'captain',
          );
          const getMemberDotClass = (memberId: string, fallbackOnline: boolean) => {
            const pr = selectedTeam.presence?.find((p) => p.uid === memberId);
            const st = pr?.status ?? (fallbackOnline ? 'in_game' : 'offline');
            if (st === 'in_game') return 'bg-[#22C55E]';
            if (st === 'connecting') return 'bg-amber-400';
            return 'bg-slate-400';
          };
          const onlineCount = selectedTeam.members.filter((m) => {
            const pr = selectedTeam.presence?.find((p) => p.uid === m.id);
            return pr ? pr.status === 'in_game' : m.online;
          }).length;
          return (
            <div className="max-w-2xl w-full bg-[#F5E8D0]/[0.96] border-2 border-white rounded-3xl p-4 shadow-[0_6px_0_rgba(117,72,232,0.22)] space-y-2.5 pointer-events-auto">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className="w-5 h-5 rounded-full shrink-0 border-2 border-white shadow-xs"
                    style={{ backgroundColor: selectedTeam.color }}
                  />
                  <div className="min-w-0">
                    <div className="font-display font-black text-base text-[#2E1065] flex flex-wrap items-center gap-2">
                      <span className="truncate">{selectedTeam.name}</span>
                      {selectedTeam.completedHouse && (
                        <span className="px-2 py-0.5 rounded-full bg-[#B7F542] text-[#2E1065] text-[10px] font-black">
                          Дом сдан
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-semibold text-slate-600 tabular-nums">
                      Участок #{getVisualSlot(selectedTeam) + 1} · Создатель: {selectedTeam.creatorName || captainMember?.name || 'Строитель'} · {selectedTeam.blocks.filter((b) => b.onPlot).length} бл. · {selectedTeam.score} очк. · В сети: {onlineCount}/{selectedTeam.members.length}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => focusOnTeam(selectedTeam)}
                    title="Приблизить камеру к дому"
                    className="px-2.5 py-2 rounded-xl bg-white text-[#7548E8] font-display font-extrabold text-xs flex items-center gap-1 cursor-pointer"
                  >
                    <Compass className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Фокус</span>
                  </button>
                  <button
                    onClick={() => onLikeTeam(selectedTeam.id)}
                    className={`px-3 py-2 rounded-xl font-display font-extrabold text-xs flex items-center gap-1.5 cursor-pointer ${
                      selectedTeam.likes.includes(player.id)
                        ? 'bg-[#D95B4D] text-white'
                        : 'bg-white text-[#D95B4D]'
                    }`}
                  >
                    <Heart className="w-3.5 h-3.5" />
                    <span>{selectedTeam.likes.length}</span>
                  </button>
                  <button
                    onClick={() => onVoteTeam(selectedTeam.id)}
                    className={`px-3 py-2 rounded-xl font-display font-extrabold text-xs flex items-center gap-1.5 cursor-pointer ${
                      selectedTeam.votes.includes(player.id)
                        ? 'bg-[#7548E8] text-white'
                        : 'bg-white text-[#7548E8]'
                    }`}
                  >
                    <ThumbsUp className="w-3.5 h-3.5" />
                    <span>{selectedTeam.votes.length}</span>
                  </button>
                  <button
                    onClick={() => onVisitTeam(selectedTeam.id)}
                    className="px-4 py-2 rounded-xl bg-[#B7F542] hover:bg-[#CAFA66] text-[#7548E8] font-display font-black text-xs shadow-[0_3px_0_#7EB81B] flex items-center gap-1.5 cursor-pointer"
                  >
                    {selectedTeam.id === myTeamId ? (
                      <>
                        <Hammer className="w-3.5 h-3.5" />
                        <span>Строить!</span>
                      </>
                    ) : (
                      <>
                        <Eye className="w-3.5 h-3.5" />
                        <span>Посетить дом</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[#7548E8]/10 text-[11px]">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FFB83D]/30 text-[#7C4700] font-black">
                  {captainMember && (
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${getMemberDotClass(
                        captainMember.id,
                        captainMember.online,
                      )}`}
                    />
                  )}
                  <Crown className="w-3 h-3" />
                  <span>Капитан: {captainMember?.name ?? '—'}</span>
                </span>
                {selectedTeam.members
                  .filter((m) => m.id !== selectedTeam.captainId && m.role !== 'captain')
                  .slice(0, 6)
                  .map((m) => (
                    <span
                      key={m.id}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/80 text-slate-700 font-bold"
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${getMemberDotClass(
                          m.id,
                          m.online,
                        )}`}
                      />
                      {m.role === 'helper' && <Shield className="w-3 h-3 text-[#0E7490]" />}
                      <span>{m.name}</span>
                    </span>
                  ))}
              </div>
            </div>
          );
        })()}

        {/* Quick Team Plots Strip */}
        <div className="max-w-3xl w-full flex items-center gap-2 overflow-x-auto thin-scroll pb-1 pointer-events-auto justify-center">
          {city.teams.map((t) => (
            <button
              key={t.id}
              onClick={() => setSelectedTeamId(t.id)}
              className={`px-3 py-1.5 rounded-2xl border-2 font-display text-xs font-extrabold flex items-center gap-2 shrink-0 cursor-pointer ${
                selectedTeam?.id === t.id
                  ? 'bg-[#7548E8] border-white text-white'
                  : 'bg-[#F5E8D0]/[0.94] border-white text-[#2E1065]'
              }`}
            >
              <span
                className="w-2.5 h-2.5 rounded-full"
                style={{ backgroundColor: t.color }}
              />
              <span>{t.name}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
