import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  ArrowLeft,
  Award,
  Check,
  Eye,
  Heart,
  Magnet,
  Map as MapIcon,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Send,
  ThumbsUp,
  Users,
  X,
} from 'lucide-react';
import {
  BUILDING_ELEMENTS,
  ELEMENT_MAP,
  evaluateHouseMilestones,
  MATERIAL_3D_MAP,
  MATERIALS_3D,
} from '../../shared/catalog.ts';
import type {
  ChatMessage,
  MaterialId,
  PlacedBlock3D,
  PlayerProfile,
  ShapeId,
  TeamData,
} from '../../shared/types.ts';
import { soundEngine } from '../utils/audio.ts';
import {
  createCannonBodyForElement,
  createElementMesh3D,
  createMaterialBank,
  type MaterialBank,
} from '../utils/blocks3d.ts';
import {
  findBestMagneticTarget,
  type MagnetBodyCandidate,
} from '../utils/magnetism.ts';
import { PlayerAvatar } from './GameIcons.tsx';

interface SlingshotArena3DProps {
  team: TeamData;
  player: PlayerProfile;
  isSpectating: boolean;
  teamChat: ChatMessage[];
  cityChat: ChatMessage[];
  onLaunchBlock: (block: PlacedBlock3D) => void;
  onSyncBlocks: (teamId: string, blocks: PlacedBlock3D[]) => void;
  onReclaimFallen: (teamId: string, blockId: string) => void;
  onCompleteHouse: (teamId: string) => void;
  onLikeTeam: (teamId: string) => void;
  onVoteTeam: (teamId: string) => void;
  onSendChat: (channel: 'city' | 'team', text: string, teamId?: string) => void;
  onOpenCityMap: () => void;
  onOpenTeams: () => void;
  onBackToMenu: () => void;
  registerRemoteHandlers: (handlers: {
    onRemoteLaunch: (teamId: string, block: PlacedBlock3D) => void;
    onRemoteSync: (teamId: string, blocks: PlacedBlock3D[]) => void;
    onRemoteReclaim: (teamId: string, blockId: string) => void;
  }) => void;
}

type CameraPreset = 'first_person' | 'side' | 'top';

const SLING_BASE = new THREE.Vector3(-2.3, 0.0, 4.95);
const SLING_YAW = -0.34;
const SLING_ANCHOR = new THREE.Vector3(-2.3, 1.15, 4.95);
const LAUNCH_ORIGIN = new THREE.Vector3(
  SLING_ANCHOR.x + 0.08,
  SLING_ANCHOR.y + 0.04,
  SLING_ANCHOR.z - 0.24,
);
const LEFT_FORK = new THREE.Vector3(-0.3, 1.28, 0)
  .applyAxisAngle(new THREE.Vector3(0, 1, 0), SLING_YAW)
  .add(SLING_BASE);
const RIGHT_FORK = new THREE.Vector3(0.3, 1.28, 0)
  .applyAxisAngle(new THREE.Vector3(0, 1, 0), SLING_YAW)
  .add(SLING_BASE);
const GRAVITY_Y = -11;

const getResponsiveFov = (aspect: number) =>
  Math.min(82, Math.max(52, THREE.MathUtils.radToDeg(2 * Math.atan(0.84 / Math.max(0.5, aspect)))));

export const SlingshotArena3D: React.FC<SlingshotArena3DProps> = ({
  team,
  player,
  isSpectating,
  teamChat,
  cityChat,
  onLaunchBlock,
  onSyncBlocks,
  onReclaimFallen,
  onCompleteHouse,
  onLikeTeam,
  onVoteTeam,
  onSendChat,
  onOpenCityMap,
  onOpenTeams,
  onBackToMenu,
  registerRemoteHandlers,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);

  const [selectedShape, setSelectedShape] = useState<ShapeId>('brick_block');
  const [selectedMaterial, setSelectedMaterial] = useState<MaterialId>('brick');
  const [yawSteps, setYawSteps] = useState<number>(0); // 45-degree increments
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('first_person');
  const [magnetStrength, setMagnetStrength] = useState<number>(65); // Configurable 0-100%
  const [magnetLinksCount, setMagnetLinksCount] = useState<number>(0);
  const [chatOpen, setChatOpen] = useState<boolean>(false);
  const [chatTab, setChatTab] = useState<'team' | 'city'>('team');
  const [chatInput, setChatInput] = useState('');
  const [inventoryOpen, setInventoryOpen] = useState<boolean>(true);
  const [toast, setToast] = useState('');
  const [webglFailed, setWebglFailed] = useState(false);

  // Inventory stock per shape (reclaimed fallen blocks replenish stock!)
  const [inventory, setInventory] = useState<Record<ShapeId, number>>(() => {
    const map = {} as Record<ShapeId, number>;
    for (const el of BUILDING_ELEMENTS) map[el.id] = el.initialStock;
    return map;
  });

  // Live Aim HUD readout
  const [aimHud, setAimHud] = useState<{
    active: boolean;
    powerPct: number;
    yawDeg: number;
    pitchDeg: number;
  }>({ active: false, powerPct: 0, yawDeg: 0, pitchDeg: 0 });

  const [fallenBlockIds, setFallenBlockIds] = useState<string[]>([]);

  const milestones = useMemo(
    () => evaluateHouseMilestones(team.blocks, team.completedHouse),
    [team.blocks, team.completedHouse],
  );
  const completedMilestoneCount = milestones.filter((m) => m.completed).length;
  const houseProgressPct = Math.round((completedMilestoneCount / milestones.length) * 100);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(''), 2400);
  };

  // Refs for Three.js + Cannon-es loop
  const worldRef = useRef<CANNON.World | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const bankRef = useRef<MaterialBank | null>(null);
  const cannonMatMapRef = useRef<Record<MaterialId, CANNON.Material> | null>(null);
  const blockEntitiesRef = useRef<
    Map<
      string,
      {
        mesh: THREE.Group;
        body: CANNON.Body;
        meta: PlacedBlock3D;
        spawnedAtMs: number;
        magnetEnabled: boolean;
      }
    >
  >(new Map());
  const lockLinksRef = useRef<Map<string, Set<string>>>(new Map());
  const lockConstraintsRef = useRef<{ idA: string; idB: string; constraint: CANNON.LockConstraint }[]>([]);
  const dirtySyncIdsRef = useRef<Set<string>>(new Set());

  const liveConfigRef = useRef({
    selectedShape,
    selectedMaterial,
    yawSteps,
    cameraPreset,
    magnetStrength,
    isSpectating,
    teamId: team.id,
    player,
    inventory,
  });
  liveConfigRef.current = {
    selectedShape,
    selectedMaterial,
    yawSteps,
    cameraPreset,
    magnetStrength,
    isSpectating,
    teamId: team.id,
    player,
    inventory,
  };

  const aimStateRef = useRef({
    active: false,
    startX: 0,
    startY: 0,
    pullPos: SLING_ANCHOR.clone(),
    launchVel: new THREE.Vector3(1.8, 3.4, -5.4),
    powerPct: 0,
  });

  // BFS connectivity check so LockConstraint graphs stay acyclic and jitter-free
  const areBlocksConnected = (idA: string, idB: string): boolean => {
    if (idA === idB) return true;
    const adj = lockLinksRef.current;
    const startNeighbors = adj.get(idA);
    if (!startNeighbors || startNeighbors.size === 0) return false;
    if (startNeighbors.has(idB)) return true;

    const visited = new Set<string>([idA]);
    const queue: string[] = [idA];
    while (queue.length > 0) {
      const curr = queue.shift()!;
      const neigh = adj.get(curr);
      if (!neigh) continue;
      for (const next of neigh) {
        if (next === idB) return true;
        if (!visited.has(next)) {
          visited.add(next);
          queue.push(next);
        }
      }
    }
    return false;
  };

  const linkTwoBlocks = (idA: string, idB: string, markDirty = true): boolean => {
    const world = worldRef.current;
    if (!world || areBlocksConnected(idA, idB)) return false;
    const entA = blockEntitiesRef.current.get(idA);
    const entB = blockEntitiesRef.current.get(idB);
    if (!entA || !entB) return false;

    entA.body.wakeUp();
    entB.body.wakeUp();
    const constraint = new CANNON.LockConstraint(entA.body, entB.body, {
      maxForce: 1e5,
    });
    world.addConstraint(constraint);
    lockConstraintsRef.current.push({ idA, idB, constraint });

    if (!lockLinksRef.current.has(idA)) lockLinksRef.current.set(idA, new Set());
    if (!lockLinksRef.current.has(idB)) lockLinksRef.current.set(idB, new Set());
    lockLinksRef.current.get(idA)!.add(idB);
    lockLinksRef.current.get(idB)!.add(idA);

    entA.meta.magnetLinks = Array.from(lockLinksRef.current.get(idA)!);
    entB.meta.magnetLinks = Array.from(lockLinksRef.current.get(idB)!);

    if (markDirty) {
      dirtySyncIdsRef.current.add(idA);
      dirtySyncIdsRef.current.add(idB);
    }
    setMagnetLinksCount(lockConstraintsRef.current.length);
    return true;
  };

  // Helper to spawn a 3D physics + mesh block
  const spawnEntity = (block: PlacedBlock3D, isFreshLaunch = false) => {
    const scene = sceneRef.current;
    const world = worldRef.current;
    const bank = bankRef.current;
    const matMap = cannonMatMapRef.current;
    if (!scene || !world || !bank || !matMap) return;
    if (blockEntitiesRef.current.has(block.id)) return;

    const mesh = createElementMesh3D(
      block.shapeId,
      block.materialId,
      bank,
      block.ownerColor,
    );
    mesh.position.set(...block.position);
    mesh.quaternion.set(...block.quaternion);
    scene.add(mesh);

    const cMat = matMap[block.materialId] ?? matMap.wood;
    const body = createCannonBodyForElement(
      block.shapeId,
      block.materialId,
      block.position,
      block.quaternion,
      cMat,
    );

    body.addEventListener('collide', (e: any) => {
      const impactVel = Math.abs(e.contact.getImpactVelocityAlongNormal());
      if (impactVel > 1.2) {
        soundEngine.playImpact(block.materialId as any, impactVel * 1.4);
      }
    });

    world.addBody(body);
    blockEntitiesRef.current.set(block.id, {
      mesh,
      body,
      meta: { ...block },
      spawnedAtMs: performance.now(),
      magnetEnabled: isFreshLaunch,
    });

    // Restore persisted magnetic links if partners are already spawned
    if (Array.isArray(block.magnetLinks)) {
      for (const partnerId of block.magnetLinks) {
        if (blockEntitiesRef.current.has(partnerId)) {
          linkTwoBlocks(block.id, partnerId, false);
        }
      }
    }
  };

  const removeEntity = (blockId: string) => {
    const scene = sceneRef.current;
    const world = worldRef.current;
    const ent = blockEntitiesRef.current.get(blockId);
    if (!ent || !scene || !world) return;

    // Remove associated magnetic LockConstraints cleanly
    const remaining: typeof lockConstraintsRef.current = [];
    for (const item of lockConstraintsRef.current) {
      if (item.idA === blockId || item.idB === blockId) {
        world.removeConstraint(item.constraint);
      } else {
        remaining.push(item);
      }
    }
    lockConstraintsRef.current = remaining;
    const neighbors = lockLinksRef.current.get(blockId);
    if (neighbors) {
      for (const nId of neighbors) {
        lockLinksRef.current.get(nId)?.delete(blockId);
        const nEnt = blockEntitiesRef.current.get(nId);
        if (nEnt) {
          nEnt.meta.magnetLinks = Array.from(lockLinksRef.current.get(nId) ?? []);
        }
      }
      lockLinksRef.current.delete(blockId);
    }
    setMagnetLinksCount(lockConstraintsRef.current.length);

    scene.remove(ent.mesh);
    world.removeBody(ent.body);
    blockEntitiesRef.current.delete(blockId);
  };

  // Register live WebSocket remote updates
  useEffect(() => {
    registerRemoteHandlers({
      onRemoteLaunch: (tId, block) => {
        if (tId !== liveConfigRef.current.teamId) return;
        spawnEntity(block, false);
        soundEngine.playLaunch(0.75);
      },
      onRemoteSync: (tId, blocks) => {
        if (tId !== liveConfigRef.current.teamId) return;
        for (const b of blocks) {
          const ent = blockEntitiesRef.current.get(b.id);
          if (!ent) {
            spawnEntity(b, false);
          } else {
            ent.body.position.set(...b.position);
            ent.body.quaternion.set(...b.quaternion);
            ent.meta.settled = b.settled;
            ent.meta.onPlot = b.onPlot;
            if (Array.isArray(b.magnetLinks)) {
              for (const partnerId of b.magnetLinks) {
                if (blockEntitiesRef.current.has(partnerId)) {
                  linkTwoBlocks(b.id, partnerId, false);
                }
              }
            }
          }
        }
      },
      onRemoteReclaim: (tId, blockId) => {
        if (tId !== liveConfigRef.current.teamId) return;
        removeEntity(blockId);
      },
    });
  }, [registerRemoteHandlers]);

  // Ensure snapshot updates also spawn any missing blocks
  useEffect(() => {
    for (const b of team.blocks) {
      if (!blockEntitiesRef.current.has(b.id)) {
        spawnEntity(b, false);
      }
    }
  }, [team.blocks]);

  // Main Three.js + Cannon-es Initialization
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
    scene.background = new THREE.Color('#77C6FA');
    scene.fog = new THREE.Fog('#AEE1FC', 24, 75);
    sceneRef.current = scene;

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const aspect = container.clientWidth / Math.max(1, container.clientHeight);
    const camera = new THREE.PerspectiveCamera(
      getResponsiveFov(aspect),
      aspect,
      0.1,
      140,
    );
    camera.position.set(-0.25, 2.35, 11.2);
    camera.lookAt(0.25, 0.55, 0.1);

    // Lighting
    const hemi = new THREE.HemisphereLight('#E0F4FF', '#4F9140', 0.88);
    scene.add(hemi);

    const sun = new THREE.DirectionalLight('#FFF3D6', 1.8);
    sun.position.set(10, 18, 12);
    sun.castShadow = !isSoftwareGl;
    sun.shadow.mapSize.width = 1024;
    sun.shadow.mapSize.height = 1024;
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 48;
    sun.shadow.camera.left = -12;
    sun.shadow.camera.right = 12;
    sun.shadow.camera.top = 12;
    sun.shadow.camera.bottom = -6;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.02;
    scene.add(sun);

    const bank = createMaterialBank(renderer.capabilities.getMaxAnisotropy());
    bankRef.current = bank;

    // Cannon-es Physics World
    const world = new CANNON.World({
      gravity: new CANNON.Vec3(0, GRAVITY_Y, 0),
      allowSleep: true,
    });
    world.broadphase = new CANNON.SAPBroadphase(world);
    worldRef.current = world;

    const groundPhysMat = new CANNON.Material('ground');
    const cMats: Record<MaterialId, CANNON.Material> = {
      brick: new CANNON.Material('brick'),
      wood: new CANNON.Material('wood'),
      log: new CANNON.Material('log'),
      metal: new CANNON.Material('metal'),
      tin: new CANNON.Material('tin'),
      glass: new CANNON.Material('glass'),
      stone: new CANNON.Material('stone'),
      plank: new CANNON.Material('plank'),
    };
    cannonMatMapRef.current = cMats;

    for (const [mId, cMat] of Object.entries(cMats) as [MaterialId, CANNON.Material][]) {
      const def = MATERIAL_3D_MAP[mId];
      world.addContactMaterial(
        new CANNON.ContactMaterial(cMat, groundPhysMat, {
          friction: def.friction,
          restitution: def.restitution,
        }),
      );
      for (const [mId2, cMat2] of Object.entries(cMats) as [MaterialId, CANNON.Material][]) {
        const def2 = MATERIAL_3D_MAP[mId2];
        world.addContactMaterial(
          new CANNON.ContactMaterial(cMat, cMat2, {
            friction: (def.friction + def2.friction) / 2,
            restitution: Math.min(0.45, (def.restitution + def2.restitution) / 2),
          }),
        );
      }
    }

    // Ground & Foundation Plot
    const groundBody = new CANNON.Body({
      mass: 0,
      material: groundPhysMat,
      shape: new CANNON.Plane(),
    });
    groundBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    world.addBody(groundBody);

    const foundationBody = new CANNON.Body({
      mass: 0,
      material: groundPhysMat,
      position: new CANNON.Vec3(0, 0.2, 0),
      shape: new CANNON.Box(new CANNON.Vec3(4.5, 0.2, 3.5)),
    });
    world.addBody(foundationBody);

    // Visual Grass, Hills, Foundation Pad & Team Banner
    const grassGeo = new THREE.PlaneGeometry(140, 140);
    const grassMat = new THREE.MeshStandardMaterial({ color: '#58BA48', roughness: 0.9 });
    const grassMesh = new THREE.Mesh(grassGeo, grassMat);
    grassMesh.rotation.x = -Math.PI / 2;
    grassMesh.receiveShadow = true;
    scene.add(grassMesh);

    const hillMat = new THREE.MeshStandardMaterial({ color: '#459F44', roughness: 0.92 });
    const hillGeo = new THREE.SphereGeometry(1, 20, 14);
    for (const h of [
      { x: -16, y: -2, z: -18, s: [12, 5, 10] },
      { x: 15, y: -2, z: -20, s: [14, 5.5, 11] },
      { x: 0, y: -3, z: -26, s: [22, 6.5, 12] },
    ]) {
      const hm = new THREE.Mesh(hillGeo, hillMat);
      hm.position.set(h.x, h.y, h.z);
      hm.scale.set(h.s[0], h.s[1], h.s[2]);
      scene.add(hm);
    }

    // Team Concrete Foundation Slab + Colored Team Curb
    const padMesh = new THREE.Mesh(
      new THREE.BoxGeometry(9.0, 0.4, 7.0),
      new THREE.MeshStandardMaterial({ color: '#E2DDD5', roughness: 0.85 }),
    );
    padMesh.position.set(0, 0.2, 0);
    padMesh.receiveShadow = true;
    scene.add(padMesh);

    const curbMesh = new THREE.Mesh(
      new THREE.BoxGeometry(9.35, 0.14, 7.35),
      new THREE.MeshStandardMaterial({ color: team.color, roughness: 0.45 }),
    );
    curbMesh.position.set(0, 0.07, 0);
    scene.add(curbMesh);

    // Compact 3D First-Person Slingshot on the LEFT, 100% visible from base pedestal to top mounts
    const slingshotGroup = new THREE.Group();
    const forksGroup = new THREE.Group();
    forksGroup.position.copy(SLING_BASE);
    forksGroup.rotation.y = SLING_YAW;

    const forkMat = new THREE.MeshStandardMaterial({ color: '#A96D43', roughness: 0.65 });
    const trimMat = new THREE.MeshStandardMaterial({ color: '#7548E8', roughness: 0.4 });
    const bandMat = new THREE.MeshStandardMaterial({ color: '#FFB83D', roughness: 0.35 });

    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.32, 0.14, 16), trimMat);
    pedestal.position.set(0, 0.07, 0);
    pedestal.receiveShadow = true;
    pedestal.castShadow = true;

    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.11, 0.68, 12), forkMat);
    stem.position.set(0, 0.46, 0);
    stem.castShadow = true;
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.11, 12), trimMat);
    collar.position.set(0, 0.78, 0);

    const leftArm = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 0.58, 12), forkMat);
    leftArm.position.set(-0.17, 1.04, 0);
    leftArm.rotation.z = 0.46;
    leftArm.castShadow = true;

    const rightArm = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 0.58, 12), forkMat);
    rightArm.position.set(0.17, 1.04, 0);
    rightArm.rotation.z = -0.46;
    rightArm.castShadow = true;

    const leftCap = new THREE.Mesh(new THREE.SphereGeometry(0.068, 10, 10), trimMat);
    leftCap.position.set(-0.3, 1.28, 0);
    const rightCap = new THREE.Mesh(new THREE.SphereGeometry(0.068, 10, 10), trimMat);
    rightCap.position.set(0.3, 1.28, 0);

    forksGroup.add(pedestal, stem, collar, leftArm, rightArm, leftCap, rightCap);
    const bandLeft = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 1, 8), bandMat);
    const bandRight = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 1, 8), bandMat);
    slingshotGroup.add(forksGroup, bandLeft, bandRight);
    scene.add(slingshotGroup);

    // Preview Loaded Element inside Slingshot Pouch (left foreground)
    let loadedPreviewMesh = createElementMesh3D(
      liveConfigRef.current.selectedShape,
      liveConfigRef.current.selectedMaterial,
      bank,
      player.color,
    );
    loadedPreviewMesh.scale.setScalar(0.68);
    loadedPreviewMesh.position.copy(SLING_ANCHOR);
    scene.add(loadedPreviewMesh);

    let lastPreviewKey = `${liveConfigRef.current.selectedShape}:${liveConfigRef.current.selectedMaterial}:${liveConfigRef.current.yawSteps}`;

    // Dashed Trajectory Line (3D crisp dash segments along flight parabola) & Target Ring
    const trajDashes: THREE.Mesh[] = [];
    const dashGeo = new THREE.BoxGeometry(0.05, 0.05, 0.18);
    const dashMatLime = new THREE.MeshStandardMaterial({
      color: '#B7F542',
      emissive: '#7548E8',
      emissiveIntensity: 0.35,
    });
    const dashMatWhite = new THREE.MeshStandardMaterial({
      color: '#FFFFFF',
      emissive: '#48C9D8',
      emissiveIntensity: 0.25,
    });
    for (let i = 0; i < 28; i++) {
      const dm = new THREE.Mesh(dashGeo, i % 2 === 0 ? dashMatLime : dashMatWhite);
      dm.visible = false;
      scene.add(dm);
      trajDashes.push(dm);
    }

    const targetRing = new THREE.Mesh(
      new THREE.RingGeometry(0.28, 0.44, 24),
      new THREE.MeshBasicMaterial({
        color: '#B7F542',
        side: THREE.DoubleSide,
      }),
    );
    targetRing.rotation.x = -Math.PI / 2;
    targetRing.visible = false;
    scene.add(targetRing);

    // Magnetic Attraction Socket Indicator + Energy Tether
    const magnetRing = new THREE.Mesh(
      new THREE.RingGeometry(0.16, 0.28, 20),
      new THREE.MeshBasicMaterial({
        color: '#48C9D8',
        side: THREE.DoubleSide,
      }),
    );
    magnetRing.visible = false;
    scene.add(magnetRing);

    const magnetTether = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.025, 1, 8),
      new THREE.MeshBasicMaterial({ color: '#48C9D8' }),
    );
    magnetTether.visible = false;
    scene.add(magnetTether);

    // Spawn existing team blocks on mount (empty plot at start!)
    lockLinksRef.current.clear();
    lockConstraintsRef.current = [];
    setMagnetLinksCount(0);
    for (const b of team.blocks) {
      spawnEntity(b, false);
    }

    if (!isSoftwareGl) renderer.compile(scene, camera);

    const onResize = () => {
      if (!container) return;
      const asp = container.clientWidth / Math.max(1, container.clientHeight);
      camera.fov = getResponsiveFov(asp);
      camera.aspect = asp;
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
    };
    window.addEventListener('resize', onResize);

    // Helper vectors outside tick (Zero GC)
    const _upVec = new THREE.Vector3(0, 1, 0);
    const _fwdVec = new THREE.Vector3(0, 0, 1);
    const _dirL = new THREE.Vector3();
    const _camTarget = new THREE.Vector3();
    const _camLook = new THREE.Vector3();
    const _currLook = new THREE.Vector3(0.25, 0.55, 0.1);
    const _idlePos = new THREE.Vector3();
    const _hitPoint = new THREE.Vector3();
    const _trajPos = new THREE.Vector3();
    const _trajTan = new THREE.Vector3();
    const _magForce = new THREE.Vector3();
    const _magRelVel = new THREE.Vector3();
    const _magQuat = new THREE.Quaternion();
    const _magPosA = new THREE.Vector3();
    const _magNormal = new THREE.Vector3();
    const _cannonForceVec = new CANNON.Vec3();
    let magnetFlashUntil = 0;

    const clock = new THREE.Clock();
    let frameId = 0;
    let disposed = false;
    let syncCounter = 0;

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

    const updateBand = (band: THREE.Mesh, from: THREE.Vector3, to: THREE.Vector3) => {
      _dirL.subVectors(to, from);
      const len = Math.max(0.05, _dirL.length());
      band.position.copy(from).addScaledVector(_dirL, 0.5);
      band.scale.set(1, len, 1);
      band.quaternion.setFromUnitVectors(_upVec, _dirL.normalize());
    };

    const tick = () => {
      if (disposed) return;
      const dt = Math.min(0.04, clock.getDelta());
      const elapsed = clock.getElapsedTime();
      const nowMs = performance.now();
      const cfg = liveConfigRef.current;

      // 1. Magnetic Attraction, Alignment & LockConstraint Snapping
      let activeMagnetVisual = false;
      if (cfg.magnetStrength > 0 && blockEntitiesRef.current.size >= 2) {
        const candidates: MagnetBodyCandidate[] = [];
        for (const [id, ent] of blockEntitiesRef.current.entries()) {
          candidates.push({
            id,
            shapeId: ent.meta.shapeId,
            pos: ent.body.position,
            quat: ent.body.quaternion,
            onPlot: ent.meta.onPlot,
          });
        }

        const strengthNorm = cfg.magnetStrength / 100;
        const snapDist = 0.18 + 0.1 * strengthNorm;

        for (const [idA, entA] of blockEntitiesRef.current.entries()) {
          if (!entA.magnetEnabled) continue;
          if (nowMs - entA.spawnedAtMs < 140) continue; // clear slingshot mouth first
          if ((lockLinksRef.current.get(idA)?.size ?? 0) > 0) {
            entA.magnetEnabled = false;
            continue;
          }
          // Skip if stopped far outside the plot
          if (entA.body.position.y < 0.3 && entA.body.velocity.length() < 0.4) continue;

          const target = findBestMagneticTarget(
            {
              id: idA,
              shapeId: entA.meta.shapeId,
              pos: entA.body.position,
              quat: entA.body.quaternion,
              onPlot: entA.meta.onPlot,
            },
            candidates,
            cfg.magnetStrength,
            areBlocksConnected,
          );

          if (!target) continue;

          const partnerEnt = blockEntitiesRef.current.get(target.partnerId);
          if (!partnerEnt) continue;

          // Visual indicator at target socket
          if (!activeMagnetVisual) {
            activeMagnetVisual = true;
            magnetRing.visible = true;
            magnetRing.position.copy(target.socketWorldPos);
            _magNormal.copy(target.socketWorldNormal).normalize();
            magnetRing.quaternion.setFromUnitVectors(_fwdVec, _magNormal);
            magnetRing.scale.setScalar(0.95 + Math.sin(elapsed * 14) * 0.15);

            _magPosA.set(entA.body.position.x, entA.body.position.y, entA.body.position.z);
            updateBand(magnetTether, _magPosA, target.socketWorldPos);
            magnetTether.visible = true;
          }

          // Compute relative speed to partner
          _magRelVel.set(
            entA.body.velocity.x - partnerEnt.body.velocity.x,
            entA.body.velocity.y - partnerEnt.body.velocity.y,
            entA.body.velocity.z - partnerEnt.body.velocity.z,
          );
          const relSpeed = _magRelVel.length();

          // Check snap & LockConstraint threshold
          if (target.distance <= snapDist && relSpeed < 9.0) {
            entA.body.position.set(
              target.targetCenterPos.x,
              target.targetCenterPos.y,
              target.targetCenterPos.z,
            );
            entA.body.quaternion.set(
              target.targetQuat.x,
              target.targetQuat.y,
              target.targetQuat.z,
              target.targetQuat.w,
            );
            entA.body.velocity.set(
              partnerEnt.body.velocity.x * 0.5,
              partnerEnt.body.velocity.y * 0.5,
              partnerEnt.body.velocity.z * 0.5,
            );
            entA.body.angularVelocity.set(0, 0, 0);

            if (linkTwoBlocks(idA, target.partnerId, true)) {
              entA.magnetEnabled = false;
              soundEngine.playMagnetSnap();
              magnetFlashUntil = nowMs + 260;
            }
          } else {
            // Apply smooth magnetic attraction force + alignment
            const magnetRange = 0.55 + 0.53 * strengthNorm;
            const prox = THREE.MathUtils.clamp(1 - target.distance / magnetRange, 0.08, 1);
            _magForce.set(
              target.targetCenterPos.x - entA.body.position.x,
              target.targetCenterPos.y - entA.body.position.y,
              target.targetCenterPos.z - entA.body.position.z,
            );
            _magForce.normalize();

            const pullAccel = (14 + 42 * strengthNorm) * prox * entA.body.mass;
            _cannonForceVec.set(
              _magForce.x * pullAccel - _magRelVel.x * 2.4 * entA.body.mass * strengthNorm,
              _magForce.y * pullAccel - _magRelVel.y * 1.8 * entA.body.mass * strengthNorm,
              _magForce.z * pullAccel - _magRelVel.z * 2.4 * entA.body.mass * strengthNorm,
            );
            entA.body.applyForce(_cannonForceVec, entA.body.position);

            // Smoothly align orientation toward target socket frame
            _magQuat.set(
              entA.body.quaternion.x,
              entA.body.quaternion.y,
              entA.body.quaternion.z,
              entA.body.quaternion.w,
            );
            _magQuat.slerp(target.targetQuat, Math.min(0.28, dt * (3 + 7 * strengthNorm) * prox));
            entA.body.quaternion.set(_magQuat.x, _magQuat.y, _magQuat.z, _magQuat.w);
            entA.body.angularVelocity.scale(0.84, entA.body.angularVelocity);
          }
        }
      }
      if (!activeMagnetVisual && nowMs > magnetFlashUntil) {
        magnetRing.visible = false;
        magnetTether.visible = false;
      }

      // 2. Step 3D Physics
      world.step(1 / 60, dt, 4);

      // 3. Sync Cannon bodies -> Three meshes
      const fallen: string[] = [];
      for (const [id, ent] of blockEntitiesRef.current.entries()) {
        ent.mesh.position.set(
          ent.body.position.x,
          ent.body.position.y,
          ent.body.position.z,
        );
        ent.mesh.quaternion.set(
          ent.body.quaternion.x,
          ent.body.quaternion.y,
          ent.body.quaternion.z,
          ent.body.quaternion.w,
        );

        const bx = ent.body.position.x;
        const by = ent.body.position.y;
        const bz = ent.body.position.z;
        const inPlot = Math.abs(bx) <= 4.7 && Math.abs(bz) <= 3.7 && by >= 0.32;
        const speed = ent.body.velocity.length();
        const wasSettled = ent.meta.settled;
        const nowSettled = speed < 0.25;
        ent.meta.position = [bx, by, bz];
        ent.meta.quaternion = [
          ent.body.quaternion.x,
          ent.body.quaternion.y,
          ent.body.quaternion.z,
          ent.body.quaternion.w,
        ];
        ent.meta.onPlot = inPlot;
        ent.meta.settled = nowSettled;

        if (!nowSettled || !wasSettled) {
          dirtySyncIdsRef.current.add(id);
        }

        if (!inPlot && speed < 0.45 && by < 0.95) {
          fallen.push(id);
        }
      }

      syncCounter += 1;
      if (syncCounter % 15 === 0) {
        setFallenBlockIds((prev) =>
          prev.length === fallen.length && prev.every((v, i) => v === fallen[i])
            ? prev
            : fallen,
        );
        const toSync: PlacedBlock3D[] = [];
        for (const id of dirtySyncIdsRef.current) {
          const ent = blockEntitiesRef.current.get(id);
          if (ent) toSync.push({ ...ent.meta });
        }
        dirtySyncIdsRef.current.clear();
        if (toSync.length > 0 && !cfg.isSpectating) {
          onSyncBlocks(cfg.teamId, toSync);
        }
      }

      // 4. Camera Preset Smooth Interpolation (Left-slingshot First-Person by default)
      const preset = cfg.cameraPreset;
      if (preset === 'first_person') {
        _camTarget.set(-0.25, 2.35, 11.2);
        _camLook.set(0.25, 0.55, 0.1);
      } else if (preset === 'side') {
        _camTarget.set(9.2, 3.6, 4.8);
        _camLook.set(0, 1.0, 0);
      } else {
        _camTarget.set(0, 11.2, 5.2);
        _camLook.set(0, 0.4, 0);
      }
      camera.position.x = THREE.MathUtils.damp(camera.position.x, _camTarget.x, 5, dt);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, _camTarget.y, 5, dt);
      camera.position.z = THREE.MathUtils.damp(camera.position.z, _camTarget.z, 5, dt);
      _currLook.x = THREE.MathUtils.damp(_currLook.x, _camLook.x, 5, dt);
      _currLook.y = THREE.MathUtils.damp(_currLook.y, _camLook.y, 5, dt);
      _currLook.z = THREE.MathUtils.damp(_currLook.z, _camLook.z, 5, dt);
      camera.lookAt(_currLook);

      // 5. Update Slingshot Preview Mesh, Bands & Dashed Trajectory Line
      const previewKey = `${cfg.selectedShape}:${cfg.selectedMaterial}:${cfg.yawSteps}`;
      if (previewKey !== lastPreviewKey) {
        scene.remove(loadedPreviewMesh);
        loadedPreviewMesh = createElementMesh3D(
          cfg.selectedShape,
          cfg.selectedMaterial,
          bank,
          cfg.player.color,
        );
        loadedPreviewMesh.scale.setScalar(0.68);
        scene.add(loadedPreviewMesh);
        lastPreviewKey = previewKey;
      }

      // Keep slingshot always visible in first-person; always available to launch!
      const showSling = !cfg.isSpectating && preset === 'first_person';
      slingshotGroup.visible = preset === 'first_person';
      loadedPreviewMesh.visible = showSling && (cfg.inventory[cfg.selectedShape] ?? 0) > 0;

      const aim = aimStateRef.current;
      if (aim.active && showSling) {
        loadedPreviewMesh.position.copy(aim.pullPos);
        loadedPreviewMesh.rotation.set(0, (cfg.yawSteps * Math.PI) / 4, 0);
        updateBand(bandLeft, LEFT_FORK, aim.pullPos);
        updateBand(bandRight, RIGHT_FORK, aim.pullPos);

        // Draw crisp 3D dashed trajectory line + predicted landing marker
        let hasHit = false;
        for (let i = 0; i < trajDashes.length; i++) {
          const t = (i + 1) * 0.036;
          const px = LAUNCH_ORIGIN.x + aim.launchVel.x * t;
          const py = LAUNCH_ORIGIN.y + aim.launchVel.y * t + 0.5 * GRAVITY_Y * t * t;
          const pz = LAUNCH_ORIGIN.z + aim.launchVel.z * t;
          if (py < 0.42 && !hasHit) {
            hasHit = true;
            _hitPoint.set(px, 0.44, pz);
          }
          const dash = trajDashes[i];
          dash.visible = py >= 0.4;
          if (dash.visible) {
            _trajPos.set(px, py, pz);
            _trajTan.set(aim.launchVel.x, aim.launchVel.y + GRAVITY_Y * t, aim.launchVel.z).normalize();
            dash.position.copy(_trajPos);
            dash.quaternion.setFromUnitVectors(_fwdVec, _trajTan);
          }
        }
        if (hasHit) {
          targetRing.visible = true;
          targetRing.position.copy(_hitPoint);
          targetRing.scale.setScalar(0.9 + Math.sin(elapsed * 8) * 0.1);
        } else {
          targetRing.visible = false;
        }
      } else {
        _idlePos.copy(SLING_ANCHOR);
        _idlePos.y += Math.sin(elapsed * 2.5) * 0.05;
        loadedPreviewMesh.position.copy(_idlePos);
        loadedPreviewMesh.rotation.set(0, (cfg.yawSteps * Math.PI) / 4, 0);
        updateBand(bandLeft, LEFT_FORK, _idlePos);
        updateBand(bandRight, RIGHT_FORK, _idlePos);
        for (const d of trajDashes) d.visible = false;
        targetRing.visible = false;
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
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      bank.dispose();
      envTex.dispose();
      grassGeo.dispose();
      grassMat.dispose();
      hillGeo.dispose();
      hillMat.dispose();
      dashGeo.dispose();
      dashMatLime.dispose();
      dashMatWhite.dispose();
      forkMat.dispose();
      trimMat.dispose();
      bandMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      blockEntitiesRef.current.clear();
      lockLinksRef.current.clear();
      lockConstraintsRef.current = [];
    };
  }, [team.id]);

  // Slingshot Pointer Controls
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (liveConfigRef.current.isSpectating) return;
    if ((liveConfigRef.current.inventory[liveConfigRef.current.selectedShape] ?? 0) <= 0) {
      showToast('Этот элемент закончился! Соберите упавшие или выберите другой.');
      return;
    }
    if (cameraPreset !== 'first_person') {
      setCameraPreset('first_person');
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    aimStateRef.current.active = true;
    aimStateRef.current.startX = e.clientX;
    aimStateRef.current.startY = e.clientY;
    aimStateRef.current.pullPos.copy(SLING_ANCHOR);
    setAimHud({ active: true, powerPct: 0, yawDeg: 0, pitchDeg: 0 });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!aimStateRef.current.active) return;
    const dx = e.clientX - aimStateRef.current.startX;
    const dy = e.clientY - aimStateRef.current.startY;

    // Pull back/down controls tension (speed & range); pull left/right steers across the plot
    const pullX = THREE.MathUtils.clamp(dx / 125, -1.25, 1.25);
    const pullDown = THREE.MathUtils.clamp(dy / 120, 0.05, 1.5);
    const powerNorm = THREE.MathUtils.clamp((pullDown - 0.05) / 1.45, 0.1, 1);

    aimStateRef.current.pullPos.set(
      SLING_ANCHOR.x + pullX * 0.26 - pullDown * 0.1,
      SLING_ANCHOR.y - pullDown * 0.26,
      SLING_ANCHOR.z + pullDown * 0.44,
    );

    const aimTargetX = -pullX * 3.6;
    const speedZ = 2.6 + powerNorm * 5.2;
    const vz = -speedZ;
    const vy = 1.6 + powerNorm * 3.3;
    const dropH = Math.max(0.1, LAUNCH_ORIGIN.y - 0.55);
    const flightT = (vy + Math.sqrt(vy * vy + 2 * -GRAVITY_Y * dropH)) / -GRAVITY_Y;
    const vx = (aimTargetX - LAUNCH_ORIGIN.x) / flightT;

    aimStateRef.current.launchVel.set(vx, vy, vz);
    aimStateRef.current.powerPct = Math.round(powerNorm * 100);

    const yawDeg = Math.round((Math.atan2(vx, -vz) * 180) / Math.PI);
    const pitchDeg = Math.round((Math.atan2(vy, Math.hypot(vx, vz)) * 180) / Math.PI);
    setAimHud({
      active: true,
      powerPct: Math.round(powerNorm * 100),
      yawDeg,
      pitchDeg,
    });
  };

  const handlePointerUp = () => {
    if (!aimStateRef.current.active) return;
    const { powerPct, launchVel } = aimStateRef.current;
    aimStateRef.current.active = false;
    setAimHud({ active: false, powerPct: 0, yawDeg: 0, pitchDeg: 0 });

    if (powerPct < 16) return;

    const cfg = liveConfigRef.current;
    if ((cfg.inventory[cfg.selectedShape] ?? 0) <= 0) return;

    const id = `blk3d-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const q = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(0, (cfg.yawSteps * Math.PI) / 4, 0),
    );
    const newBlock: PlacedBlock3D = {
      id,
      teamId: cfg.teamId,
      shapeId: cfg.selectedShape,
      materialId: cfg.selectedMaterial,
      position: [LAUNCH_ORIGIN.x, LAUNCH_ORIGIN.y, LAUNCH_ORIGIN.z],
      quaternion: [q.x, q.y, q.z, q.w],
      ownerId: cfg.player.id,
      ownerName: cfg.player.name,
      ownerColor: cfg.player.color,
      settled: false,
      onPlot: false,
      magnetLinks: [],
      createdAt: Date.now(),
    };

    spawnEntity(newBlock, true);
    const ent = blockEntitiesRef.current.get(id);
    if (ent) {
      ent.body.velocity.set(launchVel.x, launchVel.y, launchVel.z);
      ent.body.angularVelocity.set(
        (Math.random() - 0.5) * 0.45,
        (Math.random() - 0.5) * 0.25,
        (Math.random() - 0.5) * 0.45,
      );
    }

    soundEngine.playLaunch(powerPct / 100);
    setInventory((prev) => ({
      ...prev,
      [cfg.selectedShape]: Math.max(0, (prev[cfg.selectedShape] ?? 1) - 1),
    }));
    onLaunchBlock(newBlock);
  };

  const handleReclaimAllFallen = () => {
    if (fallenBlockIds.length === 0) return;
    const reclaimedCounts: Partial<Record<ShapeId, number>> = {};
    for (const id of fallenBlockIds) {
      const ent = blockEntitiesRef.current.get(id);
      if (ent) {
        reclaimedCounts[ent.meta.shapeId] = (reclaimedCounts[ent.meta.shapeId] || 0) + 1;
        removeEntity(id);
        onReclaimFallen(team.id, id);
      }
    }
    setInventory((prev) => {
      const next = { ...prev };
      for (const [sid, count] of Object.entries(reclaimedCounts) as [ShapeId, number][]) {
        next[sid] = (next[sid] || 0) + count;
      }
      return next;
    });
    soundEngine.playChime();
    showToast(`Возвращено в рогатку: ${fallenBlockIds.length} эл.`);
    setFallenBlockIds([]);
  };

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    onSendChat(chatTab, chatInput.trim(), chatTab === 'team' ? team.id : undefined);
    setChatInput('');
  };

  const activeElement = ELEMENT_MAP[selectedShape];
  const activeStock = inventory[selectedShape] ?? 0;
  const activeMessages = chatTab === 'team' ? teamChat : cityChat;
  const liked = team.likes.includes(player.id);
  const voted = team.votes.includes(player.id);

  if (webglFailed) {
    return (
      <div className="min-h-screen w-full bg-gradient-to-b from-[#77C6FA] to-[#58BA48] flex items-center justify-center p-6">
        <div className="bg-[#F5E8D0] border-4 border-white rounded-3xl p-6 max-w-md w-full text-center shadow-[0_10px_0_#542DC2] space-y-4">
          <h2 className="font-display text-xl font-black text-[#2E1065]">
            3D-графика временно недоступна
          </h2>
          <p className="text-sm text-slate-700">
            Ваш браузер не смог инициализировать WebGL для 3D-арены. Попробуйте обновить страницу или включить аппаратное ускорение.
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
      {/* 3D WebGL Viewport */}
      <div
        ref={mountRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        className="absolute inset-0 z-0 cursor-grab active:cursor-grabbing game-canvas-surface"
      />

      {/* Toast */}
      {toast && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-50 px-5 py-2.5 rounded-2xl bg-[#7548E8] text-white font-display font-bold text-sm shadow-[0_4px_0_#4F25B8] pointer-events-none">
          {toast}
        </div>
      )}

      {/* Top Compact HUD */}
      <header className="relative z-10 px-3 sm:px-5 pt-3 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        <div className="flex items-center gap-2 pointer-events-auto">
          <button
            onClick={onBackToMenu}
            className="h-10 px-3 rounded-2xl bg-[#F5E8D0]/[0.94] hover:bg-[#FAF1E0] border-2 border-white text-[#7548E8] font-display font-extrabold text-xs flex items-center gap-1.5 shadow-[0_4px_0_rgba(117,72,232,0.2)] cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="hidden sm:inline">Меню</span>
          </button>

          <div className="h-10 px-3.5 rounded-2xl bg-[#F5E8D0]/[0.94] border-2 border-white flex items-center gap-2.5 shadow-[0_4px_0_rgba(117,72,232,0.2)]">
            <span
              className="w-3.5 h-3.5 rounded-full shrink-0 border border-black/15"
              style={{ backgroundColor: team.color }}
            />
            <span className="font-display font-extrabold text-xs sm:text-sm text-[#2E1065] truncate max-w-[130px] sm:max-w-[200px]">
              {team.name}
            </span>
            <span className="font-mono text-xs font-extrabold text-[#7548E8] tabular-nums">
              {houseProgressPct}%
            </span>
          </div>

          {isSpectating && (
            <div className="h-10 px-3 rounded-2xl bg-[#48C9D8] border-2 border-white text-[#161038] font-display font-extrabold text-xs flex items-center gap-1.5 shadow-[0_4px_0_#208C9B]">
              <Eye className="w-4 h-4" />
              <span>Режим гостя</span>
            </div>
          )}
        </div>

        {/* Center/Right Navigation & Actions */}
        <div className="flex items-center gap-2 pointer-events-auto">
          {/* Camera Switcher */}
          <div className="hidden md:flex items-center gap-1 p-1 rounded-2xl bg-[#F5E8D0]/[0.94] border-2 border-white shadow-[0_4px_0_rgba(117,72,232,0.18)]">
            <button
              onClick={() => setCameraPreset('first_person')}
              className={`px-2.5 py-1 rounded-xl font-display text-xs font-extrabold cursor-pointer ${
                cameraPreset === 'first_person'
                  ? 'bg-[#7548E8] text-white'
                  : 'text-[#2E1065]'
              }`}
            >
              Рогатка
            </button>
            <button
              onClick={() => setCameraPreset('side')}
              className={`px-2.5 py-1 rounded-xl font-display text-xs font-extrabold cursor-pointer ${
                cameraPreset === 'side' ? 'bg-[#7548E8] text-white' : 'text-[#2E1065]'
              }`}
            >
              Сбоку
            </button>
            <button
              onClick={() => setCameraPreset('top')}
              className={`px-2.5 py-1 rounded-xl font-display text-xs font-extrabold cursor-pointer ${
                cameraPreset === 'top' ? 'bg-[#7548E8] text-white' : 'text-[#2E1065]'
              }`}
            >
              Сверху
            </button>
          </div>

          <button
            onClick={onOpenCityMap}
            className="h-10 px-3.5 rounded-2xl bg-[#48C9D8] hover:bg-[#5DD5E3] border-2 border-white text-[#161038] font-display font-extrabold text-xs flex items-center gap-1.5 shadow-[0_4px_0_#208C9B] cursor-pointer"
          >
            <MapIcon className="w-4 h-4" />
            <span>Карта города</span>
          </button>

          <button
            onClick={onOpenTeams}
            className="h-10 px-3.5 rounded-2xl bg-[#FFB83D] hover:bg-[#FFCA63] border-2 border-white text-[#3B1805] font-display font-extrabold text-xs flex items-center gap-1.5 shadow-[0_4px_0_#C97C10] cursor-pointer"
          >
            <Users className="w-4 h-4" />
            <span className="hidden sm:inline">Команда ({team.members.length})</span>
          </button>

          {!isSpectating && !team.completedHouse && (
            <button
              onClick={() => {
                onCompleteHouse(team.id);
                soundEngine.playChime();
                showToast('Дом добавлен в историю города! +200 очков');
              }}
              className="h-10 px-3.5 rounded-2xl bg-[#B7F542] hover:bg-[#CAFA66] border-2 border-white text-[#7548E8] font-display font-black text-xs flex items-center gap-1.5 shadow-[0_4px_0_#7EB81B] cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span className="hidden sm:inline">Сдать дом</span>
            </button>
          )}

          {isSpectating && (
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => onLikeTeam(team.id)}
                className={`h-10 px-3 rounded-2xl border-2 border-white font-display font-extrabold text-xs flex items-center gap-1.5 cursor-pointer shadow-[0_4px_0_rgba(0,0,0,0.15)] ${
                  liked ? 'bg-[#D95B4D] text-white' : 'bg-[#F5E8D0] text-[#D95B4D]'
                }`}
              >
                <Heart className={`w-4 h-4 ${liked ? 'fill-white' : ''}`} />
                <span className="tabular-nums">{team.likes.length}</span>
              </button>
              <button
                onClick={() => onVoteTeam(team.id)}
                className={`h-10 px-3 rounded-2xl border-2 border-white font-display font-extrabold text-xs flex items-center gap-1.5 cursor-pointer shadow-[0_4px_0_rgba(0,0,0,0.15)] ${
                  voted ? 'bg-[#B7F542] text-[#7548E8]' : 'bg-[#F5E8D0] text-[#7548E8]'
                }`}
              >
                <ThumbsUp className="w-4 h-4" />
                <span>Голос ({team.votes.length})</span>
              </button>
            </div>
          )}

          <button
            onClick={() => setChatOpen((v) => !v)}
            className="h-10 w-10 rounded-2xl bg-[#7548E8] border-2 border-white text-white flex items-center justify-center shadow-[0_4px_0_#4C24B5] cursor-pointer"
          >
            <MessageSquare className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Right-aligned House Milestones & Empty Plot Guidance (keeps left slingshot 100% clear) */}
      <div className="relative z-10 px-3 sm:px-5 pt-2.5 flex justify-between items-start gap-3 pointer-events-none">
        {/* Aim Power & Angle HUD OR Empty Plot Prompt on left-center */}
        <div className="flex flex-col items-start gap-2">
          {aimHud.active ? (
            <div className="bg-[#7548E8] border-2 border-white text-white px-4 py-2 rounded-2xl font-mono text-xs font-extrabold shadow-[0_5px_0_#4C24B5] flex items-center gap-4 tabular-nums">
              <span>СИЛА: {aimHud.powerPct}%</span>
              <span>УГОЛ: {aimHud.pitchDeg}°</span>
              <span>КУРС: {aimHud.yawDeg}°</span>
            </div>
          ) : (
            team.blocks.length === 0 &&
            !isSpectating && (
              <div className="bg-[#F5E8D0]/[0.95] border-2 border-white text-[#2E1065] px-3.5 py-2 rounded-2xl text-xs font-extrabold shadow-[0_4px_0_rgba(117,72,232,0.18)] max-w-[290px]">
                Площадка пуста — потяните экран, чтобы запустить первый блок из рогатки слева!
              </div>
            )
          )}
        </div>

        {/* House Milestones & Magnetic Connections Card (Right side) */}
        <div className="bg-[#F5E8D0]/[0.92] border-2 border-white rounded-2xl p-2.5 max-w-[240px] shadow-[0_4px_0_rgba(117,72,232,0.15)] pointer-events-auto">
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="font-display text-[11px] font-black text-[#7548E8] uppercase">
              Стройка дома
            </span>
            <span className="font-mono text-[11px] font-extrabold text-[#2E1065] tabular-nums">
              {team.blocks.filter((b) => b.onPlot).length} бл.
            </span>
          </div>
          <div className="space-y-1">
            {milestones.map((ms) => (
              <div
                key={ms.id}
                className={`text-[11px] flex items-center gap-1.5 ${
                  ms.completed ? 'font-extrabold text-emerald-800' : 'font-semibold text-slate-600'
                }`}
              >
                <Award
                  className={`w-3.5 h-3.5 shrink-0 ${
                    ms.completed ? 'text-emerald-600' : 'text-slate-400'
                  }`}
                />
                <span className="truncate">{ms.title}</span>
              </div>
            ))}
          </div>

          <div className="mt-2 pt-1.5 border-t border-[#7548E8]/15 flex items-center justify-between text-[11px] font-bold text-[#7548E8]">
            <span className="flex items-center gap-1">
              <Magnet className="w-3.5 h-3.5 text-[#48C9D8]" />
              <span>Сцеплено связей</span>
            </span>
            <span className="font-mono font-extrabold tabular-nums">{magnetLinksCount}</span>
          </div>

          {!isSpectating && fallenBlockIds.length > 0 && (
            <button
              onClick={handleReclaimAllFallen}
              className="mt-2 w-full py-1.5 px-2.5 rounded-xl bg-[#FFB83D] hover:bg-[#FFCA63] text-[#3B1805] font-display font-extrabold text-[11px] flex items-center justify-center gap-1.5 shadow-[0_3px_0_#C97C10] cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Собрать упавшие ({fallenBlockIds.length})</span>
            </button>
          )}
        </div>
      </div>

      {/* Collapsible Chat Drawer */}
      {chatOpen && (
        <aside className="fixed right-3 sm:right-5 top-16 bottom-40 w-80 max-w-[90vw] z-30 bg-[#F5E8D0]/[0.96] border-2 border-white rounded-3xl shadow-[0_8px_0_rgba(117,72,232,0.25)] flex flex-col overflow-hidden">
          <div className="p-2.5 bg-[#7548E8] flex items-center justify-between gap-2">
            <div className="flex gap-1 bg-white/15 p-1 rounded-xl flex-1">
              <button
                onClick={() => setChatTab('team')}
                className={`flex-1 py-1 rounded-lg font-display text-xs font-extrabold cursor-pointer ${
                  chatTab === 'team' ? 'bg-[#B7F542] text-[#7548E8]' : 'text-white'
                }`}
              >
                Чат команды
              </button>
              <button
                onClick={() => setChatTab('city')}
                className={`flex-1 py-1 rounded-lg font-display text-xs font-extrabold cursor-pointer ${
                  chatTab === 'city' ? 'bg-[#B7F542] text-[#7548E8]' : 'text-white'
                }`}
              >
                Чат города
              </button>
            </div>
            <button
              onClick={() => setChatOpen(false)}
              className="p-1.5 text-white hover:bg-white/20 rounded-xl cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto thin-scroll p-3 space-y-2">
            {activeMessages.map((m) => (
              <div
                key={m.id}
                className={`text-xs rounded-xl p-2 ${
                  m.kind === 'system'
                    ? 'bg-white/60 text-slate-600'
                    : 'bg-white text-[#2E1065]'
                }`}
              >
                {m.kind !== 'system' && (
                  <span className="font-extrabold mr-1.5" style={{ color: m.playerColor }}>
                    {m.playerName}:
                  </span>
                )}
                <span>{m.text}</span>
              </div>
            ))}
          </div>

          <form onSubmit={handleSendChat} className="p-2.5 border-t border-white flex gap-2">
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              maxLength={240}
              placeholder="Написать сообщение..."
              className="flex-1 px-3 py-2 rounded-xl bg-white text-xs font-semibold focus:outline-none"
            />
            <button
              type="submit"
              className="p-2 rounded-xl bg-[#7548E8] text-white cursor-pointer"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </aside>
      )}

      {/* Bottom Slingshot Inventory & Aim Dock */}
      {!isSpectating && (
        <div className="fixed bottom-3 inset-x-3 sm:inset-x-5 z-20 flex flex-col items-center pointer-events-none">
          <div className="w-full max-w-[1060px] pointer-events-auto">
            <div className="flex justify-center mb-1.5">
              <button
                onClick={() => setInventoryOpen((o) => !o)}
                className="px-4 py-1 rounded-t-2xl bg-[#F5E8D0]/[0.95] border-2 border-b-0 border-white font-display text-[11px] font-extrabold text-[#7548E8] cursor-pointer"
              >
                {inventoryOpen ? '▾ Скрыть инвентарь' : `▴ Рогатка: ${activeElement.name} (${activeStock} шт.)`}
              </button>
            </div>

            {inventoryOpen && (
              <div className="bg-[#F5E8D0]/[0.95] border-2 border-white rounded-3xl p-2.5 sm:p-3 shadow-[0_6px_0_rgba(117,72,232,0.22)] space-y-2">
                {/* Active Element + Material + Rotate Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-display text-xs font-black text-[#7548E8]">
                      В рогатке: {activeElement.name}
                    </span>
                    <span className="font-mono text-xs font-extrabold bg-[#B7F542] text-[#7548E8] px-2 py-0.5 rounded-lg tabular-nums">
                      Осталось: {activeStock}
                    </span>
                    <span className="hidden md:inline text-xs font-semibold text-slate-600">
                      · {MATERIAL_3D_MAP[selectedMaterial].traitLabel}
                    </span>
                  </div>

                  {/* Configurable Magnet Force + Material Override + Rotate Controls */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <div
                      title="Настройка силы магнитного притяжения и сцепки блоков"
                      className="flex items-center gap-2 bg-white/90 rounded-xl px-2.5 py-1 border border-[#48C9D8]/40"
                    >
                      <Magnet className="w-3.5 h-3.5 text-[#7548E8] shrink-0" />
                      <span className="font-display text-[11px] font-extrabold text-[#2E1065] whitespace-nowrap">
                        Магнит:
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        value={magnetStrength}
                        onChange={(e) => setMagnetStrength(Number(e.target.value))}
                        className="w-16 sm:w-20 accent-[#7548E8] cursor-pointer"
                      />
                      <span className="font-mono text-[11px] font-extrabold text-[#7548E8] w-8 text-right tabular-nums">
                        {magnetStrength === 0 ? 'Выкл' : `${magnetStrength}%`}
                      </span>
                    </div>

                    {MATERIALS_3D.slice(0, 5).map((mat) => (
                      <button
                        key={mat.id}
                        onClick={() => setSelectedMaterial(mat.id)}
                        title={mat.traitLabel}
                        className={`px-2 py-1 rounded-xl text-[11px] font-bold flex items-center gap-1 cursor-pointer shrink-0 ${
                          selectedMaterial === mat.id
                            ? 'bg-[#7548E8] text-white'
                            : 'bg-white/80 text-[#2E1065]'
                        }`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-xs border border-black/20"
                          style={{ backgroundColor: mat.colorPrimary }}
                        />
                        <span>{mat.name}</span>
                      </button>
                    ))}

                    <div className="flex items-center gap-1 bg-white/85 rounded-xl px-1.5 py-0.5 ml-1">
                      <button
                        onClick={() => setYawSteps((y) => y - 1)}
                        title="Повернуть элемент влево"
                        className="p-1 text-[#7548E8] hover:bg-slate-100 rounded-lg cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                      <span className="font-mono text-[11px] font-bold text-[#2E1065] w-8 text-center tabular-nums">
                        {((yawSteps * 45) % 360 + 360) % 360}°
                      </span>
                      <button
                        onClick={() => setYawSteps((y) => y + 1)}
                        title="Повернуть элемент вправо"
                        className="p-1 text-[#7548E8] hover:bg-slate-100 rounded-lg cursor-pointer"
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* 18 Building Elements Strip */}
                <div className="flex items-center gap-1.5 overflow-x-auto thin-scroll pb-0.5">
                  {BUILDING_ELEMENTS.map((el) => {
                    const active = selectedShape === el.id;
                    const count = inventory[el.id] ?? 0;
                    return (
                      <button
                        key={el.id}
                        onClick={() => {
                          setSelectedShape(el.id);
                          setSelectedMaterial(el.defaultMaterial);
                          soundEngine.playPlace(false);
                        }}
                        className={`px-2.5 py-1.5 rounded-2xl border-2 flex items-center gap-2 shrink-0 cursor-pointer transition-transform ${
                          active
                            ? 'bg-[#B7F542] border-[#7548E8] shadow-[0_3px_0_#7548E8] scale-[1.03]'
                            : 'bg-white/85 border-white hover:bg-white'
                        } ${count === 0 ? 'opacity-45' : ''}`}
                      >
                        <span
                          className="w-3 h-3 rounded-sm shrink-0 border border-black/15"
                          style={{
                            backgroundColor:
                              MATERIAL_3D_MAP[el.defaultMaterial].colorPrimary,
                          }}
                        />
                        <span className="font-display text-xs font-extrabold text-[#2E1065] whitespace-nowrap">
                          {el.name}
                        </span>
                        <span className="font-mono text-[10px] font-bold text-[#7548E8] tabular-nums">
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
