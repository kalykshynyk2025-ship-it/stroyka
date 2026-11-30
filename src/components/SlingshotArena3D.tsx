import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  ArrowLeft,
  Award,
  Bomb,
  Check,
  Clock,
  Crosshair,
  Crown,
  Eye,
  Flame,
  Heart,
  History,
  Layers,
  Magnet,
  Map as MapIcon,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Send,
  ShoppingBag,
  ThumbsUp,
  Users,
  X,
} from 'lucide-react';
import {
  BLUEPRINT_MAP,
  BLUEPRINT_TEMPLATES,
  getBlueprintSlotProgress,
  STAGE_TITLES,
} from '../../shared/blueprints.ts';
import {
  BUILDING_ELEMENTS,
  createDefaultSlingshotSlots,
  DYNAMITE_DEF,
  ELEMENT_MAP,
  evaluateHouseMilestones,
  MATERIAL_3D_MAP,
  MATERIALS_3D,
  SHOP_ITEMS,
} from '../../shared/catalog.ts';
import type {
  BuildMode,
  ChatMessage,
  MaterialId,
  MaterialStockKey,
  PlacedBlock3D,
  PlayerProfile,
  ShapeId,
  SlingshotSlot,
  TeamData,
  ThrowArc,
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
  onDetonateDynamite: (teamId: string, blockId: string) => Promise<boolean>;
  onBuyMaterial: (teamId: string, key: MaterialStockKey) => Promise<{ ok: boolean; message: string }>;
  onSetBuildMode: (teamId: string, mode: BuildMode) => void;
  onSetBlueprint: (teamId: string, blueprintId: string) => void;
  onStartTimer: (teamId: string, label: string, stage: number, durationSec: number) => void;
  onResolveTimer: (teamId: string, success: boolean) => void;
  onCastCaptainVote: (teamId: string, candidateUid: string) => void;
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

const GRAVITY_Y = -11;

const getResponsiveFov = (aspect: number) =>
  Math.min(82, Math.max(54, THREE.MathUtils.radToDeg(2 * Math.atan(0.86 / Math.max(0.5, aspect)))));

function computeSlotBasis(slot: SlingshotSlot) {
  const base = new THREE.Vector3(slot.position[0], 0, slot.position[2]);
  const yaw = slot.yaw;
  const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)).normalize();
  const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)).normalize();
  const anchor = base.clone().add(new THREE.Vector3(0, 1.12, 0));
  const launchOrigin = anchor.clone().addScaledVector(fwd, 0.24).add(new THREE.Vector3(0, 0.04, 0));
  const leftFork = new THREE.Vector3(-0.28, 1.25, 0)
    .applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw)
    .add(base);
  const rightFork = new THREE.Vector3(0.28, 1.25, 0)
    .applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw)
    .add(base);
  return { base, yaw, fwd, right, anchor, launchOrigin, leftFork, rightFork };
}

export const SlingshotArena3D: React.FC<SlingshotArena3DProps> = ({
  team,
  player,
  isSpectating,
  teamChat,
  cityChat,
  onLaunchBlock,
  onSyncBlocks,
  onReclaimFallen,
  onDetonateDynamite,
  onBuyMaterial,
  onSetBuildMode,
  onSetBlueprint,
  onStartTimer,
  onResolveTimer,
  onCastCaptainVote,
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

  const [selectedTool, setSelectedTool] = useState<MaterialStockKey>('brick_block');
  const [selectedMaterial, setSelectedMaterial] = useState<MaterialId>('brick');
  const [yawSteps, setYawSteps] = useState<number>(0);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('first_person');
  const [magnetStrength, setMagnetStrength] = useState<number>(75);
  const [magnetLinksCount, setMagnetLinksCount] = useState<number>(0);

  // Fine throw controls
  const [throwArc, setThrowArc] = useState<ThrowArc>('medium');
  const [manualPower, setManualPower] = useState<number>(48);
  const [manualSteerDeg, setManualSteerDeg] = useState<number>(0);
  const [manualPitchOffset, setManualPitchOffset] = useState<number>(0);

  // Drawers & Modals
  const [chatOpen, setChatOpen] = useState<boolean>(false);
  const [chatTab, setChatTab] = useState<'team' | 'city'>('team');
  const [chatInput, setChatInput] = useState('');
  const [inventoryOpen, setInventoryOpen] = useState<boolean>(true);
  const [blueprintModalOpen, setBlueprintModalOpen] = useState<boolean>(false);
  const [shopOpen, setShopOpen] = useState<boolean>(false);
  const [scoreLogsOpen, setScoreLogsOpen] = useState<boolean>(false);
  const [timerModalOpen, setTimerModalOpen] = useState<boolean>(false);
  const [blueprintVisible, setBlueprintVisible] = useState<boolean>(true);
  const [toast, setToast] = useState('');
  const [webglFailed, setWebglFailed] = useState(false);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  const [aimHud, setAimHud] = useState<{
    active: boolean;
    powerPct: number;
    yawDeg: number;
    pitchDeg: number;
    hitsBlueprint: boolean;
  }>({ active: false, powerPct: 48, yawDeg: 0, pitchDeg: 32, hitsBlueprint: false });

  const [fallenBlockIds, setFallenBlockIds] = useState<string[]>([]);

  const isCaptain = team.captainId === player.id;
  const isDynamiteSelected = selectedTool === 'dynamite';
  const activeShape: ShapeId = isDynamiteSelected ? 'cube' : selectedTool;
  const isMyTurn =
    !isSpectating &&
    (team.buildMode === 'free' ||
      !team.currentTurnPlayerId ||
      team.currentTurnPlayerId === player.id);

  const myMember = team.members.find((m) => m.id === player.id);
  const mySlingshotSlot = useMemo(() => {
    const assigned = team.slingshotSlots.find((s) => s.playerId === player.id);
    return assigned ?? team.slingshotSlots[0] ?? createDefaultSlingshotSlots()[0];
  }, [team.slingshotSlots, player.id]);

  const myBasis = useMemo(() => computeSlotBasis(mySlingshotSlot), [mySlingshotSlot]);

  const blueprintProgress = useMemo(
    () => getBlueprintSlotProgress(team.blueprintId, team.blocks),
    [team.blueprintId, team.blocks],
  );
  const activeBlueprint = BLUEPRINT_MAP[team.blueprintId] ?? BLUEPRINT_TEMPLATES[0];

  const milestones = useMemo(
    () => evaluateHouseMilestones(team.blocks, team.completedHouse),
    [team.blocks, team.completedHouse],
  );
  const completedMilestoneCount = milestones.filter((m) => m.completed).length;
  const houseProgressPct =
    blueprintProgress.total > 0
      ? Math.round((blueprintProgress.filled / blueprintProgress.total) * 100)
      : Math.round((completedMilestoneCount / milestones.length) * 100);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(''), 2600);
  };

  // Timer tick & automatic resolution when stage finishes or time expires
  useEffect(() => {
    if (!team.timer?.active) return;
    const iv = window.setInterval(() => {
      const now = Date.now();
      setNowTick(now);
      if (isCaptain && team.timer && team.timer.active && !team.timer.resolved) {
        if (now >= team.timer.endsAtMs) {
          onResolveTimer(team.id, false);
          soundEngine.playPenalty();
          showToast('Время вышло! Баллы списаны с капитана.');
        } else if (blueprintProgress.total > 0 && blueprintProgress.activeStage > team.timer.targetStage) {
          onResolveTimer(team.id, true);
          soundEngine.playScoreBonus();
          showToast('Этап построен вовремя! Бонусные очки начислены!');
        }
      }
    }, 1000);
    return () => clearInterval(iv);
  }, [team.timer, isCaptain, blueprintProgress.activeStage, blueprintProgress.total, team.id, onResolveTimer]);

  // Refs for Three.js + Cannon-es loop
  const worldRef = useRef<CANNON.World | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const foundationBodyRef = useRef<CANNON.Body | null>(null);
  const bankRef = useRef<MaterialBank | null>(null);
  const blueprintGroupRef = useRef<THREE.Group | null>(null);
  const slingshotVisualsGroupRef = useRef<THREE.Group | null>(null);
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
        lockedToFoundation: boolean;
      }
    >
  >(new Map());
  const lockLinksRef = useRef<Map<string, Set<string>>>(new Map());
  const lockConstraintsRef = useRef<{ idA: string; idB: string; constraint: CANNON.LockConstraint }[]>([]);
  const foundationConstraintsRef = useRef<Map<string, CANNON.LockConstraint>>(new Map());
  const dirtySyncIdsRef = useRef<Set<string>>(new Set());

  const liveConfigRef = useRef({
    selectedTool,
    activeShape,
    isDynamiteSelected,
    selectedMaterial,
    yawSteps,
    cameraPreset,
    magnetStrength,
    throwArc,
    manualPower,
    manualSteerDeg,
    manualPitchOffset,
    isSpectating,
    isMyTurn,
    team,
    player,
    myBasis,
    blueprintVisible,
  });
  liveConfigRef.current = {
    selectedTool,
    activeShape,
    isDynamiteSelected,
    selectedMaterial,
    yawSteps,
    cameraPreset,
    magnetStrength,
    throwArc,
    manualPower,
    manualSteerDeg,
    manualPitchOffset,
    isSpectating,
    isMyTurn,
    team,
    player,
    myBasis,
    blueprintVisible,
  };

  const aimStateRef = useRef({
    active: false,
    startX: 0,
    startY: 0,
    pullPos: myBasis.anchor.clone(),
    launchVel: new THREE.Vector3(0, 3.2, -4.5),
    powerPct: 48,
  });

  // Compute Launch Velocity from slot basis + power + steer + arc preset
  const computeLaunchVelocity = (
    powerNorm: number,
    steerDeg: number,
    pitchOffsetDeg: number,
    arc: ThrowArc,
  ): THREE.Vector3 => {
    const basis = liveConfigRef.current.myBasis;
    const clampedPower = THREE.MathUtils.clamp(powerNorm, 0.12, 1.0);
    // Notice: Reduced, realistic launch force tuned for 9m x 7m plot
    const forwardSpeed = 1.65 + clampedPower * 4.35;
    let baseVy = 2.4 + clampedPower * 2.4;
    if (arc === 'low') baseVy = 1.45 + clampedPower * 1.85;
    else if (arc === 'high') baseVy = 4.0 + clampedPower * 2.85;

    const pitchScale = 1 + THREE.MathUtils.clamp(pitchOffsetDeg, -12, 25) * 0.025;
    const vy = Math.max(1.1, baseVy * pitchScale);

    const steerRad = THREE.MathUtils.degToRad(steerDeg);
    const dir = basis.fwd
      .clone()
      .multiplyScalar(Math.cos(steerRad))
      .addScaledVector(basis.right, Math.sin(steerRad))
      .normalize();

    return new THREE.Vector3(dir.x * forwardSpeed, vy, dir.z * forwardSpeed);
  };

  // Update preview aim velocity when sliders/arc change while idle
  useEffect(() => {
    if (!aimStateRef.current.active) {
      aimStateRef.current.launchVel.copy(
        computeLaunchVelocity(manualPower / 100, manualSteerDeg, manualPitchOffset, throwArc),
      );
      aimStateRef.current.powerPct = manualPower;
    }
  }, [manualPower, manualSteerDeg, manualPitchOffset, throwArc, myBasis]);

  // BFS connectivity check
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

  const lockToFoundation = (blockId: string) => {
    const world = worldRef.current;
    const foundationBody = foundationBodyRef.current;
    const ent = blockEntitiesRef.current.get(blockId);
    if (!world || !foundationBody || !ent || ent.lockedToFoundation) return;

    // Make foundation blocks immovable on the slab while preserving rigid collision
    ent.body.velocity.set(0, 0, 0);
    ent.body.angularVelocity.set(0, 0, 0);
    ent.body.linearDamping = 0.72;
    ent.body.angularDamping = 0.88;
    const constraint = new CANNON.LockConstraint(ent.body, foundationBody, {
      maxForce: 1e7,
    });
    world.addConstraint(constraint);
    foundationConstraintsRef.current.set(blockId, constraint);
    ent.lockedToFoundation = true;
    ent.meta.isFoundation = true;
    ent.magnetEnabled = false;
    dirtySyncIdsRef.current.add(blockId);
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
      maxForce: 2e5,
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
    mesh.userData.blockId = block.id;
    mesh.traverse((child) => {
      child.userData.blockId = block.id;
    });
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
        soundEngine.playImpact(block.materialId as MaterialId, impactVel * 1.4);
      }
    });

    world.addBody(body);
    blockEntitiesRef.current.set(block.id, {
      mesh,
      body,
      meta: { ...block },
      spawnedAtMs: performance.now(),
      magnetEnabled: isFreshLaunch,
      lockedToFoundation: false,
    });

    if (block.isFoundation && block.onPlot) {
      lockToFoundation(block.id);
    }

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

    const fCons = foundationConstraintsRef.current.get(blockId);
    if (fCons) {
      world.removeConstraint(fCons);
      foundationConstraintsRef.current.delete(blockId);
    }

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

  // Register live remote handlers
  useEffect(() => {
    registerRemoteHandlers({
      onRemoteLaunch: (tId, block) => {
        if (tId !== liveConfigRef.current.team.id) return;
        spawnEntity(block, false);
        soundEngine.playLaunch(0.65);
      },
      onRemoteSync: (tId, blocks) => {
        if (tId !== liveConfigRef.current.team.id) return;
        const incomingIds = new Set(blocks.map((b) => b.id));
        for (const existingId of Array.from(blockEntitiesRef.current.keys())) {
          if (!incomingIds.has(existingId)) {
            removeEntity(existingId);
          }
        }
        for (const b of blocks) {
          const ent = blockEntitiesRef.current.get(b.id);
          if (!ent) {
            spawnEntity(b, false);
          } else if (b.settled || b.ownerId !== liveConfigRef.current.player.id) {
            ent.body.position.set(...b.position);
            ent.body.quaternion.set(...b.quaternion);
            ent.meta.settled = b.settled;
            ent.meta.onPlot = b.onPlot;
            ent.meta.blueprintSlotId = b.blueprintSlotId ?? null;
            if (b.isFoundation && b.onPlot && !ent.lockedToFoundation) {
              lockToFoundation(b.id);
            }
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
        if (tId !== liveConfigRef.current.team.id) return;
        removeEntity(blockId);
      },
    });
  }, [registerRemoteHandlers]);

  // Rebuild Transparent 3D Blueprint Overlay & Targets whenever blueprint or placed blocks change
  useEffect(() => {
    const bpGroup = blueprintGroupRef.current;
    if (!bpGroup) return;
    while (bpGroup.children.length > 0) {
      const ch = bpGroup.children.pop()!;
      bpGroup.remove(ch);
    }
    if (!blueprintVisible || activeBlueprint.slots.length === 0) return;

    const filledIds = blueprintProgress.filledSlotIds;
    for (const slot of activeBlueprint.slots) {
      const elDef = ELEMENT_MAP[slot.shapeId] ?? ELEMENT_MAP.cube;
      const [w, h, d] = elDef.size;
      const isFilled = filledIds.has(slot.id);
      const isTargetStage = !isFilled && slot.stage === blueprintProgress.activeStage;

      const slotObj = new THREE.Group();
      slotObj.position.set(...slot.position);
      slotObj.rotation.y = THREE.MathUtils.degToRad(slot.yawDeg);

      // Transparent fill rendered OVER materials (renderOrder 5, depthWrite false)
      const boxGeo = new THREE.BoxGeometry(w, h, d);
      const fillMat = new THREE.MeshBasicMaterial({
        color: isFilled ? '#68D33B' : isTargetStage ? '#48C9D8' : '#7548E8',
        transparent: true,
        opacity: isFilled ? 0.08 : isTargetStage ? 0.26 : 0.12,
        depthWrite: false,
      });
      const fillMesh = new THREE.Mesh(boxGeo, fillMat);
      fillMesh.renderOrder = 5;
      slotObj.add(fillMesh);

      // Crisp blueprint wireframe outline visible OVER placed blocks
      const edgeGeo = new THREE.EdgesGeometry(boxGeo);
      const edgeMat = new THREE.LineBasicMaterial({
        color: isFilled ? '#68D33B' : isTargetStage ? '#B7F542' : '#7DD3FC',
        transparent: true,
        opacity: isFilled ? 0.45 : isTargetStage ? 0.95 : 0.55,
        depthTest: false,
      });
      const edges = new THREE.LineSegments(edgeGeo, edgeMat);
      edges.renderOrder = 6;
      slotObj.add(edges);

      // Visible Bullseye Target ("мишень") on active buildable slots
      if (isTargetStage) {
        const ringOuter = new THREE.Mesh(
          new THREE.RingGeometry(0.14, 0.22, 24),
          new THREE.MeshBasicMaterial({
            color: '#FFB83D',
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.95,
            depthTest: false,
          }),
        );
        ringOuter.renderOrder = 7;
        ringOuter.userData.isTarget = true;

        const ringInner = new THREE.Mesh(
          new THREE.CircleGeometry(0.075, 16),
          new THREE.MeshBasicMaterial({
            color: '#D95B4D',
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.95,
            depthTest: false,
          }),
        );
        ringInner.renderOrder = 8;
        slotObj.add(ringOuter, ringInner);
      }

      bpGroup.add(slotObj);
    }
  }, [activeBlueprint, blueprintProgress, blueprintVisible]);

  // Rebuild all team slingshot stations around the plot when slots change
  useEffect(() => {
    const group = slingshotVisualsGroupRef.current;
    if (!group) return;
    while (group.children.length > 0) {
      const ch = group.children.pop()!;
      group.remove(ch);
    }

    const forkMat = new THREE.MeshStandardMaterial({ color: '#A96D43', roughness: 0.65 });
    const bandMat = new THREE.MeshStandardMaterial({ color: '#FFB83D', roughness: 0.35 });

    for (const slot of team.slingshotSlots) {
      const occupant = team.members.find((m) => m.id === slot.playerId);
      const isMine = slot.id === mySlingshotSlot.id;
      const trimColor = occupant?.color ?? (isMine ? player.color : '#7548E8');
      const trimMat = new THREE.MeshStandardMaterial({ color: trimColor, roughness: 0.4 });

      const station = new THREE.Group();
      station.position.set(slot.position[0], 0, slot.position[2]);
      station.rotation.y = slot.yaw;

      const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 0.14, 16), trimMat);
      pedestal.position.set(0, 0.07, 0);
      pedestal.castShadow = true;
      pedestal.receiveShadow = true;

      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.105, 0.66, 12), forkMat);
      stem.position.set(0, 0.45, 0);
      stem.castShadow = true;

      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.1, 12), trimMat);
      collar.position.set(0, 0.76, 0);

      const leftArm = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 0.56, 12), forkMat);
      leftArm.position.set(-0.16, 1.01, 0);
      leftArm.rotation.z = 0.45;
      leftArm.castShadow = true;

      const rightArm = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 0.56, 12), forkMat);
      rightArm.position.set(0.16, 1.01, 0);
      rightArm.rotation.z = -0.45;
      rightArm.castShadow = true;

      const leftCap = new THREE.Mesh(new THREE.SphereGeometry(0.062, 10, 10), trimMat);
      leftCap.position.set(-0.28, 1.25, 0);
      const rightCap = new THREE.Mesh(new THREE.SphereGeometry(0.062, 10, 10), trimMat);
      rightCap.position.set(0.28, 1.25, 0);

      station.add(pedestal, stem, collar, leftArm, rightArm, leftCap, rightCap);

      // Teammate stations show static relaxed rubber bands; local player station uses animated bands
      if (!isMine) {
        const bL = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.28, 6), bandMat);
        bL.position.set(-0.14, 1.18, 0);
        bL.rotation.z = 1.15;
        const bR = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.28, 6), bandMat);
        bR.position.set(0.14, 1.18, 0);
        bR.rotation.z = -1.15;
        station.add(bL, bR);
      }

      group.add(station);
    }
  }, [team.slingshotSlots, team.members, mySlingshotSlot.id, player.color]);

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
    rendererRef.current = renderer;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2),
    );
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const initW = Math.max(1, container.clientWidth);
    const initH = Math.max(1, container.clientHeight);
    renderer.setSize(initW, initH);
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglFailed(true);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#77C6FA');
    scene.fog = new THREE.Fog('#AEE1FC', 26, 80);
    sceneRef.current = scene;

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const aspect = initW / initH;
    const camera = new THREE.PerspectiveCamera(
      getResponsiveFov(aspect),
      aspect,
      0.1,
      140,
    );
    cameraRef.current = camera;

    const initBasis = liveConfigRef.current.myBasis;
    camera.position
      .copy(initBasis.base)
      .addScaledVector(initBasis.fwd, -6.0)
      .addScaledVector(initBasis.right, 2.0)
      .add(new THREE.Vector3(0, 2.3, 0));
    camera.lookAt(
      initBasis.right.x * 0.3,
      0.7,
      initBasis.right.z * 0.3,
    );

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

    // Cannon-es World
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
          friction: Math.max(0.75, def.friction),
          restitution: def.restitution * 0.6,
        }),
      );
      for (const [mId2, cMat2] of Object.entries(cMats) as [MaterialId, CANNON.Material][]) {
        const def2 = MATERIAL_3D_MAP[mId2];
        world.addContactMaterial(
          new CANNON.ContactMaterial(cMat, cMat2, {
            friction: (def.friction + def2.friction) / 2,
            restitution: Math.min(0.35, (def.restitution + def2.restitution) / 2),
          }),
        );
      }
    }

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
    foundationBodyRef.current = foundationBody;

    // Visual Terrain & Foundation Slab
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

    // Groups for Blueprint Overlay & Team Slingshots
    const bpGroup = new THREE.Group();
    scene.add(bpGroup);
    blueprintGroupRef.current = bpGroup;

    const slingshotStationsGroup = new THREE.Group();
    scene.add(slingshotStationsGroup);
    slingshotVisualsGroupRef.current = slingshotStationsGroup;

    // Animated rubber bands for local player's slingshot
    const activeBandMat = new THREE.MeshStandardMaterial({ color: '#FFB83D', roughness: 0.35 });
    const bandLeft = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 1, 8), activeBandMat);
    const bandRight = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 1, 8), activeBandMat);
    scene.add(bandLeft, bandRight);

    // Loaded Preview Mesh inside local player's slingshot pouch
    const buildPreviewMesh = (tool: MaterialStockKey, matId: MaterialId, playerClr: string) => {
      if (tool === 'dynamite') {
        const g = new THREE.Group();
        const cyl = new THREE.Mesh(
          new THREE.CylinderGeometry(0.11, 0.11, 0.42, 12),
          new THREE.MeshStandardMaterial({ color: '#D95B4D', roughness: 0.5 }),
        );
        cyl.rotation.z = Math.PI / 2;
        const band = new THREE.Mesh(
          new THREE.CylinderGeometry(0.115, 0.115, 0.08, 12),
          new THREE.MeshStandardMaterial({ color: '#1E293B', roughness: 0.4 }),
        );
        band.rotation.z = Math.PI / 2;
        const spark = new THREE.Mesh(
          new THREE.SphereGeometry(0.06, 8, 8),
          new THREE.MeshBasicMaterial({ color: '#FFB83D' }),
        );
        spark.position.set(0.24, 0.05, 0);
        g.add(cyl, band, spark);
        return g;
      }
      const m = createElementMesh3D(tool, matId, bank, playerClr);
      m.scale.setScalar(0.66);
      return m;
    };

    let loadedPreviewMesh = buildPreviewMesh(
      liveConfigRef.current.selectedTool,
      liveConfigRef.current.selectedMaterial,
      player.color,
    );
    loadedPreviewMesh.position.copy(initBasis.anchor);
    scene.add(loadedPreviewMesh);
    let lastPreviewKey = `${liveConfigRef.current.selectedTool}:${liveConfigRef.current.selectedMaterial}:${liveConfigRef.current.yawSteps}`;

    // Dashed Trajectory Line & Landing Target Ring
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
    for (let i = 0; i < 32; i++) {
      const dm = new THREE.Mesh(dashGeo, i % 2 === 0 ? dashMatLime : dashMatWhite);
      dm.visible = false;
      scene.add(dm);
      trajDashes.push(dm);
    }

    const targetRingMat = new THREE.MeshBasicMaterial({
      color: '#B7F542',
      side: THREE.DoubleSide,
    });
    const targetRing = new THREE.Mesh(new THREE.RingGeometry(0.24, 0.42, 24), targetRingMat);
    targetRing.rotation.x = -Math.PI / 2;
    targetRing.visible = false;
    scene.add(targetRing);

    const magnetRing = new THREE.Mesh(
      new THREE.RingGeometry(0.16, 0.28, 20),
      new THREE.MeshBasicMaterial({ color: '#48C9D8', side: THREE.DoubleSide }),
    );
    magnetRing.visible = false;
    scene.add(magnetRing);

    const magnetTether = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.025, 1, 8),
      new THREE.MeshBasicMaterial({ color: '#48C9D8' }),
    );
    magnetTether.visible = false;
    scene.add(magnetTether);

    // Spawn existing team blocks on mount
    lockLinksRef.current.clear();
    lockConstraintsRef.current = [];
    foundationConstraintsRef.current.clear();
    setMagnetLinksCount(0);
    for (const b of team.blocks) {
      spawnEntity(b, false);
    }

    if (!isSoftwareGl) renderer.compile(scene, camera);

    const onResize = () => {
      if (!container) return;
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      const asp = w / h;
      camera.fov = getResponsiveFov(asp);
      camera.aspect = asp;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);
    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(onResize);
      resizeObserver.observe(container);
    }

    const _upVec = new THREE.Vector3(0, 1, 0);
    const _fwdVec = new THREE.Vector3(0, 0, 1);
    const _dirL = new THREE.Vector3();
    const _camTarget = new THREE.Vector3();
    const _camLook = new THREE.Vector3();
    const _currLook = new THREE.Vector3(0, 0.7, 0);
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
      const basis = cfg.myBasis;

      // Animate blueprint bullseye targets
      if (blueprintGroupRef.current) {
        blueprintGroupRef.current.traverse((obj) => {
          if (obj.userData.isTarget) {
            obj.lookAt(camera.position);
            const s = 0.92 + Math.sin(elapsed * 6) * 0.14;
            obj.scale.setScalar(s);
          }
        });
      }

      // 1. Blueprint Slot Magnetism + Foundation Pad Magnetism/Lock + Neighbor Magnetism
      let activeMagnetVisual = false;
      const bp = BLUEPRINT_MAP[cfg.team.blueprintId];
      const bpProg = getBlueprintSlotProgress(cfg.team.blueprintId, cfg.team.blocks);
      const strengthNorm = cfg.magnetStrength / 100;
      const snapDist = 0.22 + 0.14 * strengthNorm;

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

      for (const [idA, entA] of blockEntitiesRef.current.entries()) {
        if (!entA.magnetEnabled) continue;
        if (nowMs - entA.spawnedAtMs < 130) continue;

        const bx = entA.body.position.x;
        const by = entA.body.position.y;
        const bz = entA.body.position.z;
        const speed = entA.body.velocity.length();
        const inPlotXY = Math.abs(bx) <= 4.45 && Math.abs(bz) <= 3.45;

        // A) Strong Foundation Lock: if block touches/settles on concrete slab (y <= 0.85)
        const elHeight = ELEMENT_MAP[entA.meta.shapeId]?.size[1] ?? 0.5;
        const expectedGroundY = 0.4 + elHeight / 2;
        if (
          inPlotXY &&
          !entA.lockedToFoundation &&
          by <= expectedGroundY + 0.24 &&
          by >= 0.36 &&
          speed < 3.6
        ) {
          // Check if there is an open foundation blueprint slot nearby
          let snappedToBp = false;
          if (bp && bp.slots.length > 0) {
            for (const slot of bp.slots) {
              if (!slot.isFoundation || bpProg.filledSlotIds.has(slot.id)) continue;
              const d = Math.hypot(bx - slot.position[0], bz - slot.position[2]);
              if (d < 0.85) {
                entA.body.position.set(slot.position[0], slot.position[1], slot.position[2]);
                const q = new THREE.Quaternion().setFromEuler(
                  new THREE.Euler(0, THREE.MathUtils.degToRad(slot.yawDeg), 0),
                );
                entA.body.quaternion.set(q.x, q.y, q.z, q.w);
                entA.meta.blueprintSlotId = slot.id;
                entA.meta.accuracyBonus = slot.points;
                snappedToBp = true;
                break;
              }
            }
          }
          if (!snappedToBp) {
            // Keep level flat on foundation concrete slab
            const euler = new THREE.Euler().setFromQuaternion(
              new THREE.Quaternion(
                entA.body.quaternion.x,
                entA.body.quaternion.y,
                entA.body.quaternion.z,
                entA.body.quaternion.w,
              ),
              'YXZ',
            );
            const flatQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, euler.y, 0));
            entA.body.position.y = expectedGroundY;
            entA.body.quaternion.set(flatQ.x, flatQ.y, flatQ.z, flatQ.w);
          }
          lockToFoundation(idA);
          soundEngine.playMagnetSnap();
          continue;
        }

        // B) Blueprint Target Magnetism for upper layers
        if (cfg.magnetStrength > 0 && bp && bp.slots.length > 0) {
          let bestSlot = null;
          let bestSlotDist = 0.72;
          for (const slot of bp.slots) {
            if (bpProg.filledSlotIds.has(slot.id)) continue;
            if (slot.shapeId !== entA.meta.shapeId) continue;
            const d = Math.hypot(
              bx - slot.position[0],
              by - slot.position[1],
              bz - slot.position[2],
            );
            if (d < bestSlotDist) {
              bestSlotDist = d;
              bestSlot = slot;
            }
          }
          if (bestSlot) {
            const targetQ = new THREE.Quaternion().setFromEuler(
              new THREE.Euler(0, THREE.MathUtils.degToRad(bestSlot.yawDeg), 0),
            );
            if (bestSlotDist <= 0.34 && speed < 8.5) {
              entA.body.position.set(...bestSlot.position);
              entA.body.quaternion.set(targetQ.x, targetQ.y, targetQ.z, targetQ.w);
              entA.body.velocity.scale(0.15, entA.body.velocity);
              entA.body.angularVelocity.set(0, 0, 0);
              entA.meta.blueprintSlotId = bestSlot.id;
              entA.meta.accuracyBonus = bestSlot.points;
              if (bestSlot.isFoundation) {
                lockToFoundation(idA);
              }
              soundEngine.playScoreBonus();
            } else {
              _magForce.set(
                bestSlot.position[0] - bx,
                bestSlot.position[1] - by,
                bestSlot.position[2] - bz,
              );
              _magForce.normalize();
              const pull = (16 + 38 * strengthNorm) * entA.body.mass;
              _cannonForceVec.set(_magForce.x * pull, _magForce.y * pull, _magForce.z * pull);
              entA.body.applyForce(_cannonForceVec, entA.body.position);
            }
          }
        }

        // C) Neighbor Socket Magnetic Attraction & LockConstraint
        if (cfg.magnetStrength > 0 && blockEntitiesRef.current.size >= 2) {
          if ((lockLinksRef.current.get(idA)?.size ?? 0) > 0) {
            entA.magnetEnabled = false;
            continue;
          }
          if (by < 0.3 && speed < 0.4) continue;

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

          if (!activeMagnetVisual) {
            activeMagnetVisual = true;
            magnetRing.visible = true;
            magnetRing.position.copy(target.socketWorldPos);
            _magNormal.copy(target.socketWorldNormal).normalize();
            magnetRing.quaternion.setFromUnitVectors(_fwdVec, _magNormal);
            magnetRing.scale.setScalar(0.95 + Math.sin(elapsed * 14) * 0.15);

            _magPosA.set(bx, by, bz);
            updateBand(magnetTether, _magPosA, target.socketWorldPos);
            magnetTether.visible = true;
          }

          _magRelVel.set(
            entA.body.velocity.x - partnerEnt.body.velocity.x,
            entA.body.velocity.y - partnerEnt.body.velocity.y,
            entA.body.velocity.z - partnerEnt.body.velocity.z,
          );
          const relSpeed = _magRelVel.length();

          if (target.distance <= snapDist && relSpeed < 9.5) {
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
              partnerEnt.body.velocity.x * 0.4,
              partnerEnt.body.velocity.y * 0.4,
              partnerEnt.body.velocity.z * 0.4,
            );
            entA.body.angularVelocity.set(0, 0, 0);

            if (linkTwoBlocks(idA, target.partnerId, true)) {
              entA.magnetEnabled = false;
              soundEngine.playMagnetSnap();
              magnetFlashUntil = nowMs + 260;
            }
          } else {
            const magnetRange = 0.55 + 0.53 * strengthNorm;
            const prox = THREE.MathUtils.clamp(1 - target.distance / magnetRange, 0.08, 1);
            _magForce.set(
              target.targetCenterPos.x - bx,
              target.targetCenterPos.y - by,
              target.targetCenterPos.z - bz,
            );
            _magForce.normalize();

            const pullAccel = (14 + 42 * strengthNorm) * prox * entA.body.mass;
            _cannonForceVec.set(
              _magForce.x * pullAccel - _magRelVel.x * 2.4 * entA.body.mass * strengthNorm,
              _magForce.y * pullAccel - _magRelVel.y * 1.8 * entA.body.mass * strengthNorm,
              _magForce.z * pullAccel - _magRelVel.z * 2.4 * entA.body.mass * strengthNorm,
            );
            entA.body.applyForce(_cannonForceVec, entA.body.position);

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

      // 2. Step Physics
      world.step(1 / 60, dt, 4);

      // 3. Sync Cannon bodies -> Three meshes & Detect Plot Settlement
      const fallen: string[] = [];
      for (const [id, ent] of blockEntitiesRef.current.entries()) {
        ent.mesh.position.set(ent.body.position.x, ent.body.position.y, ent.body.position.z);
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
      if (syncCounter % 18 === 0) {
        setFallenBlockIds((prev) =>
          prev.length === fallen.length && prev.every((v, i) => v === fallen[i]) ? prev : fallen,
        );
        const toSync: PlacedBlock3D[] = [];
        for (const id of dirtySyncIdsRef.current) {
          const ent = blockEntitiesRef.current.get(id);
          if (ent) toSync.push({ ...ent.meta });
        }
        dirtySyncIdsRef.current.clear();
        if (toSync.length > 0 && !cfg.isSpectating) {
          onSyncBlocks(cfg.team.id, toSync);
        }
      }

      // 4. First-Person Left Slingshot Camera Framing (works for ANY corner or side!)
      const preset = cfg.cameraPreset;
      if (preset === 'first_person') {
        _camTarget
          .copy(basis.base)
          .addScaledVector(basis.fwd, -6.0)
          .addScaledVector(basis.right, 2.0)
          .add(new THREE.Vector3(0, 2.3, 0));
        _camLook.set(basis.right.x * 0.3, 0.7, basis.right.z * 0.3);
      } else if (preset === 'side') {
        _camTarget.set(9.4, 3.8, 4.8);
        _camLook.set(0, 1.0, 0);
      } else {
        _camTarget.set(0, 11.4, 5.2);
        _camLook.set(0, 0.4, 0);
      }
      camera.position.x = THREE.MathUtils.damp(camera.position.x, _camTarget.x, 5, dt);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, _camTarget.y, 5, dt);
      camera.position.z = THREE.MathUtils.damp(camera.position.z, _camTarget.z, 5, dt);
      _currLook.x = THREE.MathUtils.damp(_currLook.x, _camLook.x, 5, dt);
      _currLook.y = THREE.MathUtils.damp(_currLook.y, _camLook.y, 5, dt);
      _currLook.z = THREE.MathUtils.damp(_currLook.z, _camLook.z, 5, dt);
      camera.lookAt(_currLook);

      // 5. Update Preview Mesh, Bands & Trajectory Line
      const previewKey = `${cfg.selectedTool}:${cfg.selectedMaterial}:${cfg.yawSteps}`;
      if (previewKey !== lastPreviewKey) {
        scene.remove(loadedPreviewMesh);
        loadedPreviewMesh = buildPreviewMesh(cfg.selectedTool, cfg.selectedMaterial, cfg.player.color);
        scene.add(loadedPreviewMesh);
        lastPreviewKey = previewKey;
      }

      const stockCount = cfg.team.materials[cfg.selectedTool] ?? 0;
      const showSling = !cfg.isSpectating && preset === 'first_person';
      loadedPreviewMesh.visible = showSling && stockCount > 0 && cfg.isMyTurn;

      const aim = aimStateRef.current;
      const activeVel = aim.active
        ? aim.launchVel
        : computeLaunchVelocity(cfg.manualPower / 100, cfg.manualSteerDeg, cfg.manualPitchOffset, cfg.throwArc);

      if (showSling && cfg.isMyTurn && !cfg.isDynamiteSelected) {
        const pullPos = aim.active ? aim.pullPos : _idlePos.copy(basis.anchor);
        if (!aim.active) pullPos.y += Math.sin(elapsed * 2.5) * 0.04;
        loadedPreviewMesh.position.copy(pullPos);
        loadedPreviewMesh.rotation.set(0, basis.yaw + (cfg.yawSteps * Math.PI) / 4, 0);
        updateBand(bandLeft, basis.leftFork, pullPos);
        updateBand(bandRight, basis.rightFork, pullPos);

        // Draw crisp dashed trajectory (even when hovering/adjusting sliders so user sees exact aim!)
        let hasHit = false;
        for (let i = 0; i < trajDashes.length; i++) {
          const t = (i + 1) * 0.036;
          const px = basis.launchOrigin.x + activeVel.x * t;
          const py = basis.launchOrigin.y + activeVel.y * t + 0.5 * GRAVITY_Y * t * t;
          const pz = basis.launchOrigin.z + activeVel.z * t;
          if (py < 0.42 && !hasHit) {
            hasHit = true;
            _hitPoint.set(px, 0.44, pz);
          }
          const dash = trajDashes[i];
          dash.visible = py >= 0.4 && (aim.active || i < 24);
          if (dash.visible) {
            _trajPos.set(px, py, pz);
            _trajTan.set(activeVel.x, activeVel.y + GRAVITY_Y * t, activeVel.z).normalize();
            dash.position.copy(_trajPos);
            dash.quaternion.setFromUnitVectors(_fwdVec, _trajTan);
          }
        }
        if (hasHit) {
          targetRing.visible = true;
          targetRing.position.copy(_hitPoint);
          targetRing.scale.setScalar(0.9 + Math.sin(elapsed * 8) * 0.1);
          const nearBpTarget = bp?.slots.some(
            (sl) =>
              !bpProg.filledSlotIds.has(sl.id) &&
              Math.hypot(_hitPoint.x - sl.position[0], _hitPoint.z - sl.position[2]) < 0.72,
          );
          targetRingMat.color.set(nearBpTarget ? '#FFB83D' : '#B7F542');
        } else {
          targetRing.visible = false;
        }
      } else {
        _idlePos.copy(basis.anchor);
        loadedPreviewMesh.position.copy(_idlePos);
        updateBand(bandLeft, basis.leftFork, _idlePos);
        updateBand(bandRight, basis.rightFork, _idlePos);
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
      resizeObserver?.disconnect();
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
      targetRingMat.dispose();
      activeBandMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      blockEntitiesRef.current.clear();
      lockLinksRef.current.clear();
      lockConstraintsRef.current = [];
      foundationConstraintsRef.current.clear();
    };
  }, [team.id]);

  // Execute block launch from either pointer release or precision "Запуск!" button
  const fireSlingshot = (launchVel: THREE.Vector3, powerPct: number) => {
    const cfg = liveConfigRef.current;
    if (cfg.isSpectating || !cfg.isMyTurn || cfg.isDynamiteSelected) return;
    if ((cfg.team.materials[cfg.selectedTool] ?? 0) <= 0) {
      showToast('Запас элемента закончился! Купите в магазине или соберите упавшие.');
      return;
    }

    const id = `blk3d-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const q = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(0, cfg.myBasis.yaw + (cfg.yawSteps * Math.PI) / 4, 0),
    );
    const newBlock: PlacedBlock3D = {
      id,
      teamId: cfg.team.id,
      shapeId: cfg.activeShape,
      materialId: cfg.selectedMaterial,
      position: [
        cfg.myBasis.launchOrigin.x,
        cfg.myBasis.launchOrigin.y,
        cfg.myBasis.launchOrigin.z,
      ],
      quaternion: [q.x, q.y, q.z, q.w],
      ownerId: cfg.player.id,
      ownerName: cfg.player.name,
      ownerColor: cfg.player.color,
      settled: false,
      onPlot: false,
      isFoundation: false,
      magnetLinks: [],
      blueprintSlotId: null,
      accuracyBonus: 0,
      createdAt: Date.now(),
    };

    spawnEntity(newBlock, true);
    const ent = blockEntitiesRef.current.get(id);
    if (ent) {
      ent.body.velocity.set(launchVel.x, launchVel.y, launchVel.z);
      ent.body.angularVelocity.set(
        (Math.random() - 0.5) * 0.28,
        (Math.random() - 0.5) * 0.16,
        (Math.random() - 0.5) * 0.28,
      );
    }

    soundEngine.playLaunch(powerPct / 100);
    onLaunchBlock(newBlock);
  };

  // Pointer Controls: supports BOTH Slingshot Pull-Aim AND Dynamite Single-Block Targeting!
  const handlePointerDown = async (e: React.PointerEvent<HTMLDivElement>) => {
    const cfg = liveConfigRef.current;
    if (cfg.isSpectating) return;

    // Dynamite mode: raycast single misplaced block and remove ONLY that block
    if (cfg.isDynamiteSelected) {
      const renderer = rendererRef.current;
      const camera = cameraRef.current;
      if (!renderer || !camera) return;
      if ((cfg.team.materials.dynamite ?? 0) <= 0) {
        showToast('Динамит закончился! Докупите в магазине.');
        return;
      }
      const rect = renderer.domElement.getBoundingClientRect();
      const mouse = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1,
      );
      const ray = new THREE.Raycaster();
      ray.setFromCamera(mouse, camera);
      const meshes = Array.from(blockEntitiesRef.current.values()).map((ent) => ent.mesh);
      const hits = ray.intersectObjects(meshes, true);
      if (hits.length > 0) {
        let obj: THREE.Object3D | null = hits[0].object;
        while (obj && !obj.userData.blockId) obj = obj.parent;
        const targetId = obj?.userData.blockId as string | undefined;
        if (targetId) {
          const ok = await onDetonateDynamite(cfg.team.id, targetId);
          if (ok) {
            removeEntity(targetId);
            soundEngine.playDynamite();
            showToast('Динамит точечно удалил 1 блок! Постройка сохранена.');
          }
        }
      } else {
        showToast('Нажмите на неверный блок на участке, чтобы удалить только его.');
      }
      return;
    }

    if (!cfg.isMyTurn) {
      const turnMember = cfg.team.members.find((m) => m.id === cfg.team.currentTurnPlayerId);
      showToast(`Сейчас ход игрока ${turnMember?.name ?? '...'}`);
      return;
    }
    if ((cfg.team.materials[cfg.selectedTool] ?? 0) <= 0) {
      showToast('Этот элемент закончился! Откройте Магазин или соберите упавшие.');
      return;
    }
    if (cameraPreset !== 'first_person') {
      setCameraPreset('first_person');
    }

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore unsupported touch pointer capture
    }
    aimStateRef.current.active = true;
    aimStateRef.current.startX = e.clientX;
    aimStateRef.current.startY = e.clientY;
    aimStateRef.current.pullPos.copy(cfg.myBasis.anchor);
    setAimHud({
      active: true,
      powerPct: manualPower,
      yawDeg: manualSteerDeg,
      pitchDeg: 30,
      hitsBlueprint: false,
    });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!aimStateRef.current.active) return;
    const cfg = liveConfigRef.current;
    const basis = cfg.myBasis;
    const dx = e.clientX - aimStateRef.current.startX;
    const dy = e.clientY - aimStateRef.current.startY;

    const pullRight = THREE.MathUtils.clamp(dx / 120, -1.25, 1.25);
    const pullDown = THREE.MathUtils.clamp(dy / 115, 0.05, 1.45);
    const powerNorm = THREE.MathUtils.clamp((pullDown - 0.05) / 1.4, 0.14, 1);

    aimStateRef.current.pullPos
      .copy(basis.anchor)
      .addScaledVector(basis.right, pullRight * 0.26)
      .addScaledVector(basis.fwd, -pullDown * 0.42)
      .add(new THREE.Vector3(0, -pullDown * 0.24, 0));

    const steerDeg = -pullRight * 34;
    const vel = computeLaunchVelocity(powerNorm, steerDeg, cfg.manualPitchOffset, cfg.throwArc);
    aimStateRef.current.launchVel.copy(vel);
    aimStateRef.current.powerPct = Math.round(powerNorm * 100);

    setManualPower(Math.round(powerNorm * 100));
    setManualSteerDeg(Math.round(steerDeg));

    const pitchDeg = Math.round((Math.atan2(vel.y, Math.hypot(vel.x, vel.z)) * 180) / Math.PI);
    setAimHud({
      active: true,
      powerPct: Math.round(powerNorm * 100),
      yawDeg: Math.round(steerDeg),
      pitchDeg,
      hitsBlueprint: false,
    });
  };

  const handlePointerUp = () => {
    if (!aimStateRef.current.active) return;
    const { powerPct, launchVel } = aimStateRef.current;
    aimStateRef.current.active = false;
    setAimHud((prev) => ({ ...prev, active: false }));

    if (powerPct < 15) return;
    fireSlingshot(launchVel, powerPct);
  };

  const handleReclaimAllFallen = () => {
    if (fallenBlockIds.length === 0) return;
    for (const id of fallenBlockIds) {
      const ent = blockEntitiesRef.current.get(id);
      if (ent) {
        removeEntity(id);
        onReclaimFallen(team.id, id);
      }
    }
    soundEngine.playChime();
    showToast(`Возвращено в запас команды: ${fallenBlockIds.length} эл.`);
    setFallenBlockIds([]);
  };

  const handleLoadNextBlueprintSlot = () => {
    if (!blueprintProgress.nextSlot) {
      showToast('Все детали чертежа уже установлены!');
      return;
    }
    const sl = blueprintProgress.nextSlot;
    setSelectedTool(sl.shapeId);
    setSelectedMaterial(sl.materialId);
    setYawSteps(Math.round(sl.yawDeg / 45));
    soundEngine.playPlace(true);
    showToast(`Заряжено по чертежу: ${sl.label}`);
  };

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    onSendChat(chatTab, chatInput.trim(), chatTab === 'team' ? team.id : undefined);
    setChatInput('');
  };

  const activeElement = ELEMENT_MAP[activeShape];
  const activeStock = team.materials[selectedTool] ?? 0;
  const activeMessages = chatTab === 'team' ? teamChat : cityChat;
  const liked = team.likes.includes(player.id);
  const voted = team.votes.includes(player.id);
  const turnMember = team.members.find((m) => m.id === team.currentTurnPlayerId);

  const timerSecondsLeft = team.timer?.active
    ? Math.max(0, Math.ceil((team.timer.endsAtMs - nowTick) / 1000))
    : 0;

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
        onPointerCancel={handlePointerUp}
        className={`absolute inset-0 z-0 game-canvas-surface touch-none ${
          isDynamiteSelected ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
        }`}
      />

      {/* Toast */}
      {toast && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-50 px-5 py-2.5 rounded-2xl bg-[#7548E8] text-white font-display font-bold text-sm shadow-[0_4px_0_#4F25B8] pointer-events-none text-center max-w-md">
          {toast}
        </div>
      )}

      {/* TOP COMPACT HUD */}
      <header className="relative z-10 px-3 sm:px-5 pt-3 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        <div className="flex flex-wrap items-center gap-2 pointer-events-auto">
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
            <span className="font-display font-extrabold text-xs sm:text-sm text-[#2E1065] truncate max-w-[120px] sm:max-w-[180px]">
              {team.name}
            </span>
            <span className="font-mono text-xs font-extrabold text-[#7548E8] tabular-nums">
              {houseProgressPct}%
            </span>
          </div>

          {/* Personal & Team Points Badge */}
          <div className="h-10 px-3 rounded-2xl bg-[#F5E8D0]/[0.94] border-2 border-white flex items-center gap-2 shadow-[0_4px_0_rgba(117,72,232,0.18)]">
            <span className="text-[11px] font-bold text-slate-600">Баллы:</span>
            <span className="font-mono text-xs font-black text-[#7548E8] tabular-nums">
              {myMember ? myMember.score : player.points}
            </span>
            <span className="text-slate-300">|</span>
            <span className="font-mono text-xs font-extrabold text-[#2E1065] tabular-nums">
              Команда: {team.score}
            </span>
          </div>

          {/* Build Mode & Turn Indicator */}
          {!isSpectating && (
            <div className="h-10 px-2.5 rounded-2xl bg-[#F5E8D0]/[0.94] border-2 border-white flex items-center gap-2 shadow-[0_4px_0_rgba(117,72,232,0.18)]">
              {isCaptain ? (
                <button
                  onClick={() =>
                    onSetBuildMode(team.id, team.buildMode === 'free' ? 'turn_based' : 'free')
                  }
                  title="Переключить режим строительства команды"
                  className="font-display text-xs font-extrabold text-[#7548E8] hover:underline cursor-pointer"
                >
                  {team.buildMode === 'turn_based' ? 'Режим: По очереди' : 'Режим: Свободный'}
                </button>
              ) : (
                <span className="font-display text-xs font-extrabold text-[#2E1065]">
                  {team.buildMode === 'turn_based' ? 'По очереди' : 'Свободный'}
                </span>
              )}
              {team.buildMode === 'turn_based' && (
                <span
                  className={`px-2 py-0.5 rounded-lg text-[11px] font-extrabold ${
                    isMyTurn ? 'bg-[#B7F542] text-[#7548E8]' : 'bg-amber-100 text-[#92400E]'
                  }`}
                >
                  {isMyTurn ? 'Ваш ход!' : `Ход: ${turnMember?.name ?? '...'}`}
                </span>
              )}
            </div>
          )}

          {/* Active Timer Pill */}
          {team.timer?.active && (
            <div
              className={`h-10 px-3 rounded-2xl border-2 border-white font-mono text-xs font-black flex items-center gap-1.5 shadow-[0_4px_0_rgba(0,0,0,0.15)] tabular-nums ${
                timerSecondsLeft <= 15
                  ? 'bg-[#D95B4D] text-white'
                  : 'bg-[#FFB83D] text-[#3B1805]'
              }`}
            >
              <Clock className="w-4 h-4" />
              <span>
                {Math.floor(timerSecondsLeft / 60)}:
                {String(timerSecondsLeft % 60).padStart(2, '0')}
              </span>
            </div>
          )}

          {isSpectating && (
            <div className="h-10 px-3 rounded-2xl bg-[#48C9D8] border-2 border-white text-[#161038] font-display font-extrabold text-xs flex items-center gap-1.5 shadow-[0_4px_0_#208C9B]">
              <Eye className="w-4 h-4" />
              <span>Режим гостя</span>
            </div>
          )}
        </div>

        {/* Right Actions */}
        <div className="flex flex-wrap items-center gap-1.5 pointer-events-auto">
          {/* Camera Switcher */}
          <div className="hidden lg:flex items-center gap-1 p-1 rounded-2xl bg-[#F5E8D0]/[0.94] border-2 border-white shadow-[0_4px_0_rgba(117,72,232,0.18)]">
            {(['first_person', 'side', 'top'] as CameraPreset[]).map((p) => (
              <button
                key={p}
                onClick={() => setCameraPreset(p)}
                className={`px-2.5 py-1 rounded-xl font-display text-xs font-extrabold cursor-pointer ${
                  cameraPreset === p ? 'bg-[#7548E8] text-white' : 'text-[#2E1065]'
                }`}
              >
                {p === 'first_person' ? 'Рогатка' : p === 'side' ? 'Сбоку' : 'Сверху'}
              </button>
            ))}
          </div>

          {!isSpectating && (
            <>
              <button
                onClick={() => setBlueprintModalOpen(true)}
                className="h-10 px-3 rounded-2xl bg-[#F5E8D0]/[0.94] hover:bg-white border-2 border-white text-[#7548E8] font-display font-extrabold text-xs flex items-center gap-1.5 shadow-[0_4px_0_rgba(117,72,232,0.18)] cursor-pointer"
              >
                <Layers className="w-4 h-4" />
                <span className="hidden sm:inline">Чертёж</span>
              </button>

              <button
                onClick={() => setShopOpen(true)}
                className="h-10 px-3 rounded-2xl bg-[#FFB83D] hover:bg-[#FFCA63] border-2 border-white text-[#3B1805] font-display font-extrabold text-xs flex items-center gap-1.5 shadow-[0_4px_0_#C97C10] cursor-pointer"
              >
                <ShoppingBag className="w-4 h-4" />
                <span className="hidden sm:inline">Магазин</span>
              </button>

              {isCaptain && (
                <button
                  onClick={() => setTimerModalOpen(true)}
                  title="Запустить таймер для этапа"
                  className="h-10 px-3 rounded-2xl bg-[#F5E8D0]/[0.94] hover:bg-white border-2 border-white text-[#2E1065] font-display font-extrabold text-xs flex items-center gap-1.5 shadow-[0_4px_0_rgba(117,72,232,0.18)] cursor-pointer"
                >
                  <Clock className="w-4 h-4 text-[#D95B4D]" />
                  <span className="hidden xl:inline">Таймер</span>
                </button>
              )}
            </>
          )}

          <button
            onClick={() => setScoreLogsOpen(true)}
            title="История начисления и списания баллов"
            className="h-10 w-10 rounded-2xl bg-[#F5E8D0]/[0.94] hover:bg-white border-2 border-white text-[#7548E8] flex items-center justify-center shadow-[0_4px_0_rgba(117,72,232,0.18)] cursor-pointer"
          >
            <History className="w-4 h-4" />
          </button>

          <button
            onClick={onOpenCityMap}
            className="h-10 px-3 rounded-2xl bg-[#48C9D8] hover:bg-[#5DD5E3] border-2 border-white text-[#161038] font-display font-extrabold text-xs flex items-center gap-1.5 shadow-[0_4px_0_#208C9B] cursor-pointer"
          >
            <MapIcon className="w-4 h-4" />
            <span className="hidden sm:inline">Город</span>
          </button>

          <button
            onClick={onOpenTeams}
            className="h-10 px-3 rounded-2xl bg-[#F5E8D0]/[0.94] border-2 border-white text-[#7548E8] font-display font-extrabold text-xs flex items-center gap-1.5 shadow-[0_4px_0_rgba(117,72,232,0.18)] cursor-pointer"
          >
            <Users className="w-4 h-4" />
            <span>{team.members.length}/{team.slingshotSlots.length}</span>
          </button>

          {!isSpectating && !team.completedHouse && (
            <button
              onClick={() => {
                onCompleteHouse(team.id);
                soundEngine.playChime();
                showToast('Дом добавлен в историю города! +200 очков');
              }}
              className="h-10 px-3 rounded-2xl bg-[#B7F542] hover:bg-[#CAFA66] border-2 border-white text-[#7548E8] font-display font-black text-xs flex items-center gap-1.5 shadow-[0_4px_0_#7EB81B] cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span className="hidden sm:inline">Сдать дом</span>
            </button>
          )}

          {isSpectating && (
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => onLikeTeam(team.id)}
                className={`h-10 px-3 rounded-2xl border-2 border-white font-display font-extrabold text-xs flex items-center gap-1.5 cursor-pointer ${
                  liked ? 'bg-[#D95B4D] text-white' : 'bg-[#F5E8D0] text-[#D95B4D]'
                }`}
              >
                <Heart className={`w-4 h-4 ${liked ? 'fill-white' : ''}`} />
                <span>{team.likes.length}</span>
              </button>
              <button
                onClick={() => onVoteTeam(team.id)}
                className={`h-10 px-3 rounded-2xl border-2 border-white font-display font-extrabold text-xs flex items-center gap-1.5 cursor-pointer ${
                  voted ? 'bg-[#B7F542] text-[#7548E8]' : 'bg-[#F5E8D0] text-[#7548E8]'
                }`}
              >
                <ThumbsUp className="w-4 h-4" />
                <span>{team.votes.length}</span>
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

      {/* SECOND ROW: Aim Telemetry + Blueprint Progress Card */}
      <div className="relative z-10 px-3 sm:px-5 pt-2.5 flex justify-between items-start gap-3 pointer-events-none">
        <div className="flex flex-col items-start gap-2">
          {isDynamiteSelected && !isSpectating ? (
            <div className="bg-[#D95B4D] border-2 border-white text-white px-4 py-2 rounded-2xl font-display text-xs font-extrabold shadow-[0_5px_0_#9E2F23] flex items-center gap-2">
              <Bomb className="w-4 h-4" />
              <span>Режим динамита: нажмите на 1 неверный блок, чтобы убрать только его!</span>
            </div>
          ) : aimHud.active ? (
            <div className="bg-[#7548E8] border-2 border-white text-white px-4 py-2 rounded-2xl font-mono text-xs font-extrabold shadow-[0_5px_0_#4C24B5] flex items-center gap-4 tabular-nums">
              <span>СИЛА: {aimHud.powerPct}%</span>
              <span>УГОЛ: {aimHud.pitchDeg}°</span>
              <span>КУРС: {aimHud.yawDeg}°</span>
            </div>
          ) : (
            team.blocks.length === 0 &&
            !isSpectating && (
              <div className="bg-[#F5E8D0]/[0.95] border-2 border-white text-[#2E1065] px-3.5 py-2 rounded-2xl text-xs font-extrabold shadow-[0_4px_0_rgba(117,72,232,0.18)] max-w-[300px]">
                Ваша позиция: {mySlingshotSlot.label}. Потяните экран или настройте угол снизу и запустите блок по чертежу!
              </div>
            )
          )}
        </div>

        {/* Right Side: Blueprint & Milestones Card */}
        <div className="bg-[#F5E8D0]/[0.93] border-2 border-white rounded-2xl p-2.5 w-[248px] shadow-[0_4px_0_rgba(117,72,232,0.15)] pointer-events-auto space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-display text-[11px] font-black text-[#7548E8] uppercase truncate">
              {activeBlueprint.name}
            </span>
            <button
              onClick={() => setBlueprintVisible((v) => !v)}
              className="text-[10px] font-extrabold text-[#2E1065] bg-white px-2 py-0.5 rounded-lg cursor-pointer"
            >
              {blueprintVisible ? 'Скрыть 3D' : 'Показать 3D'}
            </button>
          </div>

          {blueprintProgress.total > 0 ? (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-bold text-[#2E1065] tabular-nums">
                <span>{STAGE_TITLES[blueprintProgress.activeStage]}</span>
                <span>
                  {blueprintProgress.filled}/{blueprintProgress.total}
                </span>
              </div>
              <div className="w-full h-2 bg-white rounded-full overflow-hidden border border-[#7548E8]/20">
                <div
                  className="h-full bg-[#B7F542]"
                  style={{ width: `${houseProgressPct}%` }}
                />
              </div>
              {blueprintProgress.nextSlot && !isSpectating && (
                <button
                  onClick={handleLoadNextBlueprintSlot}
                  className="w-full py-1.5 px-2.5 rounded-xl bg-[#7548E8] hover:bg-[#6638DB] text-white font-display font-extrabold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Crosshair className="w-3.5 h-3.5 text-[#B7F542]" />
                  <span className="truncate">Зарядить: {blueprintProgress.nextSlot.label}</span>
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-1">
              {milestones.slice(0, 4).map((ms) => (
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
          )}

          <div className="pt-1.5 border-t border-[#7548E8]/15 flex items-center justify-between text-[11px] font-bold text-[#7548E8]">
            <span className="flex items-center gap-1">
              <Magnet className="w-3.5 h-3.5 text-[#48C9D8]" />
              <span>Сцепка</span>
            </span>
            <span className="font-mono font-extrabold tabular-nums">{magnetLinksCount} связей</span>
          </div>

          {!isSpectating && fallenBlockIds.length > 0 && (
            <button
              onClick={handleReclaimAllFallen}
              className="w-full py-1.5 px-2.5 rounded-xl bg-[#FFB83D] hover:bg-[#FFCA63] text-[#3B1805] font-display font-extrabold text-[11px] flex items-center justify-center gap-1.5 shadow-[0_3px_0_#C97C10] cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Вернуть упавшие ({fallenBlockIds.length})</span>
            </button>
          )}
        </div>
      </div>

      {/* CHAT DRAWER */}
      {chatOpen && (
        <aside className="fixed right-3 sm:right-5 top-16 bottom-44 w-80 max-w-[90vw] z-30 bg-[#F5E8D0]/[0.96] border-2 border-white rounded-3xl shadow-[0_8px_0_rgba(117,72,232,0.25)] flex flex-col overflow-hidden">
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
                  m.kind === 'system' ? 'bg-white/60 text-slate-600' : 'bg-white text-[#2E1065]'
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
            <button type="submit" className="p-2 rounded-xl bg-[#7548E8] text-white cursor-pointer">
              <Send className="w-4 h-4" />
            </button>
          </form>
        </aside>
      )}

      {/* BOTTOM SLINGSHOT CONTROLS, TRAJECTORY ARCS & INVENTORY DOCK */}
      {!isSpectating && (
        <div className="fixed bottom-2.5 inset-x-3 sm:inset-x-5 z-20 flex flex-col items-center pointer-events-none">
          <div className="w-full max-w-[1140px] pointer-events-auto">
            <div className="flex justify-center mb-1">
              <button
                onClick={() => setInventoryOpen((o) => !o)}
                className="px-4 py-1 rounded-t-2xl bg-[#F5E8D0]/[0.95] border-2 border-b-0 border-white font-display text-[11px] font-extrabold text-[#7548E8] cursor-pointer"
              >
                {inventoryOpen
                  ? '▾ Скрыть панель рогатки'
                  : `▴ Рогатка: ${isDynamiteSelected ? DYNAMITE_DEF.name : activeElement.name} (${activeStock} шт.)`}
              </button>
            </div>

            {inventoryOpen && (
              <div className="bg-[#F5E8D0]/[0.96] border-2 border-white rounded-3xl p-2.5 sm:p-3 shadow-[0_6px_0_rgba(117,72,232,0.22)] space-y-2">
                {/* Row 1: Fine Aim Controls (Power, Steer, Throw Arc, Magnet, Launch Button) */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {/* Arc Presets */}
                  <div className="flex items-center gap-1 bg-white/90 rounded-xl p-1 border border-[#7548E8]/15">
                    <span className="text-[11px] font-extrabold text-[#2E1065] px-1.5">
                      Траектория:
                    </span>
                    {(['low', 'medium', 'high'] as ThrowArc[]).map((arc) => (
                      <button
                        key={arc}
                        onClick={() => setThrowArc(arc)}
                        className={`px-2 py-1 rounded-lg text-[11px] font-extrabold cursor-pointer ${
                          throwArc === arc
                            ? 'bg-[#7548E8] text-white'
                            : 'text-[#2E1065] hover:bg-slate-100'
                        }`}
                      >
                        {arc === 'low' ? 'Низкая' : arc === 'medium' ? 'Средняя' : 'Высокая'}
                      </button>
                    ))}
                  </div>

                  {/* Fine Tension / Power + Steer + Pitch */}
                  <div className="flex flex-wrap items-center gap-2 bg-white/90 rounded-xl px-2.5 py-1 border border-[#7548E8]/15">
                    <label className="flex items-center gap-1.5 text-[11px] font-extrabold text-[#2E1065]">
                      <span>Сила {manualPower}%</span>
                      <input
                        type="range"
                        min={15}
                        max={100}
                        value={manualPower}
                        onChange={(e) => setManualPower(Number(e.target.value))}
                        className="w-16 sm:w-20 accent-[#7548E8] cursor-pointer"
                      />
                    </label>
                    <label className="flex items-center gap-1.5 text-[11px] font-extrabold text-[#2E1065]">
                      <span>Курс {manualSteerDeg}°</span>
                      <input
                        type="range"
                        min={-35}
                        max={35}
                        value={manualSteerDeg}
                        onChange={(e) => setManualSteerDeg(Number(e.target.value))}
                        className="w-14 sm:w-16 accent-[#48C9D8] cursor-pointer"
                      />
                    </label>
                    <label className="hidden md:flex items-center gap-1.5 text-[11px] font-extrabold text-[#2E1065]">
                      <span>Угол {manualPitchOffset >= 0 ? `+${manualPitchOffset}` : manualPitchOffset}°</span>
                      <input
                        type="range"
                        min={-12}
                        max={25}
                        value={manualPitchOffset}
                        onChange={(e) => setManualPitchOffset(Number(e.target.value))}
                        className="w-14 accent-[#FFB83D] cursor-pointer"
                      />
                    </label>
                  </div>

                  {/* Magnet + Rotate + Direct Fire Button */}
                  <div className="flex items-center gap-1.5">
                    <div className="hidden sm:flex items-center gap-1.5 bg-white/90 rounded-xl px-2 py-1 border border-[#48C9D8]/40">
                      <Magnet className="w-3.5 h-3.5 text-[#7548E8]" />
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        value={magnetStrength}
                        onChange={(e) => setMagnetStrength(Number(e.target.value))}
                        className="w-14 accent-[#7548E8] cursor-pointer"
                      />
                      <span className="font-mono text-[10px] font-extrabold text-[#7548E8] w-7 text-right">
                        {magnetStrength}%
                      </span>
                    </div>

                    <div className="flex items-center gap-0.5 bg-white/90 rounded-xl px-1 py-0.5">
                      <button
                        onClick={() => setYawSteps((y) => y - 1)}
                        className="p-1 text-[#7548E8] hover:bg-slate-100 rounded-lg cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                      <span className="font-mono text-[10px] font-bold text-[#2E1065] w-7 text-center">
                        {((yawSteps * 45) % 360 + 360) % 360}°
                      </span>
                      <button
                        onClick={() => setYawSteps((y) => y + 1)}
                        className="p-1 text-[#7548E8] hover:bg-slate-100 rounded-lg cursor-pointer"
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {!isDynamiteSelected && (
                      <button
                        onClick={() => {
                          const vel = computeLaunchVelocity(
                            manualPower / 100,
                            manualSteerDeg,
                            manualPitchOffset,
                            throwArc,
                          );
                          fireSlingshot(vel, manualPower);
                        }}
                        disabled={!isMyTurn || activeStock <= 0}
                        className="px-3.5 py-1.5 rounded-xl bg-[#B7F542] hover:bg-[#CAFA66] disabled:opacity-45 text-[#7548E8] font-display font-black text-xs shadow-[0_3px_0_#7EB81B] flex items-center gap-1 cursor-pointer"
                      >
                        <Flame className="w-3.5 h-3.5" />
                        <span>Запуск!</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Row 2: Materials Override */}
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5 overflow-x-auto thin-scroll">
                    <span className="text-[11px] font-extrabold text-[#7548E8] mr-1">
                      Материал:
                    </span>
                    {MATERIALS_3D.map((mat) => (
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
                  </div>
                  <button
                    onClick={() => setShopOpen(true)}
                    className="text-[11px] font-extrabold text-[#7548E8] hover:underline flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <ShoppingBag className="w-3.5 h-3.5" />
                    <span>Докупить материалы</span>
                  </button>
                </div>

                {/* Row 3: Dynamite + 18 Elements Strip */}
                <div className="flex items-center gap-1.5 overflow-x-auto thin-scroll pb-0.5">
                  {/* Dynamite Button */}
                  <button
                    onClick={() => {
                      setSelectedTool('dynamite');
                      soundEngine.playPlace(false);
                    }}
                    className={`px-2.5 py-1.5 rounded-2xl border-2 flex items-center gap-1.5 shrink-0 cursor-pointer transition-transform ${
                      isDynamiteSelected
                        ? 'bg-[#D95B4D] border-white text-white shadow-[0_3px_0_#9E2F23] scale-[1.03]'
                        : 'bg-rose-50 border-white text-[#9E2F23] hover:bg-rose-100'
                    } ${(team.materials.dynamite ?? 0) === 0 ? 'opacity-45' : ''}`}
                  >
                    <Bomb className="w-3.5 h-3.5 shrink-0" />
                    <span className="font-display text-xs font-black whitespace-nowrap">
                      Динамит
                    </span>
                    <span className="font-mono text-[10px] font-extrabold tabular-nums">
                      {team.materials.dynamite ?? 0}
                    </span>
                  </button>

                  {BUILDING_ELEMENTS.map((el) => {
                    const active = selectedTool === el.id;
                    const count = team.materials[el.id] ?? 0;
                    return (
                      <button
                        key={el.id}
                        onClick={() => {
                          setSelectedTool(el.id);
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

      {/* BLUEPRINT SELECTOR MODAL */}
      {blueprintModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-[#F5E8D0] border-4 border-white rounded-3xl max-w-xl w-full shadow-2xl overflow-hidden">
            <div className="bg-[#7548E8] px-5 py-4 flex items-center justify-between text-white">
              <h3 className="font-display font-black text-lg">Выбор 3D-чертежа дома</h3>
              <button onClick={() => setBlueprintModalOpen(false)} className="p-1.5 rounded-xl bg-white/20 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 max-h-[70vh] overflow-y-auto thin-scroll">
              {BLUEPRINT_TEMPLATES.map((bp) => {
                const active = team.blueprintId === bp.id;
                return (
                  <button
                    key={bp.id}
                    onClick={() => {
                      onSetBlueprint(team.id, bp.id);
                      setBlueprintModalOpen(false);
                      showToast(`Выбран чертёж: ${bp.name}`);
                    }}
                    className={`w-full text-left p-4 rounded-2xl border-2 transition-all cursor-pointer ${
                      active ? 'bg-white border-[#7548E8] shadow-[0_4px_0_#7548E8]' : 'bg-white/80 border-white hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="font-display font-black text-base text-[#2E1065]">
                        {bp.name}
                      </span>
                      <span className="text-[11px] font-extrabold px-2.5 py-0.5 rounded-lg bg-[#B7F542] text-[#7548E8]">
                        {bp.difficulty}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600">{bp.description}</p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* SHOP MODAL (Materials & Dynamite) */}
      {shopOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-[#F5E8D0] border-4 border-white rounded-3xl max-w-2xl w-full shadow-2xl overflow-hidden">
            <div className="bg-[#7548E8] px-5 py-4 flex items-center justify-between text-white">
              <div>
                <h3 className="font-display font-black text-lg">Магазин стройматериалов и динамита</h3>
                <p className="text-xs text-white/85">
                  Ваши баллы: {myMember ? myMember.score : player.points} очк.
                </p>
              </div>
              <button onClick={() => setShopOpen(false)} className="p-1.5 rounded-xl bg-white/20 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[70vh] overflow-y-auto thin-scroll">
              {SHOP_ITEMS.map((item) => {
                const currentQty = team.materials[item.key] ?? 0;
                const myPts = myMember ? myMember.score : player.points;
                const canAfford = myPts >= item.price;
                return (
                  <div
                    key={item.key}
                    className={`rounded-2xl p-3.5 border-2 flex items-center justify-between gap-3 ${
                      item.isDynamite ? 'bg-rose-50 border-rose-200' : 'bg-white/90 border-white'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-display font-black text-sm text-[#2E1065] flex items-center gap-1.5">
                        {item.isDynamite && <Bomb className="w-4 h-4 text-[#D95B4D]" />}
                        <span>{item.name}</span>
                        <span className="text-[11px] font-mono text-[#7548E8]">
                          (на складе: {currentQty})
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 mt-0.5 line-clamp-2">{item.description}</p>
                    </div>
                    <button
                      onClick={async () => {
                        const res = await onBuyMaterial(team.id, item.key);
                        showToast(res.message);
                        if (res.ok) soundEngine.playScoreBonus();
                      }}
                      disabled={!canAfford}
                      className="px-3 py-2 rounded-xl bg-[#B7F542] disabled:bg-slate-200 text-[#7548E8] disabled:text-slate-500 font-display font-black text-xs shrink-0 shadow-[0_3px_0_#7EB81B] disabled:shadow-none cursor-pointer"
                    >
                      +{item.packSize} · {item.price} б.
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TIMER SETUP MODAL (Captain) */}
      {timerModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-[#F5E8D0] border-4 border-white rounded-3xl max-w-md w-full shadow-2xl overflow-hidden">
            <div className="bg-[#7548E8] px-5 py-4 flex items-center justify-between text-white">
              <h3 className="font-display font-black text-lg">Таймер этапа (по желанию)</h3>
              <button onClick={() => setTimerModalOpen(false)} className="p-1.5 rounded-xl bg-white/20 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <p className="text-xs text-slate-700 leading-relaxed">
                Установите время на текущий этап чертежа ({STAGE_TITLES[blueprintProgress.activeStage]}). При успехе команда получает +80 бонусных баллов, а при просрочке с капитана списывается 35 баллов!
              </p>
              <div className="grid grid-cols-2 gap-2.5">
                {[
                  { label: '1 минута', sec: 60 },
                  { label: '2 минуты', sec: 120 },
                  { label: '3 минуты', sec: 180 },
                  { label: '5 минут', sec: 300 },
                ].map((opt) => (
                  <button
                    key={opt.sec}
                    onClick={() => {
                      onStartTimer(
                        team.id,
                        STAGE_TITLES[blueprintProgress.activeStage],
                        blueprintProgress.activeStage,
                        opt.sec,
                      );
                      setTimerModalOpen(false);
                      showToast(`Таймер запущен: ${opt.label}`);
                    }}
                    className="py-3 rounded-2xl bg-[#FFB83D] hover:bg-[#FFCA63] text-[#3B1805] font-display font-black text-sm shadow-[0_4px_0_#C97C10] cursor-pointer"
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {team.timer?.active && (
                <button
                  onClick={() => {
                    onResolveTimer(team.id, true);
                    setTimerModalOpen(false);
                  }}
                  className="w-full py-2.5 rounded-xl bg-[#B7F542] text-[#7548E8] font-display font-black text-xs cursor-pointer"
                >
                  Засчитать этап выполненным досрочно (+80 б.)
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* SCORE HISTORY LOGS MODAL */}
      {scoreLogsOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-[#F5E8D0] border-4 border-white rounded-3xl max-w-lg w-full shadow-2xl overflow-hidden">
            <div className="bg-[#7548E8] px-5 py-4 flex items-center justify-between text-white">
              <h3 className="font-display font-black text-lg">История начисления и списания баллов</h3>
              <button onClick={() => setScoreLogsOpen(false)} className="p-1.5 rounded-xl bg-white/20 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-2 max-h-[65vh] overflow-y-auto thin-scroll">
              {team.scoreLogs.length === 0 ? (
                <p className="text-xs text-slate-600 text-center py-4">
                  Событий начисления баллов пока нет.
                </p>
              ) : (
                team.scoreLogs.map((log) => (
                  <div
                    key={log.id}
                    className="bg-white/90 rounded-2xl p-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="font-display font-extrabold text-xs text-[#2E1065]">
                        {log.playerName} · {log.reason}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        {new Date(log.createdAt).toLocaleTimeString('ru-RU')}
                      </div>
                    </div>
                    <span
                      className={`font-mono font-black text-sm tabular-nums shrink-0 ${
                        log.delta > 0
                          ? 'text-emerald-600'
                          : log.delta < 0
                          ? 'text-[#D95B4D]'
                          : 'text-[#7548E8]'
                      }`}
                    >
                      {log.delta > 0 ? `+${log.delta}` : log.delta}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* CAPTAIN ELECTION VOTING MODAL (Auto-opens for all teammates when Captain reaches 0 points) */}
      {!isSpectating && team.election?.active && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4">
          <div className="bg-[#F5E8D0] border-4 border-white rounded-3xl max-w-md w-full shadow-2xl overflow-hidden">
            <div className="bg-[#7548E8] px-5 py-4 flex items-center gap-2.5 text-white">
              <Crown className="w-6 h-6 text-[#FFB83D]" />
              <div>
                <h3 className="font-display font-black text-lg">
                  Выборы капитана · Тур #{team.election.round}
                </h3>
                <p className="text-xs text-white/85">{team.election.reason}</p>
              </div>
            </div>
            <div className="p-5 space-y-2.5">
              {team.election.candidateIds.map((cId) => {
                const cand = team.members.find((m) => m.id === cId);
                if (!cand) return null;
                const myVote = team.election?.votes[player.id];
                const isMyChoice = myVote === cand.id;
                const voteCount = Object.values(team.election?.votes ?? {}).filter(
                  (v) => v === cand.id,
                ).length;
                return (
                  <button
                    key={cand.id}
                    onClick={() => onCastCaptainVote(team.id, cand.id)}
                    className={`w-full p-3 rounded-2xl border-2 flex items-center justify-between gap-3 cursor-pointer ${
                      isMyChoice
                        ? 'bg-[#B7F542] border-[#7548E8]'
                        : 'bg-white/90 border-white hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <PlayerAvatar avatarId={cand.avatarId} color={cand.color} size={34} />
                      <div className="text-left">
                        <div className="font-display font-black text-sm text-[#2E1065]">
                          {cand.name}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {cand.score} б. · {cand.blocksOnPlot} блоков на участке
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-black text-[#7548E8]">
                        {voteCount} гол.
                      </span>
                      <span
                        className={`w-7 h-7 rounded-xl flex items-center justify-center ${
                          isMyChoice ? 'bg-[#7548E8] text-white' : 'bg-slate-100 text-slate-400'
                        }`}
                      >
                        <Check className="w-4 h-4" />
                      </span>
                    </div>
                  </button>
                );
              })}
              <p className="text-[11px] text-center text-slate-600 pt-1">
                Проголосовало: {Object.keys(team.election.votes).length} из {team.members.length}. При ничьей автоматически начнётся повторный тур!
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
