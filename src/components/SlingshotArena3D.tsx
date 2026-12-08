import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  Bomb,
  Camera,
  Check,
  Clock,
  Crosshair,
  Crown,
  Eye,
  Flame,
  Heart,
  History,
  Layers,
  Lock,
  Magnet,
  Map as MapIcon,
  MessageSquare,
  Move,
  Pencil,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Send,
  ShoppingBag,
  Sliders,
  ThumbsUp,
  Trash2,
  Users,
  Volume2,
  VolumeX,
  Wand2,
  X,
} from 'lucide-react';
import {
  BLUEPRINT_TEMPLATES,
  getBlueprintById,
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
  MINI_DYNAMITE_DEF,
} from '../../shared/catalog.ts';
import type {
  BlueprintDef,
  BlueprintSlot,
  BuildMode,
  ChatMessage,
  ConnectionState,
  CustomBlueprint,
  DynamiteMode,
  HouseMilestone,
  MaterialId,
  MaterialStockKey,
  PlacedBlock3D,
  PlayerProfile,
  PresenceStatus,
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
  createMiniDynamiteMesh3D,
  type MaterialBank,
} from '../utils/blocks3d.ts';
import {
  findBestMagneticTarget,
  getElementSockets,
  type MagnetBodyCandidate,
} from '../utils/magnetism.ts';
import { BlueprintEditor3D } from './BlueprintEditor3D.tsx';
import { BlueprintPreview3DModal } from './BlueprintPreview3DModal.tsx';
import { PlayerAvatar } from './GameIcons.tsx';
import { MaterialsShopModal } from './MaterialsShopModal.tsx';

interface SlingshotArena3DProps {
  team: TeamData;
  player: PlayerProfile;
  isSpectating: boolean;
  connectionState?: ConnectionState;
  isReconnecting?: boolean;
  onReconnect?: () => Promise<boolean>;
  teamChat: ChatMessage[];
  cityChat: ChatMessage[];
  onLaunchBlock: (block: PlacedBlock3D) => Promise<{ ok: boolean; reason?: string }> | void;
  onSyncBlocks: (teamId: string, blocks: PlacedBlock3D[]) => Promise<string[]> | void;
  onReclaimFallen: (teamId: string, blockId: string) => void;
  onPublishPresence?: (
    teamId: string,
    state: {
      slingshotSlotId: string;
      status?: PresenceStatus;
      position: [number, number, number];
      lookYaw: number;
      aiming: boolean;
      pullRatio: number;
      aimYawDeg: number;
      aimPitchDeg: number;
      heldShapeId?: string | null;
      heldMaterialId?: MaterialId | null;
      lastAction?: string | null;
      immediate?: boolean;
    },
  ) => void;
  onAcquireDynamiteLock: (
    teamId: string,
    params: {
      mode: DynamiteMode;
      targetBlockIds: string[];
      targetPos: [number, number, number];
      radius: number;
      durationMs?: number;
    },
  ) => Promise<boolean>;
  onClearDynamiteLock: (teamId: string) => Promise<void>;
  onDetonateDynamiteArea: (
    teamId: string,
    blockIds: string[],
    mode: DynamiteMode,
    reason?: string,
  ) => Promise<boolean>;
  onResetProject: (teamId: string, nextBlueprintId?: string) => Promise<void>;
  onDeleteTeam: (teamId: string) => Promise<void>;
  onBuyMaterial: (
    teamId: string,
    key: MaterialStockKey,
    quantity: number,
    balanceType: 'team' | 'personal',
  ) => Promise<{ ok: boolean; message: string }>;
  onClaimMilestoneReward?: (
    teamId: string,
    milestoneId: HouseMilestone['id'],
  ) => Promise<{ ok: boolean; message: string }>;
  onSetBuildMode: (teamId: string, mode: BuildMode) => void;
  onSetBlueprint: (teamId: string, blueprintId: string) => Promise<void> | void;
  onSaveCustomBlueprint?: (
    teamId: string,
    draft: {
      id?: string;
      name: string;
      subtitle?: string;
      icon?: string;
      accent?: string;
      floors: number;
      footprint: string;
      slots: BlueprintSlot[];
    },
  ) => Promise<string>;
  onDeleteCustomBlueprint?: (teamId: string, blueprintId: string) => Promise<void>;
  onStartTimer: (teamId: string, label: string, stage: number, durationSec: number) => void;
  onResolveTimer: (teamId: string, success: boolean) => void;
  onCastCaptainVote: (teamId: string, candidateUid: string) => void;
  onCompleteHouse: (teamId: string) => void;
  onLikeTeam: (teamId: string) => void;
  onVoteTeam: (teamId: string) => void;
  onSendChat: (channel: 'city' | 'team', text: string, teamId?: string) => Promise<void> | void;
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
type MobileDockTab = 'blocks' | 'materials' | 'aim';

interface PendingDynamiteConfirm {
  mode: DynamiteMode;
  targetPos: [number, number, number];
  targetBlockIds: string[];
  launchVel?: [number, number, number];
  label: string;
}

const GRAVITY_Y = -11;
const DYNAMITE_BLAST_RADIUS = 1.65;

const getResponsiveFov = (aspect: number) =>
  Math.min(84, Math.max(54, THREE.MathUtils.radToDeg(2 * Math.atan(0.86 / Math.max(0.45, aspect)))));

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

function buildDynamiteBundleMesh(scale = 1): THREE.Group {
  const g = new THREE.Group();
  const stickMat = new THREE.MeshStandardMaterial({ color: '#D95B4D', roughness: 0.45 });
  const bandMat = new THREE.MeshStandardMaterial({ color: '#1E293B', roughness: 0.4 });
  const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.42, 12), stickMat);
  cyl.rotation.z = Math.PI / 2;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.118, 0.118, 0.09, 12), bandMat);
  band.rotation.z = Math.PI / 2;
  const spark = new THREE.Mesh(
    new THREE.SphereGeometry(0.065, 8, 8),
    new THREE.MeshBasicMaterial({ color: '#FFB83D' }),
  );
  spark.position.set(0.24, 0.05, 0);
  spark.userData.isSpark = true;
  g.add(cyl, band, spark);
  g.scale.setScalar(scale);
  return g;
}

function buildQuadcopterDroneGroup(): THREE.Group {
  const drone = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: '#312E81', roughness: 0.35, metalness: 0.4 });
  const accentMat = new THREE.MeshStandardMaterial({ color: '#48C9D8', roughness: 0.3, metalness: 0.2 });
  const armMat = new THREE.MeshStandardMaterial({ color: '#1E293B', roughness: 0.5 });
  const rotorMat = new THREE.MeshBasicMaterial({
    color: '#B7F542',
    transparent: true,
    opacity: 0.72,
    side: THREE.DoubleSide,
  });

  const hull = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.12, 0.36), bodyMat);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), accentMat);
  dome.position.y = 0.06;
  const led = new THREE.Mesh(
    new THREE.SphereGeometry(0.045, 8, 8),
    new THREE.MeshBasicMaterial({ color: '#FFB83D' }),
  );
  led.position.set(0, 0.11, 0.15);
  drone.add(hull, dome, led);

  const armOffsets: [number, number][] = [
    [-0.26, -0.26],
    [0.26, -0.26],
    [-0.26, 0.26],
    [0.26, 0.26],
  ];
  for (const [ax, az] of armOffsets) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.035, 0.05), armMat);
    arm.position.set(ax * 0.5, 0.02, az * 0.5);
    arm.rotation.y = Math.atan2(ax, az) + Math.PI / 2;

    const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.07, 10), accentMat);
    motor.position.set(ax, 0.05, az);

    const bladeGroup = new THREE.Group();
    bladeGroup.position.set(ax, 0.095, az);
    bladeGroup.userData.isRotor = true;
    const b1 = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.01, 0.04), rotorMat);
    const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.01, 0.28), rotorMat);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.13, 0.155, 18), rotorMat);
    ring.rotation.x = -Math.PI / 2;
    bladeGroup.add(b1, b2, ring);

    drone.add(arm, motor, bladeGroup);
  }

  const clampTether = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.24, 6), armMat);
  clampTether.position.set(0, -0.15, 0);
  drone.add(clampTether);

  const carriedCharge = buildDynamiteBundleMesh(0.78);
  carriedCharge.position.set(0, -0.28, 0);
  carriedCharge.userData.isCarriedCharge = true;
  drone.add(carriedCharge);

  return drone;
}

function createAvatarOverheadSprite(
  displayName: string,
  role: string,
  status: PresenceStatus,
  accentColor: string,
  lastAction?: string,
): { sprite: THREE.Sprite; texture: THREE.CanvasTexture; material: THREE.SpriteMaterial } {
  const canvas = document.createElement('canvas');
  canvas.width = 440;
  canvas.height = 136;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Pill plate
  const r = 24;
  ctx.fillStyle = 'rgba(24, 16, 56, 0.88)';
  ctx.beginPath();
  ctx.moveTo(r, 10);
  ctx.lineTo(430 - r, 10);
  ctx.quadraticCurveTo(430, 10, 430, 10 + r);
  ctx.lineTo(430, 126 - r);
  ctx.quadraticCurveTo(430, 126, 430 - r, 126);
  ctx.lineTo(r, 126);
  ctx.quadraticCurveTo(10, 126, 10, 126 - r);
  ctx.lineTo(10, 10 + r);
  ctx.quadraticCurveTo(10, 10, r, 10);
  ctx.closePath();
  ctx.fill();

  ctx.lineWidth = 4;
  ctx.strokeStyle = accentColor;
  ctx.stroke();

  // Status dot
  const statusColor =
    status === 'in_game' ? '#68D33B' : status === 'connecting' ? '#FFB83D' : '#94A3B8';
  ctx.fillStyle = statusColor;
  ctx.beginPath();
  ctx.arc(38, 48, 10, 0, Math.PI * 2);
  ctx.fill();

  const roleTag = role === 'captain' ? '★ ' : role === 'helper' ? '◆ ' : '';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 30px sans-serif';
  ctx.textBaseline = 'middle';
  const title = `${roleTag}${displayName}`;
  ctx.fillText(title.length > 18 ? `${title.slice(0, 17)}…` : title, 58, 48);

  const statusText =
    status === 'in_game'
      ? lastAction || 'В игре'
      : status === 'connecting'
        ? 'Подключается...'
        : 'Не в сети';
  ctx.fillStyle = status === 'in_game' ? '#B7F542' : status === 'connecting' ? '#FCD34D' : '#CBD5E1';
  ctx.font = 'bold 22px sans-serif';
  ctx.fillText(statusText.length > 26 ? `${statusText.slice(0, 25)}…` : statusText, 28, 96);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(2.3, 0.72, 1);
  return { sprite, texture, material };
}

function buildAvatarCharacter3D(avatarId: string, color: string): THREE.Group {
  const root = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.45 });
  const skinMat = new THREE.MeshStandardMaterial({ color: '#FAD4B8', roughness: 0.6 });
  const darkMat = new THREE.MeshStandardMaterial({ color: '#1E293B', roughness: 0.55 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: '#F8FAFC', roughness: 0.4 });
  const goldMat = new THREE.MeshStandardMaterial({ color: '#FFB83D', roughness: 0.3, metalness: 0.25 });

  // Ground status halo
  const ringMat = new THREE.MeshBasicMaterial({
    color: '#68D33B',
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.75,
  });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.42, 24), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.03;
  ring.userData.isStatusRing = true;
  root.add(ring);

  // Legs
  const legGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.48, 10);
  const legL = new THREE.Mesh(legGeo, darkMat);
  legL.position.set(-0.11, 0.24, 0);
  legL.castShadow = true;
  const legR = new THREE.Mesh(legGeo, darkMat);
  legR.position.set(0.11, 0.24, 0);
  legR.castShadow = true;

  // Torso
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.23, 0.56, 12), bodyMat);
  torso.position.set(0, 0.75, 0);
  torso.castShadow = true;

  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.235, 0.235, 0.08, 12), darkMat);
  belt.position.set(0, 0.54, 0);

  // Arms (pivot near shoulders so they animate aiming)
  const armGeo = new THREE.CylinderGeometry(0.065, 0.06, 0.44, 10);
  const armL = new THREE.Mesh(armGeo, bodyMat);
  armL.position.set(-0.26, 0.76, -0.06);
  armL.rotation.x = -0.35;
  armL.userData.isLeftArm = true;

  const armR = new THREE.Mesh(armGeo, bodyMat);
  armR.position.set(0.26, 0.76, -0.06);
  armR.rotation.x = -0.35;
  armR.userData.isRightArm = true;

  // Head
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.21, 14, 12), skinMat);
  head.position.set(0, 1.24, 0);
  head.castShadow = true;

  const eyeGeo = new THREE.SphereGeometry(0.028, 8, 8);
  const eyeL = new THREE.Mesh(eyeGeo, darkMat);
  eyeL.position.set(-0.075, 1.26, -0.185);
  const eyeR = new THREE.Mesh(eyeGeo, darkMat);
  eyeR.position.set(0.075, 1.26, -0.185);

  root.add(legL, legR, torso, belt, armL, armR, head, eyeL, eyeR);

  // Distinct helmet / crown by avatarId
  if (avatarId === 'captain') {
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.16, 0.12, 6), goldMat);
    crown.position.set(0, 1.44, 0);
    root.add(crown);
  } else if (avatarId === 'artist') {
    const beret = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8), new THREE.MeshStandardMaterial({ color: '#D95B4D' }));
    beret.scale.set(1.1, 0.42, 1.1);
    beret.position.set(0.03, 1.43, 0.02);
    root.add(beret);
  } else {
    const hatColor =
      avatarId === 'engineer'
        ? '#FFB83D'
        : avatarId === 'mason'
          ? '#D95B4D'
          : avatarId === 'pilot'
            ? '#48C9D8'
            : '#F8FAFC';
    const hatMat = new THREE.MeshStandardMaterial({ color: hatColor, roughness: 0.35 });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.225, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), hatMat);
    dome.position.set(0, 1.28, 0);
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.03, 14), whiteMat);
    brim.position.set(0, 1.32, -0.04);
    root.add(dome, brim);
  }

  return root;
}

export const SlingshotArena3D: React.FC<SlingshotArena3DProps> = ({
  team,
  player,
  isSpectating,
  connectionState = 'connected',
  isReconnecting = false,
  onReconnect,
  teamChat,
  cityChat,
  onLaunchBlock,
  onSyncBlocks,
  onReclaimFallen,
  onPublishPresence,
  onAcquireDynamiteLock,
  onClearDynamiteLock,
  onDetonateDynamiteArea,
  onResetProject,
  onDeleteTeam,
  onBuyMaterial,
  onClaimMilestoneReward,
  onSetBuildMode,
  onSetBlueprint,
  onSaveCustomBlueprint,
  onDeleteCustomBlueprint,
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
  const [dynamiteMode, setDynamiteMode] = useState<DynamiteMode>('throw');
  const [yawSteps, setYawSteps] = useState<number>(0);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('first_person');
  const [interactionMode, setInteractionMode] = useState<'aim' | 'camera'>('aim');
  const [magnetStrength, setMagnetStrength] = useState<number>(75);
  const [magnetLinksCount, setMagnetLinksCount] = useState<number>(0);

  // Fine throw controls
  const [throwArc, setThrowArc] = useState<ThrowArc>('medium');
  const [manualPower, setManualPower] = useState<number>(48);
  const [manualSteerDeg, setManualSteerDeg] = useState<number>(0);
  const [manualPitchOffset, setManualPitchOffset] = useState<number>(0);

  // Audio state synced with global soundEngine
  const [soundMuted, setSoundMuted] = useState<boolean>(() => soundEngine.isMuted());
  const [soundVolume, setSoundVolume] = useState<number>(() => Math.round(soundEngine.getVolume() * 100));
  const [audioPopoverOpen, setAudioPopoverOpen] = useState<boolean>(false);

  // Drawers & Modals (collapsed by default so plot is never obstructed)
  const [chatOpen, setChatOpen] = useState<boolean>(false);
  const [chatTab, setChatTab] = useState<'team' | 'city'>('team');
  const [chatInput, setChatInput] = useState('');
  const [inventoryOpen, setInventoryOpen] = useState<boolean>(true);
  const [mobileDockTab, setMobileDockTab] = useState<MobileDockTab>('blocks');
  const [projectPanelOpen, setProjectPanelOpen] = useState<boolean>(false);
  const [blueprintModalOpen, setBlueprintModalOpen] = useState<boolean>(false);
  const [previewBlueprint, setPreviewBlueprint] = useState<BlueprintDef | null>(null);
  const [editorOpen, setEditorOpen] = useState<boolean>(false);
  const [editorInitialBp, setEditorInitialBp] = useState<CustomBlueprint | null>(null);
  const [rosterModalOpen, setRosterModalOpen] = useState<boolean>(false);
  const [shopOpen, setShopOpen] = useState<boolean>(false);
  const [scoreLogsOpen, setScoreLogsOpen] = useState<boolean>(false);
  const [timerModalOpen, setTimerModalOpen] = useState<boolean>(false);
  const [captainProjectModalOpen, setCaptainProjectModalOpen] = useState<boolean>(false);
  const [captainActionStep, setCaptainActionStep] = useState<'menu' | 'confirm_reset' | 'confirm_delete'>('menu');
  const [resetNextBlueprint, setResetNextBlueprint] = useState<string>('free');
  const [captainActionBusy, setCaptainActionBusy] = useState<boolean>(false);
  const [blueprintVisible, setBlueprintVisible] = useState<boolean>(true);
  const [toast, setToast] = useState('');
  const [webglFailed, setWebglFailed] = useState(false);
  const [sceneReadyTick, setSceneReadyTick] = useState(0);
  const [manualReconnecting, setManualReconnecting] = useState(false);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  const onlineMembersCount = useMemo(() => {
    const pMap = new Map((team.presence ?? []).map((pr) => [pr.uid, pr.status]));
    return team.members.filter((m) => {
      if (m.id === player.id) return connectionState === 'connected';
      const st = pMap.get(m.id);
      return st ? st !== 'offline' : Boolean(m.online);
    }).length;
  }, [team.members, team.presence, player.id, connectionState]);

  const handleManualReconnect = async () => {
    if (!onReconnect || manualReconnecting) return;
    setManualReconnecting(true);
    try {
      const ok = await onReconnect();
      showToast(
        ok
          ? 'Соединение восстановлено — получено актуальное состояние площадки!'
          : 'Сервер пока недоступен. Повторим попытку автоматически.',
      );
    } finally {
      setManualReconnecting(false);
    }
  };

  const [pendingDynamiteConfirm, setPendingDynamiteConfirm] = useState<PendingDynamiteConfirm | null>(null);
  const [localLockBusy, setLocalLockBusy] = useState<boolean>(false);

  const [aimHud, setAimHud] = useState<{
    active: boolean;
    powerPct: number;
    yawDeg: number;
    pitchDeg: number;
  }>({ active: false, powerPct: 48, yawDeg: 0, pitchDeg: 32 });

  const [fallenBlockIds, setFallenBlockIds] = useState<string[]>([]);

  useEffect(() => {
    return soundEngine.subscribe(() => {
      setSoundMuted(soundEngine.isMuted());
      setSoundVolume(Math.round(soundEngine.getVolume() * 100));
    });
  }, []);

  const isCaptain = team.captainId === player.id;
  const isCreator = team.creatorUid ? team.creatorUid === player.id : team.captainId === player.id;
  const isDynamiteSelected = selectedTool === 'dynamite';
  const isMiniDynamiteSelected = selectedTool === 'mini_dynamite';
  const isAnyDynamiteSelected = isDynamiteSelected || isMiniDynamiteSelected;
  const isSingleBlockPickMode =
    isMiniDynamiteSelected || (isDynamiteSelected && dynamiteMode === 'precision');
  const activeShape: ShapeId = isAnyDynamiteSelected ? 'cube' : selectedTool;
  const isDynamiteLocked =
    localLockBusy ||
    Boolean(team.dynamiteLock?.active && team.dynamiteLock.expiresAtMs > nowTick);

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
    () => getBlueprintSlotProgress(team.blueprintId, team.blocks, team.customBlueprints),
    [team.blueprintId, team.blocks, team.customBlueprints],
  );
  const activeBlueprint = useMemo(
    () => getBlueprintById(team.blueprintId, team.customBlueprints),
    [team.blueprintId, team.customBlueprints],
  );

  const milestones = useMemo(
    () => evaluateHouseMilestones(team.blocks, team.completedHouse),
    [team.blocks, team.completedHouse],
  );
  const completedMilestoneCount = milestones.filter((m) => m.completed).length;
  const houseProgressPct =
    blueprintProgress.total > 0
      ? Math.round((blueprintProgress.filled / blueprintProgress.total) * 100)
      : Math.round((completedMilestoneCount / milestones.length) * 100);

  const toastTimerRef = useRef<number | null>(null);
  const showToast = (msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(''), 2600);
  };

  // Timer & dynamiteLock live ticker
  useEffect(() => {
    if (!team.timer?.active && !team.dynamiteLock?.active) return;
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
    }, 500);
    return () => clearInterval(iv);
  }, [
    team.timer,
    team.dynamiteLock,
    isCaptain,
    blueprintProgress.activeStage,
    blueprintProgress.total,
    team.id,
    onResolveTimer,
  ]);

  // Refs for Three.js + Cannon-es loop
  const worldRef = useRef<CANNON.World | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const foundationBodyRef = useRef<CANNON.Body | null>(null);
  const bankRef = useRef<MaterialBank | null>(null);
  const blueprintGroupRef = useRef<THREE.Group | null>(null);
  const slingshotVisualsGroupRef = useRef<THREE.Group | null>(null);
  const remoteAvatarsGroupRef = useRef<THREE.Group | null>(null);
  const cannonMatMapRef = useRef<Record<MaterialId, CANNON.Material> | null>(null);
  const highlightTargetIdRef = useRef<string | null>(null);
  const highlightTargetModeRef = useRef<DynamiteMode | null>(null);
  const hoverTargetIdRef = useRef<string | null>(null);

  const remoteBandMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const remoteAimDotGeoRef = useRef<THREE.SphereGeometry | null>(null);
  const prevConnectionStateRef = useRef<ConnectionState>(connectionState);

  const remoteAvatarsRef = useRef<
    Map<
      string,
      {
        group: THREE.Group;
        avatarKey: string;
        sprite: THREE.Sprite;
        spriteTex: THREE.CanvasTexture;
        spriteMat: THREE.SpriteMaterial;
        bandL: THREE.Mesh;
        bandR: THREE.Mesh;
        aimDots: THREE.Mesh[];
        aimDotMat: THREE.MeshBasicMaterial;
        heldMesh: THREE.Group | null;
        heldKey: string;
        badgeKey: string;
        slotId: string;
        targetPos: THREE.Vector3;
        targetYaw: number;
        aiming: boolean;
        pullRatio: number;
        aimYawDeg: number;
        aimPitchDeg: number;
        status: PresenceStatus;
      }
    >
  >(new Map());

  const blockEntitiesRef = useRef<
    Map<
      string,
      {
        mesh: THREE.Group;
        body: CANNON.Body;
        baseMass: number;
        meta: PlacedBlock3D;
        spawnedAtMs: number;
        isFreshLocalLaunch: boolean;
        magnetEnabled: boolean;
        magnetSuppressUntilMs?: number;
        lockedToFoundation: boolean;
        blueprintSoundPlayed?: boolean;
        wrongSpotChecked?: boolean;
      }
    >
  >(new Map());
  const lockLinksRef = useRef<Map<string, Set<string>>>(new Map());
  const lockConstraintsRef = useRef<{ idA: string; idB: string; constraint: CANNON.LockConstraint }[]>([]);
  const foundationConstraintsRef = useRef<Map<string, CANNON.LockConstraint>>(new Map());
  const dirtySyncIdsRef = useRef<Set<string>>(new Set());
  const localModifiedIdsRef = useRef<Set<string>>(new Set());
  const syncInFlightRef = useRef<boolean>(false);
  const launchSeqCounterRef = useRef<number>(0);
  const keysPressedRef = useRef<Set<string>>(new Set());
  const localMoveOffsetRef = useRef<{ right: number; fwd: number }>({ right: 0, fwd: 0 });
  const lastAnnouncedStageRef = useRef<{ bpId: string; stage: number }>({
    bpId: team.blueprintId,
    stage: 1,
  });

  // Camera orbit / zoom offsets (touch pinch + drag + wheel)
  const cameraOffsetRef = useRef({
    yaw: 0,
    pitch: 0,
    zoom: 1,
  });
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const gestureModeRef = useRef<'none' | 'aim' | 'orbit' | 'pinch'>('none');
  const lastOrbitPosRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const lastPinchRef = useRef<{ dist: number; cx: number; cy: number }>({ dist: 0, cx: 0, cy: 0 });

  // Active 3D Dynamite animations (throw projectile, quadcopter drone delivery, blast wave)
  const throwAnimRef = useRef<{
    active: boolean;
    startedAtMs: number;
    durationMs: number;
    origin: THREE.Vector3;
    vel: THREE.Vector3;
    targetPos: THREE.Vector3;
    exploded: boolean;
    onDone?: () => void;
  } | null>(null);

  const droneAnimRef = useRef<{
    active: boolean;
    startedAtMs: number;
    targetPos: THREE.Vector3;
    attached: boolean;
    exploded: boolean;
    onDone?: () => void;
  } | null>(null);

  const miniAnimRef = useRef<{
    active: boolean;
    startedAtMs: number;
    durationMs: number;
    targetBlockId: string | null;
    targetPos: THREE.Vector3;
    exploded: boolean;
    onDone?: () => void;
  } | null>(null);

  const blastAnimRef = useRef<{
    active: boolean;
    startedAtMs: number;
    pos: THREE.Vector3;
    radius: number;
    cameraKick: number;
  } | null>(null);

  const lastRemoteLockAnimRef = useRef<number>(0);

  const liveConfigRef = useRef({
    selectedTool,
    activeShape,
    isDynamiteSelected,
    isMiniDynamiteSelected,
    isAnyDynamiteSelected,
    isSingleBlockPickMode,
    dynamiteMode,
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
    isDynamiteLocked,
    connectionState,
    team,
    player,
    myBasis,
    mySlingshotSlot,
    blueprintVisible,
    onPublishPresence,
    onSyncBlocks,
  });
  liveConfigRef.current = {
    selectedTool,
    activeShape,
    isDynamiteSelected,
    isMiniDynamiteSelected,
    isAnyDynamiteSelected,
    isSingleBlockPickMode,
    dynamiteMode,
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
    isDynamiteLocked,
    connectionState,
    team,
    player,
    myBasis,
    mySlingshotSlot,
    blueprintVisible,
    onPublishPresence,
    onSyncBlocks,
  };

  const aimStateRef = useRef({
    active: false,
    startX: 0,
    startY: 0,
    pullPos: myBasis.anchor.clone(),
    launchVel: new THREE.Vector3(0, 3.2, -4.5),
    powerPct: 48,
  });

  const computeLaunchVelocity = (
    powerNorm: number,
    steerDeg: number,
    pitchOffsetDeg: number,
    arc: ThrowArc,
  ): THREE.Vector3 => {
    const basis = liveConfigRef.current.myBasis;
    const clampedPower = THREE.MathUtils.clamp(powerNorm, 0.12, 1.0);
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

  useEffect(() => {
    if (!aimStateRef.current.active) {
      aimStateRef.current.launchVel.copy(
        computeLaunchVelocity(manualPower / 100, manualSteerDeg, manualPitchOffset, throwArc),
      );
      aimStateRef.current.powerPct = manualPower;
    }
  }, [manualPower, manualSteerDeg, manualPitchOffset, throwArc, myBasis]);

  // Update highlighted target block ref when confirmation opens/closes
  useEffect(() => {
    if (
      pendingDynamiteConfirm &&
      (pendingDynamiteConfirm.mode === 'precision' || pendingDynamiteConfirm.mode === 'mini')
    ) {
      highlightTargetIdRef.current = pendingDynamiteConfirm.targetBlockIds[0] ?? null;
      highlightTargetModeRef.current = pendingDynamiteConfirm.mode;
    } else {
      highlightTargetIdRef.current = null;
      highlightTargetModeRef.current = null;
    }
  }, [pendingDynamiteConfirm]);

  // Clear hover highlight & pending mini target if switching away from single-block pick mode
  useEffect(() => {
    if (!isSingleBlockPickMode) {
      hoverTargetIdRef.current = null;
      setPendingDynamiteConfirm((prev) => (prev?.mode === 'mini' ? null : prev));
    }
  }, [isSingleBlockPickMode]);

  // Reconcile persisted Firestore blocks into the 3D world whenever team.blocks hydrates or changes
  useEffect(() => {
    const incomingIds = new Set(team.blocks.map((b) => b.id));
    if (team.blocks.length === 0 && blockEntitiesRef.current.size > 0) {
      for (const id of Array.from(blockEntitiesRef.current.keys())) {
        removeEntity(id);
      }
      setFallenBlockIds([]);
      return;
    }
    let removedAny = false;
    for (const existingId of Array.from(blockEntitiesRef.current.keys())) {
      if (!incomingIds.has(existingId)) {
        removeEntity(existingId);
        removedAny = true;
      }
    }
    if (removedAny) {
      recalculatePostExplosionPhysics();
    }
    if (sceneRef.current && worldRef.current) {
      for (const b of team.blocks) {
        if (!blockEntitiesRef.current.has(b.id)) {
          spawnEntity(b, false);
        }
      }
    }
  }, [team.blocks]);

  // Announce blueprint stage completion & unlock when activeStage advances
  useEffect(() => {
    const prev = lastAnnouncedStageRef.current;
    if (prev.bpId !== team.blueprintId) {
      lastAnnouncedStageRef.current = {
        bpId: team.blueprintId,
        stage: blueprintProgress.activeStage,
      };
      return;
    }
    if (
      blueprintProgress.total > 0 &&
      blueprintProgress.activeStage > prev.stage
    ) {
      lastAnnouncedStageRef.current = {
        bpId: team.blueprintId,
        stage: blueprintProgress.activeStage,
      };
      soundEngine.playScoreBonus();
      showToast(
        `Этап ${prev.stage} завершён! Открыт этап: ${
          STAGE_TITLES[blueprintProgress.activeStage] ?? `Этап ${blueprintProgress.activeStage}`
        }`,
      );
    }
  }, [team.blueprintId, blueprintProgress.activeStage, blueprintProgress.total]);

  // Reset local movement offset if player's assigned slingshot changes
  useEffect(() => {
    localMoveOffsetRef.current = { right: 0, fwd: 0 };
  }, [mySlingshotSlot.id]);

  // Helper to emit real player presence snapshot to Firestore
  const emitPresenceSnapshot = (lastAction?: string | null, immediate = false, statusOverride?: PresenceStatus) => {
    const cfg = liveConfigRef.current;
    if (!cfg.onPublishPresence || cfg.isSpectating) return;
    const isMember = cfg.team.members.some((m) => m.id === cfg.player.id);
    if (!isMember) return;

    const basis = cfg.myBasis;
    const off = localMoveOffsetRef.current;
    // Stand 1.05m behind the wooden slingshot fork so 3D avatars visibly pull the bands without clipping
    const fwdDist = -1.05 + off.fwd;
    const worldX = basis.base.x + basis.right.x * off.right + basis.fwd.x * fwdDist;
    const worldZ = basis.base.z + basis.right.z * off.right + basis.fwd.z * fwdDist;
    const aim = aimStateRef.current;
    const steerDeg = aim.active
      ? Math.round((Math.atan2(aim.launchVel.x, aim.launchVel.z) - Math.atan2(basis.fwd.x, basis.fwd.z)) * (180 / Math.PI))
      : cfg.manualSteerDeg;
    const activeVel = aim.active
      ? aim.launchVel
      : computeLaunchVelocity(cfg.manualPower / 100, cfg.manualSteerDeg, cfg.manualPitchOffset, cfg.throwArc);
    const pitchDeg = Math.round((Math.atan2(activeVel.y, Math.hypot(activeVel.x, activeVel.z)) * 180) / Math.PI);
    const clampedYaw = Math.max(-180, Math.min(180, Number.isFinite(steerDeg) ? steerDeg : 0));

    cfg.onPublishPresence(cfg.team.id, {
      slingshotSlotId: cfg.mySlingshotSlot.id,
      status: statusOverride ?? (cfg.connectionState === 'connected' ? 'in_game' : cfg.connectionState),
      position: [worldX, 0, worldZ],
      lookYaw: basis.yaw + (clampedYaw * Math.PI) / 180,
      aiming: aim.active,
      pullRatio: aim.active ? Math.max(0.1, Math.min(1, aim.powerPct / 100)) : cfg.manualPower / 100,
      aimYawDeg: clampedYaw,
      aimPitchDeg: Math.max(-85, Math.min(85, pitchDeg)),
      heldShapeId: cfg.selectedTool,
      heldMaterialId: cfg.selectedMaterial,
      ...(lastAction !== undefined ? { lastAction } : {}),
      immediate,
    });
  };

  // Presence lifecycle + periodic 4s heartbeat + WASD keyboard movement listeners + flush-on-leave
  useEffect(() => {
    if (isSpectating) return;
    emitPresenceSnapshot('Вошёл на площадку', true);

    const heartbeat = window.setInterval(() => {
      emitPresenceSnapshot(undefined, true);
    }, 4000);

    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (document.activeElement?.tagName ?? '').toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      keysPressedRef.current.add(e.code);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysPressedRef.current.delete(e.code);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    const flushPendingBlocks = () => {
      const cfg = liveConfigRef.current;
      if (cfg.isSpectating || !cfg.onSyncBlocks) return;
      const toSync: PlacedBlock3D[] = [];
      for (const id of dirtySyncIdsRef.current) {
        const ent = blockEntitiesRef.current.get(id);
        if (ent) toSync.push({ ...ent.meta });
      }
      if (toSync.length > 0) {
        void cfg.onSyncBlocks(cfg.team.id, toSync);
      }
    };

    const onBeforeUnload = () => {
      flushPendingBlocks();
      emitPresenceSnapshot('Вышел с площадки', true, 'offline');
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    window.addEventListener('pagehide', onBeforeUnload);

    return () => {
      window.clearInterval(heartbeat);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('beforeunload', onBeforeUnload);
      window.removeEventListener('pagehide', onBeforeUnload);
      flushPendingBlocks();
      emitPresenceSnapshot('Покинул площадку', true, 'offline');
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [team.id, player.id, isSpectating]);

  // Publish presence when player switches tool/material
  useEffect(() => {
    if (isSpectating) return;
    const label = isMiniDynamiteSelected
      ? 'Держит мини-динамит'
      : isDynamiteSelected
        ? 'Держит динамит'
        : `Зарядил: ${ELEMENT_MAP[activeShape]?.name ?? 'блок'}`;
    emitPresenceSnapshot(label, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTool, selectedMaterial, isSpectating]);

  // Recover seamlessly when connection returns: re-publish live presence & flush pending local block syncs
  useEffect(() => {
    const prev = prevConnectionStateRef.current;
    prevConnectionStateRef.current = connectionState;
    if (prev !== 'connected' && connectionState === 'connected') {
      if (!isSpectating) {
        emitPresenceSnapshot('Переподключился', true, 'in_game');
        const cfg = liveConfigRef.current;
        if (cfg.onSyncBlocks && dirtySyncIdsRef.current.size > 0) {
          const toSync: PlacedBlock3D[] = [];
          for (const id of dirtySyncIdsRef.current) {
            const ent = blockEntitiesRef.current.get(id);
            if (ent && (ent.meta.ownerId === cfg.player.id || localModifiedIdsRef.current.has(id))) {
              toSync.push({
                ...ent.meta,
                velocity: ent.meta.settled
                  ? undefined
                  : [ent.body.velocity.x, ent.body.velocity.y, ent.body.velocity.z],
              });
            }
          }
          if (toSync.length > 0) {
            void Promise.resolve(cfg.onSyncBlocks(cfg.team.id, toSync)).then((confirmed) => {
              if (Array.isArray(confirmed)) {
                for (const cid of confirmed) {
                  dirtySyncIdsRef.current.delete(cid);
                  localModifiedIdsRef.current.delete(cid);
                }
              }
            });
          }
        }
      }
      showToast('Соединение восстановлено — площадка синхронизирована!');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connectionState, isSpectating]);

  // Play remote teammate dynamite animation from the ACTING teammate's slingshot origin
  useEffect(() => {
    const lk = team.dynamiteLock;
    if (!lk || !lk.active || lk.actorId === player.id) return;
    if (lk.startedAtMs <= lastRemoteLockAnimRef.current) return;
    lastRemoteLockAnimRef.current = lk.startedAtMs;

    const targetVec = new THREE.Vector3(lk.targetPos[0], lk.targetPos[1], lk.targetPos[2]);
    if (lk.mode === 'mini') {
      soundEngine.playMagnetSnap();
      miniAnimRef.current = {
        active: true,
        startedAtMs: performance.now(),
        durationMs: 1150,
        targetBlockId: lk.targetBlockIds?.[0] ?? null,
        targetPos: targetVec.clone(),
        exploded: false,
      };
    } else if (lk.mode === 'precision') {
      soundEngine.playDroneDeliver();
      droneAnimRef.current = {
        active: true,
        startedAtMs: performance.now(),
        targetPos: targetVec.clone(),
        attached: false,
        exploded: false,
      };
    } else {
      const actorSlot =
        team.slingshotSlots.find((s) => s.playerId === lk.actorId) ?? mySlingshotSlot;
      const actorBasis = computeSlotBasis(actorSlot);
      const origin = new THREE.Vector3(
        actorBasis.launchOrigin.x,
        actorBasis.launchOrigin.y,
        actorBasis.launchOrigin.z,
      );
      const flightSec = 0.65;
      const vx = (targetVec.x - origin.x) / flightSec;
      const vz = (targetVec.z - origin.z) / flightSec;
      const vy = (targetVec.y - origin.y - 0.5 * GRAVITY_Y * flightSec * flightSec) / flightSec;
      soundEngine.playLaunch(0.7);
      throwAnimRef.current = {
        active: true,
        startedAtMs: performance.now(),
        durationMs: flightSec * 1000,
        origin,
        vel: new THREE.Vector3(vx, vy, vz),
        targetPos: targetVec.clone(),
        exploded: false,
      };
    }
  }, [team.dynamiteLock, team.slingshotSlots, player.id, mySlingshotSlot]);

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

  const pruneStaticStaticConstraints = () => {
    const world = worldRef.current;
    if (!world) return;
    const kept: typeof lockConstraintsRef.current = [];
    for (const item of lockConstraintsRef.current) {
      const a = blockEntitiesRef.current.get(item.idA);
      const b = blockEntitiesRef.current.get(item.idB);
      if (
        !a ||
        !b ||
        (a.body.type === CANNON.Body.STATIC && b.body.type === CANNON.Body.STATIC)
      ) {
        world.removeConstraint(item.constraint);
      } else {
        kept.push(item);
      }
    }
    lockConstraintsRef.current = kept;
  };

  const countGraphLinks = (): number => {
    let edges = 0;
    for (const s of lockLinksRef.current.values()) edges += s.size;
    return Math.floor(edges / 2);
  };

  const lockEntityStatic = (ent: {
    body: CANNON.Body;
    baseMass: number;
    meta: PlacedBlock3D;
    magnetEnabled: boolean;
  }) => {
    ent.body.velocity.set(0, 0, 0);
    ent.body.angularVelocity.set(0, 0, 0);
    ent.body.force.set(0, 0, 0);
    ent.body.torque.set(0, 0, 0);
    if (ent.body.type !== CANNON.Body.STATIC) {
      ent.body.type = CANNON.Body.STATIC;
      ent.body.mass = 0;
      ent.body.updateMassProperties();
    }
    ent.body.linearDamping = 0.85;
    ent.body.angularDamping = 0.95;
    ent.body.sleep();
    ent.magnetEnabled = false;
    ent.meta.settled = true;
    ent.meta.status = 'locked';
    pruneStaticStaticConstraints();
  };

  const unlockEntityDynamic = (ent: {
    body: CANNON.Body;
    baseMass: number;
    meta: PlacedBlock3D;
  }) => {
    if (ent.body.type !== CANNON.Body.DYNAMIC) {
      ent.body.type = CANNON.Body.DYNAMIC;
      ent.body.mass = Math.max(0.4, ent.baseMass || 1.2);
      ent.body.updateMassProperties();
      ent.body.aabbNeedsUpdate = true;
    }
    ent.body.linearDamping = 0.06;
    ent.body.angularDamping = 0.22;
    ent.body.wakeUp();
    ent.meta.settled = false;
    ent.meta.status = 'settling';
  };

  const lockToFoundation = (blockId: string) => {
    const world = worldRef.current;
    const ent = blockEntitiesRef.current.get(blockId);
    if (!world || !ent || ent.lockedToFoundation) return;

    const elDef = ELEMENT_MAP[ent.meta.shapeId] ?? ELEMENT_MAP.cube;
    const elH = elDef.size[1] * (ent.meta.scale?.[1] ?? 1);
    const minCenterY = 0.4 + elH / 2 + 0.004;
    if (ent.body.position.y < minCenterY) {
      ent.body.position.y = minCenterY;
    }

    const oldCons = foundationConstraintsRef.current.get(blockId);
    if (oldCons) {
      world.removeConstraint(oldCons);
      foundationConstraintsRef.current.delete(blockId);
    }
    ent.lockedToFoundation = true;
    ent.meta.isFoundation = true;
    ent.meta.onPlot = true;
    lockEntityStatic(ent);
    dirtySyncIdsRef.current.add(blockId);
  };

  const linkTwoBlocks = (idA: string, idB: string, markDirty = true): boolean => {
    const world = worldRef.current;
    if (!world || areBlocksConnected(idA, idB)) return false;
    const entA = blockEntitiesRef.current.get(idA);
    const entB = blockEntitiesRef.current.get(idB);
    if (!entA || !entB) return false;

    if (!lockLinksRef.current.has(idA)) lockLinksRef.current.set(idA, new Set());
    if (!lockLinksRef.current.has(idB)) lockLinksRef.current.set(idB, new Set());
    lockLinksRef.current.get(idA)!.add(idB);
    lockLinksRef.current.get(idB)!.add(idA);

    entA.meta.magnetLinks = Array.from(lockLinksRef.current.get(idA)!);
    entB.meta.magnetLinks = Array.from(lockLinksRef.current.get(idB)!);

    const bIsStaticOrSettled =
      entB.body.type === CANNON.Body.STATIC ||
      entB.meta.status === 'locked' ||
      entB.meta.settled ||
      entB.body.sleepState === CANNON.Body.SLEEPING;

    if (bIsStaticOrSettled) {
      // Snap-attached to an already stationary/static structure: immediately freeze both cleanly with zero jitter
      entA.meta.onPlot = true;
      lockEntityStatic(entA);
      if (entB.meta.onPlot) lockEntityStatic(entB);
    } else if (
      entA.body.type === CANNON.Body.DYNAMIC &&
      entB.body.type === CANNON.Body.DYNAMIC
    ) {
      entA.body.velocity.set(0, 0, 0);
      entA.body.angularVelocity.set(0, 0, 0);
      entA.body.linearDamping = 0.75;
      entA.body.angularDamping = 0.9;
      const constraint = new CANNON.LockConstraint(entA.body, entB.body, {
        maxForce: 4e4,
      });
      world.addConstraint(constraint);
      lockConstraintsRef.current.push({ idA, idB, constraint });
    }

    if (markDirty) {
      dirtySyncIdsRef.current.add(idA);
      dirtySyncIdsRef.current.add(idB);
    }
    setMagnetLinksCount(countGraphLinks());
    return true;
  };

  const spawnEntity = (block: PlacedBlock3D, isFreshLaunch = false, allowRemoteFlight = false) => {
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
      block.scale,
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
      block.scale,
    );

    body.addEventListener('collide', (e: any) => {
      const impactVel = Math.abs(e.contact.getImpactVelocityAlongNormal());
      if (impactVel > 1.35) {
        soundEngine.playImpact(block.materialId as MaterialId, Math.min(8, impactVel * 1.3));
      }
    });

    const baseMass = Math.max(0.4, body.mass || 1.2);
    world.addBody(body);

    const isLockedFromServer =
      !isFreshLaunch &&
      (block.status === 'locked' || (block.settled && block.onPlot && block.status !== 'settling'));

    // Live remote launches (allowRemoteFlight === true) replay exact parabolic flight in real time;
    // initial snapshot hydration / re-entry (allowRemoteFlight === false) NEVER replays old launches!
    const isLiveRemoteFlight =
      allowRemoteFlight &&
      !isFreshLaunch &&
      !block.settled &&
      block.status === 'flying' &&
      Array.isArray(block.velocity) &&
      block.velocity.length === 3;

    const entityRecord = {
      mesh,
      body,
      baseMass,
      meta: { ...block },
      spawnedAtMs: performance.now(),
      isFreshLocalLaunch: isFreshLaunch,
      magnetEnabled: isFreshLaunch,
      lockedToFoundation: false,
      blueprintSoundPlayed: Boolean(block.blueprintSlotId),
      wrongSpotChecked: !isFreshLaunch,
    };
    blockEntitiesRef.current.set(block.id, entityRecord);

    if (isLiveRemoteFlight && block.velocity) {
      body.velocity.set(block.velocity[0], block.velocity[1], block.velocity[2]);
      body.wakeUp();
    } else if (isLockedFromServer) {
      lockEntityStatic(entityRecord);
    } else if (block.settled || !allowRemoteFlight) {
      // On re-entry / late join, keep any unsettled snapshot block steady at its latest server coords
      // until the owner's next authoritative checkpoint arrives (zero phantom flight replay)
      body.velocity.set(0, 0, 0);
      body.angularVelocity.set(0, 0, 0);
      body.linearDamping = 0.78;
      body.angularDamping = 0.92;
      if (block.settled || block.onPlot) {
        body.sleep();
      }
    }

    if (block.isFoundation && block.onPlot) {
      const elH = (ELEMENT_MAP[block.shapeId]?.size[1] ?? 0.5) * (block.scale?.[1] ?? 1);
      if (block.position[1] - elH / 2 <= 0.48) {
        lockToFoundation(block.id);
      }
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
    setMagnetLinksCount(countGraphLinks());

    scene.remove(ent.mesh);
    world.removeBody(ent.body);
    blockEntitiesRef.current.delete(blockId);
  };

  /**
   * Computes exact rotated world-space half-extents [hx, hy, hz] for an entity's oriented bounding box.
   */
  const getWorldHalfExtents = (ent: {
    body: CANNON.Body;
    meta: PlacedBlock3D;
  }): [number, number, number] => {
    const def = ELEMENT_MAP[ent.meta.shapeId] ?? ELEMENT_MAP.cube;
    const sc = ent.meta.scale ?? [1, 1, 1];
    const hx = (def.size[0] * sc[0]) / 2;
    const hy = (def.size[1] * sc[1]) / 2;
    const hz = (def.size[2] * sc[2]) / 2;
    const qx = ent.body.quaternion.x;
    const qy = ent.body.quaternion.y;
    const qz = ent.body.quaternion.z;
    const qw = ent.body.quaternion.w;
    // Rotation matrix elements from unit quaternion
    const m00 = 1 - 2 * (qy * qy + qz * qz);
    const m01 = 2 * (qx * qy - qz * qw);
    const m02 = 2 * (qx * qz + qy * qw);
    const m10 = 2 * (qx * qy + qz * qw);
    const m11 = 1 - 2 * (qx * qx + qz * qz);
    const m12 = 2 * (qy * qz - qx * qw);
    const m20 = 2 * (qx * qz - qy * qw);
    const m21 = 2 * (qy * qz + qx * qw);
    const m22 = 1 - 2 * (qx * qx + qy * qy);
    return [
      Math.abs(m00) * hx + Math.abs(m01) * hy + Math.abs(m02) * hz,
      Math.abs(m10) * hx + Math.abs(m11) * hy + Math.abs(m12) * hz,
      Math.abs(m20) * hx + Math.abs(m21) * hy + Math.abs(m22) * hz,
    ];
  };

  /**
   * Recalculates real structural support after dynamite or mini-dynamite removes one or more blocks.
   * Uses rotated world-space AABBs so rotated beams/slabs/walls never float or false-collapse.
   * Strictly propagates support via true vertical bearing contact (not lateral magnet glue).
   * Removes real Cannon-es LockConstraints on unsupported blocks so they fall naturally under gravity.
   * Returns the number of blocks unlocked to fall.
   */
  const recalculatePostExplosionPhysics = (
    epicenter?: THREE.Vector3,
    blastRadius = DYNAMITE_BLAST_RADIUS,
    applyBlastImpulse = false,
    markForSync = true,
  ): number => {
    const world = worldRef.current;
    if (!world) return 0;
    const nowMs = performance.now();
    const groundedIds = new Set<string>();
    const halfExtentsMap = new Map<string, [number, number, number]>();

    // 1. Precompute exact rotated half-extents & validate ground/pad support (pad top = 0.40)
    for (const [id, ent] of blockEntitiesRef.current.entries()) {
      const he = getWorldHalfExtents(ent);
      halfExtentsMap.set(id, he);
      const bottomY = ent.body.position.y - he[1];
      const onPadXZ =
        Math.abs(ent.body.position.x) <= 4.7 && Math.abs(ent.body.position.z) <= 3.7;
      const onGroundOutside = !onPadXZ && bottomY <= 0.12 && bottomY >= -0.25;
      const isActuallyOnPad = onPadXZ && bottomY <= 0.49 && bottomY >= -0.25;

      if (!isActuallyOnPad && ent.lockedToFoundation) {
        const fCons = foundationConstraintsRef.current.get(id);
        if (fCons) {
          world.removeConstraint(fCons);
          foundationConstraintsRef.current.delete(id);
        }
        ent.lockedToFoundation = false;
        ent.meta.isFoundation = false;
      }

      if (isActuallyOnPad || onGroundOutside) {
        groundedIds.add(id);
      }
    }

    // 2. BFS structural support graph from grounded blocks strictly via true vertical bearing contact
    const supportedIds = new Set<string>(groundedIds);
    const queue = Array.from(groundedIds);

    const hasVerticalSupport = (upperId: string, lowerId: string): boolean => {
      const u = blockEntitiesRef.current.get(upperId);
      const l = blockEntitiesRef.current.get(lowerId);
      if (!u || !l) return false;
      const uHe = halfExtentsMap.get(upperId) ?? [0.3, 0.25, 0.3];
      const lHe = halfExtentsMap.get(lowerId) ?? [0.3, 0.25, 0.3];
      const uBottom = u.body.position.y - uHe[1];
      const lTop = l.body.position.y + lHe[1];
      const vGap = uBottom - lTop;
      // Must be resting on top of lower block (small overlap or tiny tolerance gap)
      if (vGap < -0.24 || vGap > 0.14) return false;
      // Require meaningful XZ overlap (not just grazing side edges)
      const minOverlapX = Math.min(0.06, Math.min(uHe[0], lHe[0]) * 0.25);
      const minOverlapZ = Math.min(0.06, Math.min(uHe[2], lHe[2]) * 0.25);
      const overlapX = uHe[0] + lHe[0] - Math.abs(u.body.position.x - l.body.position.x);
      const overlapZ = uHe[2] + lHe[2] - Math.abs(u.body.position.z - l.body.position.z);
      return overlapX >= minOverlapX && overlapZ >= minOverlapZ;
    };

    while (queue.length > 0) {
      const currId = queue.shift()!;
      for (const [candId] of blockEntitiesRef.current.entries()) {
        if (supportedIds.has(candId)) continue;
        if (hasVerticalSupport(candId, currId)) {
          supportedIds.add(candId);
          queue.push(candId);
        }
      }
    }

    // 3. Remove physical Cannon-es LockConstraints involving ANY unsupported block
    //    so side-glued or formerly stacked pieces can never stay suspended in mid-air!
    const keptConstraints: typeof lockConstraintsRef.current = [];
    for (const item of lockConstraintsRef.current) {
      if (!supportedIds.has(item.idA) || !supportedIds.has(item.idB)) {
        world.removeConstraint(item.constraint);
        lockLinksRef.current.get(item.idA)?.delete(item.idB);
        lockLinksRef.current.get(item.idB)?.delete(item.idA);
      } else {
        keptConstraints.push(item);
      }
    }
    lockConstraintsRef.current = keptConstraints;

    // 4. Keep supported blocks rock-solid STATIC; unlock ONLY unsupported blocks so they fall naturally under gravity
    let droppedCount = 0;
    for (const [id, ent] of blockEntitiesRef.current.entries()) {
      const isSupported = supportedIds.has(id);

      if (!isSupported) {
        droppedCount += 1;
        const neighbors = lockLinksRef.current.get(id);
        if (neighbors) {
          for (const nId of Array.from(neighbors)) {
            lockLinksRef.current.get(nId)?.delete(id);
            const nEnt = blockEntitiesRef.current.get(nId);
            if (nEnt) {
              nEnt.meta.magnetLinks = Array.from(lockLinksRef.current.get(nId) ?? []);
            }
          }
          neighbors.clear();
        }
        ent.meta.magnetLinks = [];
        unlockEntityDynamic(ent);
        ent.spawnedAtMs = nowMs;
        ent.body.linearDamping = 0.06;
        ent.body.angularDamping = 0.18;
        ent.magnetEnabled = false;
        ent.magnetSuppressUntilMs = nowMs + 850;
        ent.body.wakeUp();
        ent.body.velocity.y = Math.min(ent.body.velocity.y, -0.35);

        // Apply outward shockwave push ONLY for big thrown area dynamite (never for mini/precision charges!)
        if (applyBlastImpulse && epicenter) {
          const dx = ent.body.position.x - epicenter.x;
          const dy = ent.body.position.y - epicenter.y;
          const dz = ent.body.position.z - epicenter.z;
          const dist = Math.hypot(dx, dy, dz);
          if (dist < blastRadius * 2.1 && dist > 0.05) {
            const push = Math.max(0.25, 1.15 * (1 - dist / (blastRadius * 2.1)));
            ent.body.velocity.x += (dx / dist) * push;
            ent.body.velocity.z += (dz / dist) * push;
          }
        }
        if (markForSync) {
          dirtySyncIdsRef.current.add(id);
          localModifiedIdsRef.current.add(id);
        }
      } else {
        // Supported block stays completely stationary and undamaged
        ent.meta.magnetLinks = Array.from(lockLinksRef.current.get(id) ?? []);
        if (ent.meta.settled && ent.meta.onPlot) {
          lockEntityStatic(ent);
        }
      }
    }
    setMagnetLinksCount(countGraphLinks());
    return droppedCount;
  };

  useEffect(() => {
    registerRemoteHandlers({
      onRemoteLaunch: (tId, block) => {
        if (tId !== liveConfigRef.current.team.id) return;
        spawnEntity(block, false, true);
        soundEngine.playLaunch(0.65);
      },
      onRemoteSync: (tId, blocks) => {
        if (tId !== liveConfigRef.current.team.id) return;
        const myId = liveConfigRef.current.player.id;
        const nowMs = performance.now();
        const incomingIds = new Set(blocks.map((b) => b.id));
        let removedAny = false;
        for (const existingId of Array.from(blockEntitiesRef.current.keys())) {
          if (!incomingIds.has(existingId)) {
            removeEntity(existingId);
            dirtySyncIdsRef.current.delete(existingId);
            localModifiedIdsRef.current.delete(existingId);
            removedAny = true;
          }
        }
        if (removedAny) {
          setPendingDynamiteConfirm((prev) => {
            if (!prev || prev.targetBlockIds.length === 0) return prev;
            const stillExists = prev.targetBlockIds.some((tid) => incomingIds.has(tid));
            return stillExists ? prev : null;
          });
        }
        for (const b of blocks) {
          const ent = blockEntitiesRef.current.get(b.id);
          if (!ent) {
            // New settled/late blocks spawn cleanly at authoritative coordinates without replaying old launches
            spawnEntity(b, false, false);
          } else {
            // Never snap-override an actively flying fresh local launch unless server already settled it
            const isFreshLocalFlying =
              ent.isFreshLocalLaunch &&
              b.ownerId === myId &&
              !b.settled &&
              nowMs - ent.spawnedAtMs < 3500;
            if (isFreshLocalFlying) continue;

            // Never snap-freeze a block we just unlocked to fall after dynamite/mini-dynamite removal
            const isLocallyFallingAfterBlast =
              localModifiedIdsRef.current.has(b.id) &&
              !ent.meta.settled &&
              ent.body.type === CANNON.Body.DYNAMIC &&
              nowMs - ent.spawnedAtMs < 6000;
            if (isLocallyFallingAfterBlast) continue;

            if (b.settled || b.ownerId !== myId) {
              const dist = Math.hypot(
                ent.body.position.x - b.position[0],
                ent.body.position.y - b.position[1],
                ent.body.position.z - b.position[2],
              );
              // Ignore sub-1.8cm echo differences on already-settled stationary blocks to prevent jitter/wakeups
              const alreadySettledSameSpot = b.settled && ent.meta.settled && dist < 0.018;
              if (!alreadySettledSameSpot) {
                if (b.settled || dist > 1.1 || nowMs - ent.spawnedAtMs > 2200) {
                  ent.body.position.set(...b.position);
                  ent.body.quaternion.set(...b.quaternion);
                } else {
                  ent.body.position.x += (b.position[0] - ent.body.position.x) * 0.4;
                  ent.body.position.y += (b.position[1] - ent.body.position.y) * 0.4;
                  ent.body.position.z += (b.position[2] - ent.body.position.z) * 0.4;
                  ent.body.quaternion.set(...b.quaternion);
                }
              }
              const isRemoteLocked =
                b.status === 'locked' || (b.settled && b.onPlot && b.status !== 'settling');
              if (isRemoteLocked) {
                ent.meta.onPlot = b.onPlot;
                lockEntityStatic(ent);
              } else if (b.settled) {
                ent.body.velocity.set(0, 0, 0);
                ent.body.angularVelocity.set(0, 0, 0);
                ent.body.linearDamping = 0.78;
                ent.body.angularDamping = 0.92;
                ent.body.sleep();
              } else if (b.status === 'settling') {
                unlockEntityDynamic(ent);
                if (Array.isArray(b.velocity)) {
                  ent.body.velocity.set(b.velocity[0], b.velocity[1], b.velocity[2]);
                }
              } else if (Array.isArray(b.velocity)) {
                if (ent.body.type === CANNON.Body.STATIC) unlockEntityDynamic(ent);
                ent.body.wakeUp();
                ent.body.velocity.set(b.velocity[0], b.velocity[1], b.velocity[2]);
              }
              ent.meta.settled = b.settled || isRemoteLocked;
              ent.meta.onPlot = b.onPlot;
              ent.meta.status = isRemoteLocked ? 'locked' : (b.status ?? (b.settled ? 'settling' : 'flying'));
              ent.meta.blueprintSlotId = b.blueprintSlotId ?? null;
              ent.meta.accuracyBonus = b.accuracyBonus ?? ent.meta.accuracyBonus ?? 0;
              if (b.isFoundation && b.onPlot && !ent.lockedToFoundation) {
                const elH = (ELEMENT_MAP[b.shapeId]?.size[1] ?? 0.5) * (b.scale?.[1] ?? 1);
                if (b.position[1] - elH / 2 <= 0.48) {
                  lockToFoundation(b.id);
                }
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
        }
        // Recalculate support AFTER applying snapshot positions so stale `settled: true`
        // flags in the deletion snapshot never re-lock newly unsupported blocks in mid-air.
        if (removedAny) {
          recalculatePostExplosionPhysics(undefined, 0, false, false);
        }
      },
      onRemoteReclaim: (tId, blockId) => {
        if (tId !== liveConfigRef.current.team.id) return;
        removeEntity(blockId);
        dirtySyncIdsRef.current.delete(blockId);
        localModifiedIdsRef.current.delete(blockId);
        recalculatePostExplosionPhysics(undefined, 0, false, false);
      },
    });
  }, [registerRemoteHandlers]);

  // Rebuild Transparent 3D Blueprint Overlay & Targets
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
      const sc = slot.scale ?? [1, 1, 1];
      const w = elDef.size[0] * sc[0];
      const h = elDef.size[1] * sc[1];
      const d = elDef.size[2] * sc[2];
      const isFilled = filledIds.has(slot.id);
      const isTargetStage = !isFilled && slot.stage === blueprintProgress.activeStage;

      const slotObj = new THREE.Group();
      slotObj.position.set(...slot.position);
      slotObj.rotation.y = THREE.MathUtils.degToRad(slot.yawDeg);

      const boxGeo = new THREE.BoxGeometry(w, h, d);
      const fillMat = new THREE.MeshBasicMaterial({
        color: isFilled ? '#68D33B' : isTargetStage ? '#48C9D8' : '#7548E8',
        transparent: true,
        opacity: isFilled ? 0.08 : isTargetStage ? 0.24 : 0.1,
        depthWrite: false,
      });
      const fillMesh = new THREE.Mesh(boxGeo, fillMat);
      fillMesh.renderOrder = 5;
      slotObj.add(fillMesh);

      const edgeGeo = new THREE.EdgesGeometry(boxGeo);
      const edgeMat = new THREE.LineBasicMaterial({
        color: isFilled ? '#68D33B' : isTargetStage ? '#B7F542' : '#7DD3FC',
        transparent: true,
        opacity: isFilled ? 0.42 : isTargetStage ? 0.95 : 0.5,
        depthTest: false,
      });
      const edges = new THREE.LineSegments(edgeGeo, edgeMat);
      edges.renderOrder = 6;
      slotObj.add(edges);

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
  }, [activeBlueprint, blueprintProgress, blueprintVisible, sceneReadyTick]);

  // Rebuild all team slingshot stations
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

      // Unoccupied stations keep static idle bands; occupied teammate stations get live stretching bands
      if (!isMine && !occupant) {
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
  }, [team.slingshotSlots, team.members, mySlingshotSlot.id, player.color, sceneReadyTick]);

  // Reconcile 3D Live Teammate Avatars + Slingshot Bands + Aim Arcs + Held Elements from server presence
  useEffect(() => {
    const avatarRoot = remoteAvatarsGroupRef.current;
    const bank = bankRef.current;
    if (!avatarRoot || !bank) return;

    const remoteMembers = team.members.filter((m) => m.id !== player.id);
    const activeIds = new Set(remoteMembers.map((m) => m.id));

    // Remove departed teammates cleanly
    for (const [uid, entry] of Array.from(remoteAvatarsRef.current.entries())) {
      if (!activeIds.has(uid)) {
        avatarRoot.remove(entry.group);
        avatarRoot.remove(entry.bandL);
        avatarRoot.remove(entry.bandR);
        for (const d of entry.aimDots) avatarRoot.remove(d);
        entry.aimDotMat.dispose();
        if (entry.heldMesh) avatarRoot.remove(entry.heldMesh);
        entry.spriteTex.dispose();
        entry.spriteMat.dispose();
        remoteAvatarsRef.current.delete(uid);
      }
    }

    const presenceMap = new Map((team.presence ?? []).map((pr) => [pr.uid, pr]));
    if (!remoteBandMatRef.current) {
      remoteBandMatRef.current = new THREE.MeshStandardMaterial({ color: '#FFB83D', roughness: 0.35 });
    }
    if (!remoteAimDotGeoRef.current) {
      remoteAimDotGeoRef.current = new THREE.SphereGeometry(0.055, 8, 8);
    }
    const bandMat = remoteBandMatRef.current;
    const aimDotGeo = remoteAimDotGeoRef.current;

    for (const m of remoteMembers) {
      const pr = presenceMap.get(m.id);
      const slot =
        team.slingshotSlots.find((s) => s.id === (pr?.slingshotSlotId || m.slingshotSlotId)) ??
        team.slingshotSlots[0] ??
        createDefaultSlingshotSlots()[0];
      const slotBasis = computeSlotBasis(slot);
      const defaultPos = slotBasis.base.clone().addScaledVector(slotBasis.fwd, -1.05);
      const targetPos = pr
        ? new THREE.Vector3(pr.position[0], pr.position[1], pr.position[2])
        : defaultPos;
      const targetYaw = pr ? pr.lookYaw : slot.yaw;
      const status: PresenceStatus = pr?.status ?? (m.online ? 'in_game' : 'offline');
      const heldShape = pr?.heldShapeId ?? 'brick_block';
      const heldMat = (pr?.heldMaterialId ?? 'brick') as MaterialId;
      const heldKey = `${heldShape}:${heldMat}:${m.color}`;
      const avatarKey = `${m.avatarId}:${m.color}`;
      const badgeKey = `${m.name}:${m.role}:${status}:${m.color}:${pr?.lastAction ?? ''}`;

      let entry = remoteAvatarsRef.current.get(m.id);
      if (!entry) {
        const group = buildAvatarCharacter3D(m.avatarId, m.color);
        group.position.copy(targetPos);
        group.rotation.y = targetYaw;
        const ov = createAvatarOverheadSprite(m.name, m.role, status, m.color, pr?.lastAction ?? undefined);
        ov.sprite.position.set(0, 1.92, 0);
        group.add(ov.sprite);

        const bandL = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1, 8), bandMat);
        const bandR = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1, 8), bandMat);

        const aimDotMat = new THREE.MeshBasicMaterial({
          color: m.color,
          transparent: true,
          opacity: 0.78,
        });
        const aimDots: THREE.Mesh[] = [];
        for (let i = 0; i < 6; i += 1) {
          const dm = new THREE.Mesh(aimDotGeo, aimDotMat);
          dm.visible = false;
          avatarRoot.add(dm);
          aimDots.push(dm);
        }

        avatarRoot.add(group, bandL, bandR);

        entry = {
          group,
          avatarKey,
          sprite: ov.sprite,
          spriteTex: ov.texture,
          spriteMat: ov.material,
          bandL,
          bandR,
          aimDots,
          aimDotMat,
          heldMesh: null,
          heldKey: '',
          badgeKey,
          slotId: slot.id,
          targetPos,
          targetYaw,
          aiming: Boolean(pr?.aiming),
          pullRatio: pr?.pullRatio ?? 0,
          aimYawDeg: pr?.aimYawDeg ?? 0,
          aimPitchDeg: pr?.aimPitchDeg ?? 0,
          status,
        };
        remoteAvatarsRef.current.set(m.id, entry);
      } else {
        entry.slotId = slot.id;
        entry.targetPos.copy(targetPos);
        entry.targetYaw = targetYaw;
        entry.aiming = Boolean(pr?.aiming);
        entry.pullRatio = pr?.pullRatio ?? 0;
        entry.aimYawDeg = pr?.aimYawDeg ?? 0;
        entry.aimPitchDeg = pr?.aimPitchDeg ?? 0;
        entry.status = status;

        // Rebuild 3D character mesh live when teammate updates their avatar or color
        if (entry.avatarKey !== avatarKey) {
          const prevPos = entry.group.position.clone();
          const prevRotY = entry.group.rotation.y;
          entry.group.remove(entry.sprite);
          avatarRoot.remove(entry.group);
          const rebuilt = buildAvatarCharacter3D(m.avatarId, m.color);
          rebuilt.position.copy(prevPos);
          rebuilt.rotation.y = prevRotY;
          rebuilt.add(entry.sprite);
          avatarRoot.add(rebuilt);
          entry.group = rebuilt;
          entry.avatarKey = avatarKey;
          entry.aimDotMat.color.set(m.color);
        }

        if (entry.badgeKey !== badgeKey) {
          entry.badgeKey = badgeKey;
          entry.group.remove(entry.sprite);
          entry.spriteTex.dispose();
          entry.spriteMat.dispose();
          const ov = createAvatarOverheadSprite(m.name, m.role, status, m.color, pr?.lastAction ?? undefined);
          ov.sprite.position.set(0, 1.92, 0);
          entry.group.add(ov.sprite);
          entry.sprite = ov.sprite;
          entry.spriteTex = ov.texture;
          entry.spriteMat = ov.material;
        }
      }

      // Update status halo color
      const ringColor =
        status === 'in_game' ? '#68D33B' : status === 'connecting' ? '#FFB83D' : '#94A3B8';
      entry.group.traverse((child) => {
        if (child.userData.isStatusRing) {
          const mat = (child as THREE.Mesh).material as THREE.MeshBasicMaterial;
          mat.color.set(ringColor);
        }
      });

      // Build or update teammate's held block/dynamite mesh in their slingshot
      if (entry.heldKey !== heldKey) {
        if (entry.heldMesh) avatarRoot.remove(entry.heldMesh);
        if (heldShape === 'mini_dynamite') {
          entry.heldMesh = createMiniDynamiteMesh3D(0.78);
        } else if (heldShape === 'dynamite') {
          entry.heldMesh = buildDynamiteBundleMesh(0.85);
        } else {
          const shape = (ELEMENT_MAP[heldShape as ShapeId] ? heldShape : 'brick_block') as ShapeId;
          const built = createElementMesh3D(shape, heldMat, bank, m.color);
          built.scale.setScalar(0.58);
          entry.heldMesh = built;
        }
        entry.heldKey = heldKey;
        avatarRoot.add(entry.heldMesh);
      }
      if (entry.heldMesh) {
        entry.heldMesh.visible = status !== 'offline';
      }
      // Always show bands on occupied remote slingshots (relaxed when offline, live-stretched when online)
      entry.bandL.visible = true;
      entry.bandR.visible = true;
    }
  }, [team.members, team.presence, team.slingshotSlots, player.id, sceneReadyTick]);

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
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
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
    const camera = new THREE.PerspectiveCamera(getResponsiveFov(aspect), aspect, 0.1, 140);
    cameraRef.current = camera;

    const initBasis = liveConfigRef.current.myBasis;
    camera.position
      .copy(initBasis.base)
      .addScaledVector(initBasis.fwd, -6.0)
      .addScaledVector(initBasis.right, 2.0)
      .add(new THREE.Vector3(0, 2.3, 0));
    camera.lookAt(initBasis.right.x * 0.3, 0.7, initBasis.right.z * 0.3);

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

    const world = new CANNON.World({
      gravity: new CANNON.Vec3(0, GRAVITY_Y, 0),
      allowSleep: true,
    });
    const solver = new CANNON.GSSolver();
    solver.iterations = 18;
    solver.tolerance = 0.0005;
    world.solver = solver;
    world.defaultContactMaterial.contactEquationStiffness = 1e6;
    world.defaultContactMaterial.contactEquationRelaxation = 4;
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
          friction: Math.max(0.8, def.friction),
          restitution: Math.min(0.08, def.restitution * 0.3),
          contactEquationStiffness: 1e6,
          contactEquationRelaxation: 4,
        }),
      );
      for (const [mId2, cMat2] of Object.entries(cMats) as [MaterialId, CANNON.Material][]) {
        const def2 = MATERIAL_3D_MAP[mId2];
        world.addContactMaterial(
          new CANNON.ContactMaterial(cMat, cMat2, {
            friction: Math.max(0.45, (def.friction + def2.friction) / 2),
            restitution: Math.min(0.12, ((def.restitution + def2.restitution) / 2) * 0.45),
            contactEquationStiffness: 1e6,
            contactEquationRelaxation: 4,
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

    const bpGroup = new THREE.Group();
    scene.add(bpGroup);
    blueprintGroupRef.current = bpGroup;

    const slingshotStationsGroup = new THREE.Group();
    scene.add(slingshotStationsGroup);
    slingshotVisualsGroupRef.current = slingshotStationsGroup;

    const remoteAvatarsGroup = new THREE.Group();
    scene.add(remoteAvatarsGroup);
    remoteAvatarsGroupRef.current = remoteAvatarsGroup;

    const activeBandMat = new THREE.MeshStandardMaterial({ color: '#FFB83D', roughness: 0.35 });
    const bandLeft = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 1, 8), activeBandMat);
    const bandRight = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 1, 8), activeBandMat);
    scene.add(bandLeft, bandRight);

    const buildPreviewMesh = (tool: MaterialStockKey, matId: MaterialId, playerClr: string) => {
      if (tool === 'mini_dynamite') {
        return createMiniDynamiteMesh3D(0.95);
      }
      if (tool === 'dynamite') {
        return buildDynamiteBundleMesh(0.95);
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
    const dashMatDynamite = new THREE.MeshStandardMaterial({
      color: '#FF5A4E',
      emissive: '#FFB83D',
      emissiveIntensity: 0.45,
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

    // Blast-radius preview ring for Dynamite Throw mode
    const blastPreviewMat = new THREE.MeshBasicMaterial({
      color: '#EF4444',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.68,
    });
    const blastPreviewRing = new THREE.Mesh(
      new THREE.RingGeometry(DYNAMITE_BLAST_RADIUS - 0.1, DYNAMITE_BLAST_RADIUS, 40),
      blastPreviewMat,
    );
    blastPreviewRing.rotation.x = -Math.PI / 2;
    blastPreviewRing.visible = false;
    scene.add(blastPreviewRing);

    // Selection wireframe box for Precision Dynamite target highlight
    const precisionHighlightBox = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial({
        color: '#FF453A',
        wireframe: true,
        transparent: true,
        opacity: 0.95,
      }),
    );
    precisionHighlightBox.visible = false;
    scene.add(precisionHighlightBox);

    // Aim-on-block highlight + socket markers + ghost landing preview
    const aimBlockHighlightBox = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial({
        color: '#38BDF8',
        wireframe: true,
        transparent: true,
        opacity: 0.92,
      }),
    );
    aimBlockHighlightBox.visible = false;
    scene.add(aimBlockHighlightBox);

    const aimSocketMat = new THREE.MeshBasicMaterial({
      color: '#22D3EE',
      transparent: true,
      opacity: 0.95,
    });
    const aimSocketGeo = new THREE.SphereGeometry(0.055, 10, 10);
    const aimSocketMarkers: THREE.Mesh[] = [];
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(aimSocketGeo, aimSocketMat);
      m.visible = false;
      m.renderOrder = 9;
      scene.add(m);
      aimSocketMarkers.push(m);
    }

    const buildGhostPreviewMesh = (
      tool: MaterialStockKey,
      matId: MaterialId,
      playerClr: string,
    ): THREE.Group => {
      if (tool === 'dynamite' || tool === 'mini_dynamite') return new THREE.Group();
      const g = createElementMesh3D(tool, matId, bank, playerClr);
      g.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        const orig = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
        const cloned = orig?.clone();
        if (cloned && 'transparent' in cloned) {
          const std = cloned as THREE.MeshStandardMaterial;
          std.transparent = true;
          std.opacity = 0.45;
          std.depthWrite = false;
          std.emissive = new THREE.Color('#22D3EE');
          std.emissiveIntensity = 0.25;
          mesh.material = std;
        }
      });
      return g;
    };
    let ghostPreviewMesh = buildGhostPreviewMesh(
      liveConfigRef.current.selectedTool,
      liveConfigRef.current.selectedMaterial,
      player.color,
    );
    ghostPreviewMesh.visible = false;
    scene.add(ghostPreviewMesh);
    let lastGhostKey = `${liveConfigRef.current.selectedTool}:${liveConfigRef.current.selectedMaterial}`;
    const aimRaycaster = new THREE.Raycaster();
    const _aimSegPrev = new THREE.Vector3();
    const _aimSegCurr = new THREE.Vector3();
    const _aimSegDir = new THREE.Vector3();
    const _sockTmp = new THREE.Vector3();
    const _blkQuatTmp = new THREE.Quaternion();

    // 3D Flying Dynamite Stick + Quadcopter Drone + Explosion Wave + Sparks
    const thrownDynamiteMesh = buildDynamiteBundleMesh(1.1);
    thrownDynamiteMesh.visible = false;
    scene.add(thrownDynamiteMesh);

    const droneGroup = buildQuadcopterDroneGroup();
    droneGroup.visible = false;
    scene.add(droneGroup);

    const attachedDroneDynamite = buildDynamiteBundleMesh(0.95);
    attachedDroneDynamite.visible = false;
    scene.add(attachedDroneDynamite);

    const attachedMiniDynamite = createMiniDynamiteMesh3D(0.95);
    attachedMiniDynamite.visible = false;
    scene.add(attachedMiniDynamite);

    const blastSphereMat = new THREE.MeshBasicMaterial({
      color: '#FF6B2C',
      transparent: true,
      opacity: 0.75,
    });
    const blastSphere = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), blastSphereMat);
    blastSphere.visible = false;
    scene.add(blastSphere);

    const blastRingMeshMat = new THREE.MeshBasicMaterial({
      color: '#FFB83D',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
    });
    const blastShockRing = new THREE.Mesh(new THREE.RingGeometry(0.75, 1.0, 32), blastRingMeshMat);
    blastShockRing.rotation.x = -Math.PI / 2;
    blastShockRing.visible = false;
    scene.add(blastShockRing);

    const sparkMeshes: THREE.Mesh[] = [];
    const sparkGeo = new THREE.SphereGeometry(0.08, 6, 6);
    const sparkMat = new THREE.MeshBasicMaterial({ color: '#FFD447' });
    const sparkDirs: THREE.Vector3[] = [];
    for (let i = 0; i < 16; i++) {
      const sp = new THREE.Mesh(sparkGeo, sparkMat);
      sp.visible = false;
      scene.add(sp);
      sparkMeshes.push(sp);
      sparkDirs.push(
        new THREE.Vector3(Math.cos((i / 16) * Math.PI * 2), 0.55 + (i % 3) * 0.35, Math.sin((i / 16) * Math.PI * 2)).normalize(),
      );
    }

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

    lockLinksRef.current.clear();
    lockConstraintsRef.current = [];
    foundationConstraintsRef.current.clear();
    setMagnetLinksCount(0);
    for (const b of team.blocks) {
      spawnEntity(b, false, false);
    }
    // Trigger slingshots, blueprint ghosts, and live teammate avatar effects now that 3D groups exist
    setSceneReadyTick((t) => t + 1);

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

    const _remotePullPos = new THREE.Vector3();
    const tick = () => {
      if (disposed) return;
      const dt = Math.min(0.04, clock.getDelta());
      const elapsed = clock.getElapsedTime();
      const nowMs = performance.now();
      const cfg = liveConfigRef.current;
      const basis = cfg.myBasis;

      // Local subtle WASD/Arrow movement around own slingshot station
      if (!cfg.isSpectating) {
        const keys = keysPressedRef.current;
        let moveR = 0;
        let moveF = 0;
        if (keys.has('KeyA') || keys.has('ArrowLeft')) moveR -= 1;
        if (keys.has('KeyD') || keys.has('ArrowRight')) moveR += 1;
        if (keys.has('KeyW') || keys.has('ArrowUp')) moveF += 1;
        if (keys.has('KeyS') || keys.has('ArrowDown')) moveF -= 1;
        if (moveR !== 0 || moveF !== 0) {
          const speed = 2.4;
          localMoveOffsetRef.current.right = THREE.MathUtils.clamp(
            localMoveOffsetRef.current.right + moveR * speed * dt,
            -1.7,
            1.7,
          );
          localMoveOffsetRef.current.fwd = THREE.MathUtils.clamp(
            localMoveOffsetRef.current.fwd + moveF * speed * dt,
            -1.6,
            0.85,
          );
          emitPresenceSnapshot('Перемещается по позиции', false);
        }
      }

      // Smoothly animate remote teammate 3D avatars, aiming arms, rubber bands, aim arc dots & held blocks
      for (const entry of remoteAvatarsRef.current.values()) {
        entry.group.position.lerp(entry.targetPos, Math.min(1, dt * 8));
        // Smooth yaw angle wrap
        let diffYaw = entry.targetYaw - entry.group.rotation.y;
        while (diffYaw > Math.PI) diffYaw -= Math.PI * 2;
        while (diffYaw < -Math.PI) diffYaw += Math.PI * 2;
        entry.group.rotation.y += diffYaw * Math.min(1, dt * 8);

        const rSlot =
          cfg.team.slingshotSlots.find((s) => s.id === entry.slotId) ?? cfg.mySlingshotSlot;
        const rBasis = computeSlotBasis(rSlot);
        const isOnline = entry.status !== 'offline';
        const isLiveAiming = isOnline && entry.aiming;
        const pullScale = isLiveAiming ? Math.max(0.15, entry.pullRatio) : isOnline ? 0.04 : 0.01;
        const steerRad = isOnline ? THREE.MathUtils.degToRad(-entry.aimYawDeg) : 0;
        _remotePullPos
          .copy(rBasis.anchor)
          .addScaledVector(rBasis.right, Math.sin(steerRad) * pullScale * 0.34)
          .addScaledVector(rBasis.fwd, -pullScale * 0.45)
          .add(
            new THREE.Vector3(
              0,
              -pullScale * 0.22 + (isOnline && !entry.aiming ? Math.sin(elapsed * 2.4) * 0.03 : 0),
              0,
            ),
          );

        if (entry.bandL.visible) {
          updateBand(entry.bandL, rBasis.leftFork, _remotePullPos);
          updateBand(entry.bandR, rBasis.rightFork, _remotePullPos);
        }
        if (entry.heldMesh && entry.heldMesh.visible) {
          entry.heldMesh.position.copy(_remotePullPos);
          entry.heldMesh.rotation.set(0, rBasis.yaw + steerRad, 0);
        }
        // Render live aiming trajectory dots while teammate is pulling their slingshot
        if (isLiveAiming) {
          const aimPitchRad = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(entry.aimPitchDeg || 32, 8, 75));
          const speedEst = 2.6 + Math.min(1, Math.max(0.15, entry.pullRatio)) * 4.8;
          const horizSpd = Math.cos(aimPitchRad) * speedEst;
          const dirX = rBasis.fwd.x * Math.cos(steerRad) + rBasis.right.x * Math.sin(steerRad);
          const dirZ = rBasis.fwd.z * Math.cos(steerRad) + rBasis.right.z * Math.sin(steerRad);
          const vx = dirX * horizSpd;
          const vy = Math.sin(aimPitchRad) * speedEst;
          const vz = dirZ * horizSpd;
          for (let i = 0; i < entry.aimDots.length; i += 1) {
            const dot = entry.aimDots[i];
            const tSec = (i + 1) * 0.14;
            const py = rBasis.launchOrigin.y + vy * tSec + 0.5 * GRAVITY_Y * tSec * tSec;
            if (py < 0.3) {
              dot.visible = false;
            } else {
              dot.visible = true;
              dot.position.set(
                rBasis.launchOrigin.x + vx * tSec,
                py,
                rBasis.launchOrigin.z + vz * tSec,
              );
              dot.scale.setScalar(1.0 - i * 0.1);
            }
          }
        } else {
          for (const dot of entry.aimDots) dot.visible = false;
        }
        entry.group.traverse((child) => {
          if (child.userData.isLeftArm || child.userData.isRightArm) {
            child.rotation.x = isLiveAiming ? -1.15 - pullScale * 0.35 : -0.35;
          }
        });
      }

      if (blueprintGroupRef.current) {
        blueprintGroupRef.current.traverse((obj) => {
          if (obj.userData.isTarget) {
            obj.lookAt(camera.position);
            const s = 0.92 + Math.sin(elapsed * 6) * 0.14;
            obj.scale.setScalar(s);
          }
        });
      }

      // 1. Blueprint Slot Magnetism + Foundation Lock + Neighbor Magnetism + Wrong-Spot One-Shot Sound
      let activeMagnetVisual = false;
      const bp = getBlueprintById(cfg.team.blueprintId, cfg.team.customBlueprints);
      const bpProg = getBlueprintSlotProgress(
        cfg.team.blueprintId,
        cfg.team.blocks,
        cfg.team.customBlueprints,
      );
      const claimedBpSlots = new Set<string>(bpProg.filledSlotIds);
      for (const e of blockEntitiesRef.current.values()) {
        if (e.meta.blueprintSlotId) claimedBpSlots.add(e.meta.blueprintSlotId);
      }
      const strengthNorm = cfg.magnetStrength / 100;
      const snapDist = 0.24 + 0.14 * strengthNorm;

      const candidates: MagnetBodyCandidate[] = [];
      for (const [id, ent] of blockEntitiesRef.current.entries()) {
        candidates.push({
          id,
          shapeId: ent.meta.shapeId,
          pos: ent.body.position,
          quat: ent.body.quaternion,
          onPlot: ent.meta.onPlot,
          scale: ent.meta.scale,
        });
      }

      for (const [idA, entA] of blockEntitiesRef.current.entries()) {
        const bx = entA.body.position.x;
        const by = entA.body.position.y;
        const bz = entA.body.position.z;
        const speed = entA.body.velocity.length();

        // One-shot wrong-spot detection for freshly launched blocks (never loops!)
        if (
          entA.isFreshLocalLaunch &&
          !entA.wrongSpotChecked &&
          !entA.meta.blueprintSlotId &&
          nowMs - entA.spawnedAtMs > 900 &&
          speed < 0.45 &&
          bp &&
          bp.slots.length > 0
        ) {
          entA.wrongSpotChecked = true;
          soundEngine.playWrongSpot();
        }

        if (!entA.magnetEnabled) continue;
        if ((entA.magnetSuppressUntilMs ?? 0) > nowMs) continue;
        if (nowMs - entA.spawnedAtMs < 130) continue;

        const inPlotXY = Math.abs(bx) <= 4.45 && Math.abs(bz) <= 3.45;
        const elHeight = (ELEMENT_MAP[entA.meta.shapeId]?.size[1] ?? 0.5) * (entA.meta.scale?.[1] ?? 1);
        const expectedGroundY = 0.4 + elHeight / 2;
        if (
          inPlotXY &&
          !entA.lockedToFoundation &&
          by <= expectedGroundY + 0.24 &&
          by >= 0.36 &&
          speed < 3.6
        ) {
          let snappedToBp = false;
          if (bp && bp.slots.length > 0) {
            for (const slot of bp.slots) {
              if (!slot.isFoundation || claimedBpSlots.has(slot.id)) continue;
              if (slot.stage > bpProg.activeStage) continue;
              const d = Math.hypot(bx - slot.position[0], bz - slot.position[2]);
              if (d < 0.85 && slot.shapeId === entA.meta.shapeId) {
                entA.body.position.set(slot.position[0], slot.position[1], slot.position[2]);
                const q = new THREE.Quaternion().setFromEuler(
                  new THREE.Euler(0, THREE.MathUtils.degToRad(slot.yawDeg), 0),
                );
                entA.body.quaternion.set(q.x, q.y, q.z, q.w);
                entA.meta.blueprintSlotId = slot.id;
                entA.meta.accuracyBonus = slot.points;
                claimedBpSlots.add(slot.id);
                snappedToBp = true;
                break;
              }
            }
          }
          if (!snappedToBp) {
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

        // Strict sequential stage blueprint magnetism: only active or prior unlocked stage slots
        if (cfg.magnetStrength > 0 && bp && bp.slots.length > 0) {
          let bestSlot = null;
          let bestSlotDist = 0.72;
          for (const slot of bp.slots) {
            if (claimedBpSlots.has(slot.id)) continue;
            if (slot.stage > bpProg.activeStage) continue;
            if (slot.shapeId !== entA.meta.shapeId) continue;
            const d = Math.hypot(bx - slot.position[0], by - slot.position[1], bz - slot.position[2]);
            if (d < bestSlotDist) {
              bestSlotDist = d;
              bestSlot = slot;
            }
          }
          if (bestSlot) {
            const targetQ = new THREE.Quaternion().setFromEuler(
              new THREE.Euler(0, THREE.MathUtils.degToRad(bestSlot.yawDeg), 0),
            );
            if (bestSlotDist <= 0.34 && speed < 7.5) {
              entA.body.position.set(...bestSlot.position);
              entA.body.quaternion.set(targetQ.x, targetQ.y, targetQ.z, targetQ.w);
              entA.body.velocity.set(0, 0, 0);
              entA.body.angularVelocity.set(0, 0, 0);
              entA.body.linearDamping = 0.78;
              entA.body.angularDamping = 0.92;
              entA.meta.blueprintSlotId = bestSlot.id;
              entA.meta.accuracyBonus = bestSlot.points;
              entA.meta.settled = true;
              entA.meta.onPlot = true;
              entA.magnetEnabled = false;
              claimedBpSlots.add(bestSlot.id);
              dirtySyncIdsRef.current.add(idA);
              if (bestSlot.isFoundation) {
                lockToFoundation(idA);
              } else {
                entA.body.sleep();
              }
              if (!entA.blueprintSoundPlayed) {
                entA.blueprintSoundPlayed = true;
                soundEngine.playScoreBonus();
              }
            } else {
              _magForce.set(
                bestSlot.position[0] - bx,
                bestSlot.position[1] - by,
                bestSlot.position[2] - bz,
              );
              _magForce.normalize();
              const pull = Math.min(34, 14 + 26 * strengthNorm) * entA.body.mass;
              _cannonForceVec.set(
                _magForce.x * pull - entA.body.velocity.x * 2.2 * entA.body.mass,
                _magForce.y * pull - entA.body.velocity.y * 1.8 * entA.body.mass,
                _magForce.z * pull - entA.body.velocity.z * 2.2 * entA.body.mass,
              );
              entA.body.applyForce(_cannonForceVec, entA.body.position);
            }
          }
        }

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
              scale: entA.meta.scale,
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

          if (target.distance <= snapDist && relSpeed < 7.5) {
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
            entA.body.velocity.set(0, 0, 0);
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

            const pullAccel = Math.min(34, 12 + 28 * strengthNorm) * prox * entA.body.mass;
            _cannonForceVec.set(
              _magForce.x * pullAccel - _magRelVel.x * 2.8 * entA.body.mass * Math.max(0.3, strengthNorm),
              _magForce.y * pullAccel - _magRelVel.y * 2.2 * entA.body.mass * Math.max(0.3, strengthNorm),
              _magForce.z * pullAccel - _magRelVel.z * 2.8 * entA.body.mass * Math.max(0.3, strengthNorm),
            );
            entA.body.applyForce(_cannonForceVec, entA.body.position);

            _magQuat.set(
              entA.body.quaternion.x,
              entA.body.quaternion.y,
              entA.body.quaternion.z,
              entA.body.quaternion.w,
            );
            _magQuat.slerp(target.targetQuat, Math.min(0.42, dt * (5 + 9 * strengthNorm) * prox));
            entA.body.quaternion.set(_magQuat.x, _magQuat.y, _magQuat.z, _magQuat.w);
            entA.body.angularVelocity.scale(0.45, entA.body.angularVelocity);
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

        // Already statically locked blocks stay pinned with zero drift and zero redundant syncs
        if (ent.body.type === CANNON.Body.STATIC && ent.meta.status === 'locked') {
          continue;
        }

        const bx = ent.body.position.x;
        const by = ent.body.position.y;
        const bz = ent.body.position.z;
        const inPlot = Math.abs(bx) <= 4.7 && Math.abs(bz) <= 3.7 && by >= 0.32;
        const speed = ent.body.velocity.length();
        const angSpeed = ent.body.angularVelocity.length();
        const wasSettled = ent.meta.settled;
        if (inPlot && nowMs - ent.spawnedAtMs > 650 && speed < 0.22 && angSpeed < 0.28) {
          ent.body.velocity.scale(0.6, ent.body.velocity);
          ent.body.angularVelocity.scale(0.45, ent.body.angularVelocity);
          if (speed < 0.08 && angSpeed < 0.1) {
            ent.meta.position = [bx, by, bz];
            ent.meta.quaternion = [
              ent.body.quaternion.x,
              ent.body.quaternion.y,
              ent.body.quaternion.z,
              ent.body.quaternion.w,
            ];
            ent.meta.onPlot = true;
            lockEntityStatic(ent);
            dirtySyncIdsRef.current.add(id);
            continue;
          }
        }
        const nowSettled =
          ent.body.sleepState === CANNON.Body.SLEEPING || (speed < 0.14 && angSpeed < 0.18);
        ent.meta.position = [bx, by, bz];
        ent.meta.quaternion = [
          ent.body.quaternion.x,
          ent.body.quaternion.y,
          ent.body.quaternion.z,
          ent.body.quaternion.w,
        ];
        ent.meta.onPlot = inPlot;
        ent.meta.settled = nowSettled;
        ent.meta.status = nowSettled && inPlot ? 'locked' : nowSettled ? 'settling' : 'flying';

        const isOwnedOrModified =
          ent.meta.ownerId === cfg.player.id || localModifiedIdsRef.current.has(id);
        if (isOwnedOrModified && (!nowSettled || !wasSettled)) {
          dirtySyncIdsRef.current.add(id);
        }
        if (!inPlot && speed < 0.45 && by < 0.95) {
          fallen.push(id);
        }
      }

      // Highlight selected or hovered single-block dynamite / mini-dynamite target
      const hlId = highlightTargetIdRef.current;
      const hovId = !hlId && cfg.isSingleBlockPickMode && !cfg.isDynamiteLocked ? hoverTargetIdRef.current : null;
      const activeTargetId = hlId ?? hovId;
      const hlEnt = activeTargetId ? blockEntitiesRef.current.get(activeTargetId) : undefined;
      if (hlEnt) {
        const elSz = ELEMENT_MAP[hlEnt.meta.shapeId]?.size ?? [0.6, 0.5, 0.6];
        const sc = hlEnt.meta.scale ?? [1, 1, 1];
        precisionHighlightBox.visible = true;
        precisionHighlightBox.position.copy(hlEnt.mesh.position);
        precisionHighlightBox.quaternion.copy(hlEnt.mesh.quaternion);
        const hlMat = precisionHighlightBox.material as THREE.MeshBasicMaterial;
        if (hlId) {
          hlMat.color.set(highlightTargetModeRef.current === 'mini' ? '#F97316' : '#FF453A');
          hlMat.opacity = 0.96;
          const pulse = 1.1 + Math.sin(elapsed * 12) * 0.06;
          precisionHighlightBox.scale.set(elSz[0] * sc[0] * pulse, elSz[1] * sc[1] * pulse, elSz[2] * sc[2] * pulse);
        } else {
          hlMat.color.set(cfg.isMiniDynamiteSelected ? '#FACC15' : '#FF6B6B');
          hlMat.opacity = 0.72;
          precisionHighlightBox.scale.set(elSz[0] * sc[0] * 1.06, elSz[1] * sc[1] * 1.06, elSz[2] * sc[2] * 1.06);
        }
      } else {
        precisionHighlightBox.visible = false;
      }

      syncCounter += 1;
      // Periodic 5-second checkpoint only flushes unsettled or locally modified blocks
      if (syncCounter % 300 === 0 && !cfg.isSpectating) {
        for (const [id, ent] of blockEntitiesRef.current.entries()) {
          if (
            (!ent.meta.settled || localModifiedIdsRef.current.has(id)) &&
            (ent.meta.ownerId === cfg.player.id || localModifiedIdsRef.current.has(id))
          ) {
            dirtySyncIdsRef.current.add(id);
          }
        }
      }

      if (syncCounter % 18 === 0) {
        setFallenBlockIds((prev) =>
          prev.length === fallen.length && prev.every((v, i) => v === fallen[i]) ? prev : fallen,
        );
        if (!cfg.isSpectating && !syncInFlightRef.current && dirtySyncIdsRef.current.size > 0) {
          const toSync: PlacedBlock3D[] = [];
          for (const id of dirtySyncIdsRef.current) {
            const ent = blockEntitiesRef.current.get(id);
            if (!ent) {
              dirtySyncIdsRef.current.delete(id);
              continue;
            }
            const ownerOnline = cfg.team.members.some(
              (m) => m.id === ent.meta.ownerId && m.online,
            );
            // Owner (or dynamite actor) is sole flight authority; only settle orphaned blocks if owner went offline (>8s)
            const isAuthoritative =
              ent.meta.ownerId === cfg.player.id ||
              localModifiedIdsRef.current.has(id) ||
              (!ownerOnline && !ent.meta.settled && nowMs - ent.spawnedAtMs > 8000);
            if (isAuthoritative) {
              toSync.push({
                ...ent.meta,
                velocity: ent.meta.settled
                  ? undefined
                  : [ent.body.velocity.x, ent.body.velocity.y, ent.body.velocity.z],
              });
            }
          }
          if (toSync.length > 0 && cfg.onSyncBlocks) {
            syncInFlightRef.current = true;
            Promise.resolve(cfg.onSyncBlocks(cfg.team.id, toSync))
              .then((confirmed) => {
                if (Array.isArray(confirmed)) {
                  for (const cid of confirmed) {
                    dirtySyncIdsRef.current.delete(cid);
                    const curEnt = blockEntitiesRef.current.get(cid);
                    // Keep fall-sync authority until an explosion-dropped block finishes landing
                    if (!curEnt || curEnt.meta.settled) {
                      localModifiedIdsRef.current.delete(cid);
                    }
                  }
                } else {
                  for (const b of toSync) {
                    dirtySyncIdsRef.current.delete(b.id);
                    const curEnt = blockEntitiesRef.current.get(b.id);
                    if (!curEnt || curEnt.meta.settled) {
                      localModifiedIdsRef.current.delete(b.id);
                    }
                  }
                }
              })
              .catch(() => {
                // Keep dirty IDs queued for next retry
              })
              .finally(() => {
                syncInFlightRef.current = false;
              });
          }
        }
      }

      // 4. Camera Positioning + Subtle Station Offset + Orbit/Zoom + Explosion Kick
      const camOff = cameraOffsetRef.current;
      const moveOff = localMoveOffsetRef.current;
      const preset = cfg.cameraPreset;
      if (preset === 'first_person') {
        _camTarget
          .copy(basis.base)
          .addScaledVector(basis.fwd, -6.0 + moveOff.fwd * 0.65)
          .addScaledVector(basis.right, 2.0 + moveOff.right * 0.65)
          .add(new THREE.Vector3(0, 2.3, 0));
        _camLook.set(basis.right.x * 0.3, 0.7, basis.right.z * 0.3);
      } else if (preset === 'side') {
        _camTarget.set(9.4, 3.8, 4.8);
        _camLook.set(0, 1.0, 0);
      } else {
        _camTarget.set(0, 11.4, 5.2);
        _camLook.set(0, 0.4, 0);
      }

      // Apply user orbit & zoom smoothly around _camLook
      const relCam = _camTarget.clone().sub(_camLook);
      if (Math.abs(camOff.yaw) > 0.001) {
        relCam.applyAxisAngle(_upVec, camOff.yaw);
      }
      if (Math.abs(camOff.pitch) > 0.001) {
        const horizLen = Math.hypot(relCam.x, relCam.z);
        relCam.y = THREE.MathUtils.clamp(relCam.y + camOff.pitch * horizLen * 0.55, 0.9, 14.5);
      }
      relCam.multiplyScalar(camOff.zoom);
      _camTarget.copy(_camLook).add(relCam);

      // Explosion camera kick
      if (blastAnimRef.current?.active && blastAnimRef.current.cameraKick > 0.01) {
        const k = blastAnimRef.current.cameraKick;
        _camTarget.x += Math.sin(elapsed * 55) * k;
        _camTarget.y += Math.cos(elapsed * 47) * k * 0.7;
        blastAnimRef.current.cameraKick *= 0.88;
      }

      camera.position.x = THREE.MathUtils.damp(camera.position.x, _camTarget.x, 6, dt);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, _camTarget.y, 6, dt);
      camera.position.z = THREE.MathUtils.damp(camera.position.z, _camTarget.z, 6, dt);
      _currLook.x = THREE.MathUtils.damp(_currLook.x, _camLook.x, 6, dt);
      _currLook.y = THREE.MathUtils.damp(_currLook.y, _camLook.y, 6, dt);
      _currLook.z = THREE.MathUtils.damp(_currLook.z, _camLook.z, 6, dt);
      camera.lookAt(_currLook);

      // 5. Update Preview Mesh, Bands & Trajectory Line (Raycasts existing 3D blocks + Blueprint + Ground!)
      const previewKey = `${cfg.selectedTool}:${cfg.selectedMaterial}:${cfg.yawSteps}`;
      if (previewKey !== lastPreviewKey) {
        scene.remove(loadedPreviewMesh);
        loadedPreviewMesh = buildPreviewMesh(cfg.selectedTool, cfg.selectedMaterial, cfg.player.color);
        scene.add(loadedPreviewMesh);
        lastPreviewKey = previewKey;
      }

      const ghostKey = `${cfg.selectedTool}:${cfg.selectedMaterial}`;
      if (ghostKey !== lastGhostKey) {
        scene.remove(ghostPreviewMesh);
        ghostPreviewMesh = buildGhostPreviewMesh(cfg.selectedTool, cfg.selectedMaterial, cfg.player.color);
        ghostPreviewMesh.visible = false;
        scene.add(ghostPreviewMesh);
        lastGhostKey = ghostKey;
      }

      const stockCount = cfg.team.materials[cfg.selectedTool] ?? 0;
      const showThrowDynamiteAim = cfg.isDynamiteSelected && cfg.dynamiteMode === 'throw';
      const showSling =
        !cfg.isSpectating &&
        !cfg.isDynamiteLocked &&
        preset === 'first_person' &&
        (!cfg.isAnyDynamiteSelected || showThrowDynamiteAim);

      loadedPreviewMesh.visible = showSling && stockCount > 0 && cfg.isMyTurn;

      const aim = aimStateRef.current;
      const activeVel = aim.active
        ? aim.launchVel
        : computeLaunchVelocity(cfg.manualPower / 100, cfg.manualSteerDeg, cfg.manualPitchOffset, cfg.throwArc);

      if (showSling && cfg.isMyTurn && stockCount > 0) {
        const pullPos = aim.active ? aim.pullPos : _idlePos.copy(basis.anchor);
        if (!aim.active) pullPos.y += Math.sin(elapsed * 2.5) * 0.04;
        loadedPreviewMesh.position.copy(pullPos);
        const launchYaw = basis.yaw + (cfg.yawSteps * Math.PI) / 4;
        loadedPreviewMesh.rotation.set(0, launchYaw, 0);
        updateBand(bandLeft, basis.leftFork, pullPos);
        updateBand(bandRight, basis.rightFork, pullPos);

        const blockMeshes = Array.from(blockEntitiesRef.current.values()).map((e) => e.mesh);
        let hasHit = false;
        let hitBlockId: string | null = null;
        let hitNormal = new THREE.Vector3(0, 1, 0);
        let hitStepIdx = trajDashes.length;

        _aimSegPrev.copy(basis.launchOrigin);
        for (let i = 0; i < trajDashes.length; i++) {
          const t = (i + 1) * 0.036;
          const px = basis.launchOrigin.x + activeVel.x * t;
          const py = basis.launchOrigin.y + activeVel.y * t + 0.5 * GRAVITY_Y * t * t;
          const pz = basis.launchOrigin.z + activeVel.z * t;
          _aimSegCurr.set(px, py, pz);

          if (!hasHit && blockMeshes.length > 0 && i >= 1) {
            _aimSegDir.subVectors(_aimSegCurr, _aimSegPrev);
            const segLen = _aimSegDir.length();
            if (segLen > 0.001) {
              aimRaycaster.set(_aimSegPrev, _aimSegDir.normalize());
              aimRaycaster.near = 0;
              aimRaycaster.far = segLen;
              const hits = aimRaycaster.intersectObjects(blockMeshes, true);
              if (hits.length > 0) {
                hasHit = true;
                hitStepIdx = i;
                _hitPoint.copy(hits[0].point);
                let obj: THREE.Object3D | null = hits[0].object;
                while (obj && !obj.userData?.blockId) obj = obj.parent;
                if (obj?.userData?.blockId) {
                  hitBlockId = String(obj.userData.blockId);
                }
                if (hits[0].face) {
                  hitNormal
                    .copy(hits[0].face.normal)
                    .transformDirection(hits[0].object.matrixWorld)
                    .normalize();
                }
              }
            }
          }

          if (!hasHit && py < 0.44) {
            hasHit = true;
            hitStepIdx = i;
            _hitPoint.set(px, 0.44, pz);
            hitNormal.set(0, 1, 0);
          }

          const dash = trajDashes[i];
          dash.material = showThrowDynamiteAim
            ? dashMatDynamite
            : i % 2 === 0
              ? dashMatLime
              : dashMatWhite;
          dash.visible = i <= hitStepIdx && py >= 0.4 && (aim.active || i < 24);
          if (dash.visible) {
            _trajPos.set(px, py, pz);
            _trajTan.set(activeVel.x, activeVel.y + GRAVITY_Y * t, activeVel.z).normalize();
            dash.position.copy(_trajPos);
            dash.quaternion.setFromUnitVectors(_fwdVec, _trajTan);
          }
          _aimSegPrev.copy(_aimSegCurr);
        }

        // Aimed block highlight, magnetic sockets & ghost placement preview
        const aimedEnt = hitBlockId ? blockEntitiesRef.current.get(hitBlockId) : undefined;
        if (aimedEnt) {
          const elSz = ELEMENT_MAP[aimedEnt.meta.shapeId]?.size ?? [0.6, 0.5, 0.6];
          const sc = aimedEnt.meta.scale ?? [1, 1, 1];
          aimBlockHighlightBox.visible = true;
          aimBlockHighlightBox.position.copy(aimedEnt.mesh.position);
          aimBlockHighlightBox.quaternion.copy(aimedEnt.mesh.quaternion);
          aimBlockHighlightBox.scale.set(
            elSz[0] * sc[0] + 0.06,
            elSz[1] * sc[1] + 0.06,
            elSz[2] * sc[2] + 0.06,
          );

          if (!showThrowDynamiteAim) {
            const sockets = getElementSockets(aimedEnt.meta.shapeId, aimedEnt.meta.scale).slice(0, 6);
            _blkQuatTmp.copy(aimedEnt.mesh.quaternion);
            for (let si = 0; si < aimSocketMarkers.length; si++) {
              const mk = aimSocketMarkers[si];
              if (si < sockets.length) {
                _sockTmp.copy(sockets[si].offset).applyQuaternion(_blkQuatTmp).add(aimedEnt.mesh.position);
                mk.position.copy(_sockTmp);
                mk.visible = true;
              } else {
                mk.visible = false;
              }
            }
          } else {
            for (const mk of aimSocketMarkers) mk.visible = false;
          }
        } else {
          aimBlockHighlightBox.visible = false;
          for (const mk of aimSocketMarkers) mk.visible = false;
        }

        if (hasHit) {
          targetRing.visible = true;
          targetRing.position.copy(_hitPoint);
          targetRing.quaternion.setFromUnitVectors(_upVec, hitNormal);
          targetRing.scale.setScalar(0.9 + Math.sin(elapsed * 8) * 0.1);

          if (showThrowDynamiteAim) {
            targetRingMat.color.set('#EF4444');
            blastPreviewRing.visible = true;
            blastPreviewRing.position.set(_hitPoint.x, Math.max(0.435, _hitPoint.y + 0.02), _hitPoint.z);
            blastPreviewMat.opacity = 0.52 + Math.sin(elapsed * 7) * 0.2;
            ghostPreviewMesh.visible = false;
          } else {
            blastPreviewRing.visible = false;
            const launchQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, launchYaw, 0));
            const snapCandidate = aimedEnt
              ? findBestMagneticTarget(
                  {
                    id: '__aim_preview__',
                    shapeId: cfg.activeShape,
                    pos: _hitPoint,
                    quat: launchQuat,
                    onPlot: true,
                  },
                  [
                    {
                      id: aimedEnt.meta.id,
                      shapeId: aimedEnt.meta.shapeId,
                      pos: aimedEnt.body.position,
                      quat: aimedEnt.body.quaternion,
                      onPlot: aimedEnt.meta.onPlot,
                      scale: aimedEnt.meta.scale,
                    },
                  ],
                  100,
                  () => false,
                )
              : null;

            const activeBpSlot = bp?.slots.find(
              (sl) =>
                !bpProg.filledSlotIds.has(sl.id) &&
                sl.stage <= bpProg.activeStage &&
                sl.shapeId === cfg.activeShape &&
                Math.hypot(_hitPoint.x - sl.position[0], _hitPoint.y - sl.position[1], _hitPoint.z - sl.position[2]) < 0.85,
            );

            if (activeBpSlot) {
              ghostPreviewMesh.visible = true;
              ghostPreviewMesh.position.set(...activeBpSlot.position);
              ghostPreviewMesh.rotation.set(0, THREE.MathUtils.degToRad(activeBpSlot.yawDeg), 0);
              targetRingMat.color.set('#FFB83D');
            } else if (snapCandidate) {
              ghostPreviewMesh.visible = true;
              ghostPreviewMesh.position.copy(snapCandidate.targetCenterPos);
              ghostPreviewMesh.quaternion.copy(snapCandidate.targetQuat);
              targetRingMat.color.set('#22D3EE');
            } else {
              const sz = ELEMENT_MAP[cfg.activeShape]?.size ?? [0.5, 0.5, 0.5];
              ghostPreviewMesh.visible = true;
              ghostPreviewMesh.position.set(
                _hitPoint.x + hitNormal.x * (sz[0] * 0.5),
                Math.max(0.4 + sz[1] * 0.5, _hitPoint.y + hitNormal.y * (sz[1] * 0.5)),
                _hitPoint.z + hitNormal.z * (sz[2] * 0.5),
              );
              ghostPreviewMesh.quaternion.copy(launchQuat);
              targetRingMat.color.set('#B7F542');
            }
          }
        } else {
          targetRing.visible = false;
          blastPreviewRing.visible = false;
          ghostPreviewMesh.visible = false;
        }
      } else {
        _idlePos.copy(basis.anchor);
        loadedPreviewMesh.position.copy(_idlePos);
        updateBand(bandLeft, basis.leftFork, _idlePos);
        updateBand(bandRight, basis.rightFork, _idlePos);
        for (const d of trajDashes) d.visible = false;
        targetRing.visible = false;
        blastPreviewRing.visible = false;
        aimBlockHighlightBox.visible = false;
        ghostPreviewMesh.visible = false;
        for (const mk of aimSocketMarkers) mk.visible = false;
      }

      // 6. Animate Dynamite Throw / Quadcopter Drone / Explosion Shockwave
      const tAnim = throwAnimRef.current;
      if (tAnim?.active) {
        const elSec = (nowMs - tAnim.startedAtMs) / 1000;
        const durSec = tAnim.durationMs / 1000;
        if (elSec < durSec) {
          thrownDynamiteMesh.visible = true;
          thrownDynamiteMesh.position.set(
            tAnim.origin.x + tAnim.vel.x * elSec,
            tAnim.origin.y + tAnim.vel.y * elSec + 0.5 * GRAVITY_Y * elSec * elSec,
            tAnim.origin.z + tAnim.vel.z * elSec,
          );
          thrownDynamiteMesh.rotation.x += dt * 10;
          thrownDynamiteMesh.rotation.z += dt * 12;
        } else if (!tAnim.exploded) {
          tAnim.exploded = true;
          thrownDynamiteMesh.visible = false;
          tAnim.active = false;
          blastAnimRef.current = {
            active: true,
            startedAtMs: nowMs,
            pos: tAnim.targetPos.clone(),
            radius: DYNAMITE_BLAST_RADIUS,
            cameraKick: 0.22,
          };
          soundEngine.playDynamiteExplosion();
          tAnim.onDone?.();
        }
      } else {
        thrownDynamiteMesh.visible = false;
      }

      const dAnim = droneAnimRef.current;
      if (dAnim?.active) {
        const elSec = (nowMs - dAnim.startedAtMs) / 1000;
        droneGroup.traverse((child) => {
          if (child.userData.isRotor) {
            child.rotation.y += dt * 28;
          }
        });

        const hoverPoint = new THREE.Vector3(dAnim.targetPos.x, dAnim.targetPos.y + 0.68, dAnim.targetPos.z);
        const startPoint = new THREE.Vector3(dAnim.targetPos.x - 2.6, dAnim.targetPos.y + 4.4, dAnim.targetPos.z + 2.2);
        const exitPoint = new THREE.Vector3(dAnim.targetPos.x + 2.4, dAnim.targetPos.y + 4.8, dAnim.targetPos.z - 2.0);

        if (elSec < 0.95) {
          // Approach & descend with dynamite attached to drone
          const p = THREE.MathUtils.smoothstep(elSec / 0.95, 0, 1);
          droneGroup.visible = true;
          droneGroup.position.lerpVectors(startPoint, hoverPoint, p);
          droneGroup.rotation.z = Math.sin(elapsed * 4) * 0.08;
          droneGroup.traverse((c) => {
            if (c.userData.isCarriedCharge) c.visible = true;
          });
          attachedDroneDynamite.visible = false;
        } else if (elSec < 1.55) {
          // Attach dynamite onto target block and ascend clear
          if (!dAnim.attached) {
            dAnim.attached = true;
            soundEngine.playMagnetSnap();
          }
          const p = THREE.MathUtils.smoothstep((elSec - 0.95) / 0.6, 0, 1);
          droneGroup.visible = true;
          droneGroup.position.lerpVectors(hoverPoint, exitPoint, p);
          droneGroup.traverse((c) => {
            if (c.userData.isCarriedCharge) c.visible = false;
          });
          attachedDroneDynamite.visible = true;
          attachedDroneDynamite.position.set(dAnim.targetPos.x, dAnim.targetPos.y + 0.14, dAnim.targetPos.z);
          attachedDroneDynamite.scale.setScalar(0.95 + Math.sin(elapsed * 28) * 0.14);
        } else if (!dAnim.exploded) {
          dAnim.exploded = true;
          dAnim.active = false;
          droneGroup.visible = false;
          attachedDroneDynamite.visible = false;
          blastAnimRef.current = {
            active: true,
            startedAtMs: nowMs,
            pos: dAnim.targetPos.clone(),
            radius: 0.72,
            cameraKick: 0.14,
          };
          soundEngine.playDynamiteExplosion();
          dAnim.onDone?.();
        }
      } else {
        droneGroup.visible = false;
        attachedDroneDynamite.visible = false;
      }

      // Direct Mini-Dynamite mounting preview & armed countdown fuse animation
      const mAnim = miniAnimRef.current;
      if (mAnim?.active) {
        const prog = (nowMs - mAnim.startedAtMs) / Math.max(400, mAnim.durationMs);
        const liveEnt = mAnim.targetBlockId ? blockEntitiesRef.current.get(mAnim.targetBlockId) : undefined;
        const mountBase = liveEnt ? liveEnt.mesh.position : mAnim.targetPos;
        const topOffset = liveEnt ? getWorldHalfExtents(liveEnt)[1] : 0.25;
        if (prog < 1) {
          attachedMiniDynamite.visible = true;
          attachedMiniDynamite.position.set(mountBase.x, mountBase.y + topOffset, mountBase.z);
          const pulseFreq = 14 + prog * 34;
          const scPulse = 0.96 + Math.sin(elapsed * pulseFreq) * (0.06 + prog * 0.09);
          attachedMiniDynamite.scale.setScalar(scPulse);
          attachedMiniDynamite.traverse((c) => {
            if (c.userData.isSpark) {
              const sp = 0.9 + Math.abs(Math.sin(elapsed * 42)) * 1.15;
              c.scale.setScalar(sp);
            }
          });
        } else if (!mAnim.exploded) {
          mAnim.exploded = true;
          mAnim.active = false;
          attachedMiniDynamite.visible = false;
          // Tight localized micro-blast strictly around the single destroyed block
          blastAnimRef.current = {
            active: true,
            startedAtMs: nowMs,
            pos: mountBase.clone(),
            radius: 0.44,
            cameraKick: 0.06,
          };
          soundEngine.playDynamiteExplosion();
          mAnim.onDone?.();
        }
      } else if (highlightTargetIdRef.current && highlightTargetModeRef.current === 'mini') {
        const previewEnt = blockEntitiesRef.current.get(highlightTargetIdRef.current);
        if (previewEnt) {
          const topOffset = getWorldHalfExtents(previewEnt)[1];
          attachedMiniDynamite.visible = true;
          attachedMiniDynamite.position.set(
            previewEnt.mesh.position.x,
            previewEnt.mesh.position.y + topOffset,
            previewEnt.mesh.position.z,
          );
          attachedMiniDynamite.scale.setScalar(0.95 + Math.sin(elapsed * 7) * 0.05);
          attachedMiniDynamite.traverse((c) => {
            if (c.userData.isSpark) c.scale.setScalar(0.85 + Math.sin(elapsed * 16) * 0.25);
          });
        } else {
          attachedMiniDynamite.visible = false;
        }
      } else {
        attachedMiniDynamite.visible = false;
      }

      const bAnim = blastAnimRef.current;
      if (bAnim?.active) {
        const p = (nowMs - bAnim.startedAtMs) / 520;
        if (p < 1) {
          const rScale = 0.25 + p * bAnim.radius;
          blastSphere.visible = true;
          blastSphere.position.copy(bAnim.pos);
          blastSphere.scale.setScalar(rScale);
          blastSphereMat.opacity = (1 - p) * 0.72;

          blastShockRing.visible = true;
          blastShockRing.position.set(bAnim.pos.x, Math.max(0.45, bAnim.pos.y * 0.6), bAnim.pos.z);
          blastShockRing.scale.setScalar(0.4 + p * bAnim.radius * 1.15);
          blastRingMeshMat.opacity = (1 - p) * 0.9;

          for (let i = 0; i < sparkMeshes.length; i++) {
            const sp = sparkMeshes[i];
            sp.visible = true;
            const travel = p * (bAnim.radius * 1.35);
            sp.position.set(
              bAnim.pos.x + sparkDirs[i].x * travel,
              bAnim.pos.y + sparkDirs[i].y * travel - p * p * 0.8,
              bAnim.pos.z + sparkDirs[i].z * travel,
            );
            sp.scale.setScalar(Math.max(0.1, 1 - p));
          }
        } else {
          bAnim.active = false;
          blastSphere.visible = false;
          blastShockRing.visible = false;
          for (const sp of sparkMeshes) sp.visible = false;
        }
      } else {
        blastSphere.visible = false;
        blastShockRing.visible = false;
        for (const sp of sparkMeshes) sp.visible = false;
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
      dashMatDynamite.dispose();
      targetRingMat.dispose();
      aimSocketGeo.dispose();
      aimSocketMat.dispose();
      blastPreviewMat.dispose();
      blastSphereMat.dispose();
      blastRingMeshMat.dispose();
      sparkGeo.dispose();
      sparkMat.dispose();
      activeBandMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      blockEntitiesRef.current.clear();
      lockLinksRef.current.clear();
      lockConstraintsRef.current = [];
      foundationConstraintsRef.current.clear();
      for (const entry of remoteAvatarsRef.current.values()) {
        entry.spriteTex.dispose();
        entry.spriteMat.dispose();
        entry.aimDotMat.dispose();
      }
      remoteAvatarsRef.current.clear();
      remoteBandMatRef.current?.dispose();
      remoteBandMatRef.current = null;
      remoteAimDotGeoRef.current?.dispose();
      remoteAimDotGeoRef.current = null;
    };
  }, [team.id]);

  // Helper: Predict throw impact point & blocks within blast radius
  const predictThrowImpact = (launchVel: THREE.Vector3) => {
    const basis = liveConfigRef.current.myBasis;
    let impactPos = new THREE.Vector3(0, 0.44, 0);
    for (let i = 1; i <= 55; i++) {
      const t = i * 0.032;
      const px = basis.launchOrigin.x + launchVel.x * t;
      const py = basis.launchOrigin.y + launchVel.y * t + 0.5 * GRAVITY_Y * t * t;
      const pz = basis.launchOrigin.z + launchVel.z * t;

      // Check proximity to placed blocks so dynamite bursts accurately against tall builds
      let hitBlock = false;
      for (const ent of blockEntitiesRef.current.values()) {
        const d = Math.hypot(
          px - ent.body.position.x,
          py - ent.body.position.y,
          pz - ent.body.position.z,
        );
        if (d < 0.42) {
          impactPos.set(px, py, pz);
          hitBlock = true;
          break;
        }
      }
      if (hitBlock) break;

      if (py <= 0.44) {
        impactPos.set(px, 0.44, pz);
        break;
      }
      impactPos.set(px, Math.max(0.44, py), pz);
    }

    const affectedIds: string[] = [];
    for (const [id, ent] of blockEntitiesRef.current.entries()) {
      const d = Math.hypot(
        impactPos.x - ent.body.position.x,
        impactPos.y - ent.body.position.y,
        impactPos.z - ent.body.position.z,
      );
      if (d <= DYNAMITE_BLAST_RADIUS) {
        affectedIds.push(id);
      }
    }

    return { impactPos, affectedIds };
  };

  // Execute Confirmed Dynamite Throw, Precision Drone Delivery, OR Direct Mini-Dynamite Charge
  const executeConfirmedDynamite = async () => {
    const pending = pendingDynamiteConfirm;
    if (!pending) return;
    setPendingDynamiteConfirm(null);

    const cfg = liveConfigRef.current;
    if (cfg.connectionState === 'offline') {
      showToast('Нет соединения с сервером — дождитесь переподключения.');
      return;
    }

    const isMini = pending.mode === 'mini';
    const stockKey: MaterialStockKey = isMini ? 'mini_dynamite' : 'dynamite';
    if ((cfg.team.materials[stockKey] ?? 0) <= 0) {
      showToast(
        isMini
          ? 'Мини-динамиты закончились! Докупите в магазине.'
          : 'Динамит закончился! Докупите в магазине.',
      );
      return;
    }

    const singleTargetId = pending.targetBlockIds[0];
    if ((isMini || pending.mode === 'precision') && !singleTargetId) return;

    setLocalLockBusy(true);
    const lockAcquired = await onAcquireDynamiteLock(cfg.team.id, {
      mode: pending.mode,
      targetBlockIds: isMini || pending.mode === 'precision' ? [singleTargetId] : pending.targetBlockIds,
      targetPos: pending.targetPos,
      radius: pending.mode === 'throw' ? DYNAMITE_BLAST_RADIUS : isMini ? 0.25 : 0.4,
      durationMs: pending.mode === 'throw' ? 2800 : isMini ? 2200 : 3200,
    });

    if (!lockAcquired) {
      setLocalLockBusy(false);
      showToast('Операция недоступна: другой игрок уже использует динамит или заряд закончился.');
      return;
    }

    const targetVec = new THREE.Vector3(...pending.targetPos);

    if (pending.mode === 'mini') {
      soundEngine.playMagnetSnap();
      emitPresenceSnapshot('Установил мини-динамит', true);
      miniAnimRef.current = {
        active: true,
        startedAtMs: performance.now(),
        durationMs: 1150,
        targetBlockId: singleTargetId,
        targetPos: targetVec,
        exploded: false,
        onDone: async () => {
          try {
            const ok = await onDetonateDynamiteArea(cfg.team.id, [singleTargetId], 'mini');
            if (ok) {
              removeEntity(singleTargetId);
              // Zero radial blast impulse so remaining supported blocks stay 100% untouched & undamaged
              const fallenCount = recalculatePostExplosionPhysics(undefined, 0, false);
              showToast(
                fallenCount > 0
                  ? `Мини-динамит уничтожил выбранный элемент! Без опоры упало блоков: ${fallenCount}.`
                  : 'Мини-динамит уничтожил выбранный элемент. Остальная конструкция цела!',
              );
            } else {
              showToast('Элемент уже удалён или мини-динамит закончился.');
            }
          } finally {
            await onClearDynamiteLock(cfg.team.id);
            setLocalLockBusy(false);
          }
        },
      };
    } else if (pending.mode === 'throw') {
      const velVec = pending.launchVel
        ? new THREE.Vector3(...pending.launchVel)
        : computeLaunchVelocity(manualPower / 100, manualSteerDeg, manualPitchOffset, throwArc);

      const dist = cfg.myBasis.launchOrigin.distanceTo(targetVec);
      const flightMs = THREE.MathUtils.clamp((dist / Math.max(1.8, velVec.length())) * 880, 480, 950);

      soundEngine.playLaunch(0.75);
      throwAnimRef.current = {
        active: true,
        startedAtMs: performance.now(),
        durationMs: flightMs,
        origin: cfg.myBasis.launchOrigin.clone(),
        vel: velVec,
        targetPos: targetVec,
        exploded: false,
        onDone: async () => {
          try {
            const ok = await onDetonateDynamiteArea(cfg.team.id, pending.targetBlockIds, 'throw');
            if (ok) {
              for (const bid of pending.targetBlockIds) {
                removeEntity(bid);
              }
              recalculatePostExplosionPhysics(targetVec, DYNAMITE_BLAST_RADIUS, true);
              showToast(
                pending.targetBlockIds.length > 0
                  ? `Бросок динамита: удалено блоков — ${pending.targetBlockIds.length}!`
                  : 'Динамит взорвался, но в радиусе взрыва не было блоков.',
              );
            }
          } finally {
            await onClearDynamiteLock(cfg.team.id);
            setLocalLockBusy(false);
          }
        },
      };
    } else {
      soundEngine.playDroneDeliver();
      droneAnimRef.current = {
        active: true,
        startedAtMs: performance.now(),
        targetPos: targetVec,
        attached: false,
        exploded: false,
        onDone: async () => {
          try {
            const ok = await onDetonateDynamiteArea(cfg.team.id, [singleTargetId], 'precision');
            if (ok) {
              removeEntity(singleTargetId);
              const fallenCount = recalculatePostExplosionPhysics(undefined, 0, false);
              showToast(
                fallenCount > 0
                  ? `Дрон удалил выбранный блок! Без опоры упало блоков: ${fallenCount}.`
                  : 'Дрон закрепил заряд и удалил блок! Остальная конструкция цела.',
              );
            }
          } finally {
            await onClearDynamiteLock(cfg.team.id);
            setLocalLockBusy(false);
          }
        },
      };
    }
  };

  // Execute block launch
  const fireSlingshot = (launchVel: THREE.Vector3, powerPct: number) => {
    const cfg = liveConfigRef.current;
    if (cfg.isSpectating || !cfg.isMyTurn || cfg.isDynamiteLocked) return;
    if (cfg.connectionState === 'offline') {
      showToast('Нет соединения с сервером — дождитесь переподключения.');
      return;
    }

    if (cfg.isMiniDynamiteSelected) {
      showToast('Нажмите на нужный блок постройки, чтобы установить на него мини-динамит.');
      return;
    }

    if (cfg.isDynamiteSelected) {
      if (cfg.dynamiteMode === 'throw') {
        if ((cfg.team.materials.dynamite ?? 0) <= 0) {
          showToast('Динамит закончился! Докупите в магазине.');
          return;
        }
        const { impactPos, affectedIds } = predictThrowImpact(launchVel);
        setPendingDynamiteConfirm({
          mode: 'throw',
          targetPos: [impactPos.x, impactPos.y, impactPos.z],
          targetBlockIds: affectedIds,
          launchVel: [launchVel.x, launchVel.y, launchVel.z],
          label: `В радиусе ${DYNAMITE_BLAST_RADIUS} м будет уничтожено блоков: ${affectedIds.length}`,
        });
      }
      return;
    }

    if ((cfg.team.materials[cfg.selectedTool] ?? 0) <= 0) {
      showToast('Запас элемента закончился! Купите в магазине или соберите упавшие.');
      return;
    }

    const id = `blk3d-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    launchSeqCounterRef.current += 1;
    const q = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(0, cfg.myBasis.yaw + (cfg.yawSteps * Math.PI) / 4, 0),
    );
    const newBlock: PlacedBlock3D = {
      id,
      teamId: cfg.team.id,
      projectId: cfg.team.projectId ?? null,
      actionId: id,
      launchSeq: launchSeqCounterRef.current,
      shapeId: cfg.activeShape,
      materialId: cfg.selectedMaterial,
      position: [
        cfg.myBasis.launchOrigin.x,
        cfg.myBasis.launchOrigin.y,
        cfg.myBasis.launchOrigin.z,
      ],
      quaternion: [q.x, q.y, q.z, q.w],
      velocity: [launchVel.x, launchVel.y, launchVel.z],
      ownerId: cfg.player.id,
      ownerName: cfg.player.name,
      ownerColor: cfg.player.color,
      settled: false,
      onPlot: false,
      status: 'flying',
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
    emitPresenceSnapshot(`Запустил: ${ELEMENT_MAP[cfg.activeShape]?.name ?? 'блок'}`, true);
    void Promise.resolve(onLaunchBlock(newBlock)).then((res) => {
      if (res && !res.ok) {
        removeEntity(id);
        dirtySyncIdsRef.current.delete(id);
        localModifiedIdsRef.current.delete(id);
        showToast(res.reason || 'Запуск отклонён сервером.');
      }
    });
  };

  // Multi-touch + Desktop Pointer Gestures (Pinch Zoom + 2-Finger Orbit + Right-Drag Orbit + Aim Pull + Precision Dynamite Tap)
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // Multi-touch 2-finger pinch / orbit always takes priority
    if (pointersRef.current.size === 2) {
      aimStateRef.current.active = false;
      setAimHud((prev) => ({ ...prev, active: false }));
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      lastPinchRef.current = {
        dist: Math.max(10, dist),
        cx: (pts[0].x + pts[1].x) / 2,
        cy: (pts[0].y + pts[1].y) / 2,
      };
      gestureModeRef.current = 'pinch';
      return;
    }

    const cfg = liveConfigRef.current;

    // Right-click OR explicit Camera mode OR Spectating -> Orbit camera smoothly
    if (e.button === 2 || interactionMode === 'camera' || cfg.isSpectating) {
      gestureModeRef.current = 'orbit';
      lastOrbitPosRef.current = { x: e.clientX, y: e.clientY };
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      return;
    }

    if (cfg.isDynamiteLocked) {
      showToast('Установка динамита. Подождите окончания операции.');
      return;
    }

    // Single-block pick mode: Mini-Dynamite direct mount OR Precision Drone Dynamite
    if (cfg.isSingleBlockPickMode) {
      const renderer = rendererRef.current;
      const camera = cameraRef.current;
      if (!renderer || !camera) return;
      const isMini = cfg.isMiniDynamiteSelected;
      const stockKey: MaterialStockKey = isMini ? 'mini_dynamite' : 'dynamite';
      if ((cfg.team.materials[stockKey] ?? 0) <= 0) {
        showToast(
          isMini
            ? 'Мини-динамиты закончились! Докупите в магазине.'
            : 'Динамит закончился! Докупите в магазине.',
        );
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
        const ent = targetId ? blockEntitiesRef.current.get(targetId) : undefined;
        if (targetId && ent) {
          const elName = ELEMENT_MAP[ent.meta.shapeId]?.name ?? 'Блок';
          if (isMini) soundEngine.playMagnetSnap();
          setPendingDynamiteConfirm({
            mode: isMini ? 'mini' : 'precision',
            targetPos: [ent.body.position.x, ent.body.position.y, ent.body.position.z],
            targetBlockIds: [targetId],
            label: isMini
              ? `Мини-динамит на элементе «${elName}»`
              : `Удалить только выбранный элемент: «${elName}»`,
          });
        }
      } else {
        showToast(
          isMini
            ? 'Нажмите на конкретный блок, чтобы установить на него мини-динамит.'
            : 'Нажмите на нужный блок, чтобы отправить к нему дрон с динамитом.',
        );
      }
      return;
    }

    if (!cfg.isMyTurn) {
      const turnMember = cfg.team.members.find((m) => m.id === cfg.team.currentTurnPlayerId);
      showToast(`Сейчас ход игрока ${turnMember?.name ?? '...'}`);
      return;
    }

    if ((cfg.team.materials[cfg.selectedTool] ?? 0) <= 0) {
      showToast(
        cfg.isAnyDynamiteSelected
          ? 'Динамит закончился! Докупите в магазине.'
          : 'Этот элемент закончился! Откройте Магазин или соберите упавшие.',
      );
      return;
    }

    if (cameraPreset !== 'first_person') {
      setCameraPreset('first_person');
    }

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    gestureModeRef.current = 'aim';
    aimStateRef.current.active = true;
    aimStateRef.current.startX = e.clientX;
    aimStateRef.current.startY = e.clientY;
    aimStateRef.current.pullPos.copy(cfg.myBasis.anchor);
    setAimHud({
      active: true,
      powerPct: manualPower,
      yawDeg: manualSteerDeg,
      pitchDeg: 30,
    });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (gestureModeRef.current === 'pinch' && pointersRef.current.size >= 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const cx = (pts[0].x + pts[1].x) / 2;
      const cy = (pts[0].y + pts[1].y) / 2;
      const scale = lastPinchRef.current.dist / Math.max(10, dist);
      cameraOffsetRef.current.zoom = THREE.MathUtils.clamp(
        cameraOffsetRef.current.zoom * scale,
        0.58,
        1.85,
      );
      cameraOffsetRef.current.yaw = THREE.MathUtils.clamp(
        cameraOffsetRef.current.yaw - (cx - lastPinchRef.current.cx) * 0.005,
        -1.35,
        1.35,
      );
      cameraOffsetRef.current.pitch = THREE.MathUtils.clamp(
        cameraOffsetRef.current.pitch + (cy - lastPinchRef.current.cy) * 0.004,
        -0.45,
        0.75,
      );
      lastPinchRef.current = { dist: Math.max(10, dist), cx, cy };
      return;
    }

    if (gestureModeRef.current === 'orbit') {
      const dx = e.clientX - lastOrbitPosRef.current.x;
      const dy = e.clientY - lastOrbitPosRef.current.y;
      lastOrbitPosRef.current = { x: e.clientX, y: e.clientY };
      cameraOffsetRef.current.yaw = THREE.MathUtils.clamp(
        cameraOffsetRef.current.yaw - dx * 0.006,
        -1.35,
        1.35,
      );
      cameraOffsetRef.current.pitch = THREE.MathUtils.clamp(
        cameraOffsetRef.current.pitch + dy * 0.0045,
        -0.45,
        0.75,
      );
      return;
    }

    if (gestureModeRef.current === 'none') {
      const cfgHover = liveConfigRef.current;
      if (cfgHover.isSingleBlockPickMode && !cfgHover.isSpectating && !cfgHover.isDynamiteLocked && !highlightTargetIdRef.current) {
        const renderer = rendererRef.current;
        const camera = cameraRef.current;
        if (renderer && camera) {
          const rect = renderer.domElement.getBoundingClientRect();
          const mouse = new THREE.Vector2(
            ((e.clientX - rect.left) / rect.width) * 2 - 1,
            -((e.clientY - rect.top) / rect.height) * 2 + 1,
          );
          const ray = new THREE.Raycaster();
          ray.setFromCamera(mouse, camera);
          const meshes = Array.from(blockEntitiesRef.current.values()).map((ent) => ent.mesh);
          const hits = ray.intersectObjects(meshes, true);
          let foundId: string | null = null;
          if (hits.length > 0) {
            let obj: THREE.Object3D | null = hits[0].object;
            while (obj && !obj.userData.blockId) obj = obj.parent;
            foundId = (obj?.userData.blockId as string | undefined) ?? null;
          }
          hoverTargetIdRef.current = foundId;
        }
      } else if (hoverTargetIdRef.current) {
        hoverTargetIdRef.current = null;
      }
    }

    if (gestureModeRef.current !== 'aim' || !aimStateRef.current.active) return;
    const cfg = liveConfigRef.current;
    const basis = cfg.myBasis;
    const dx = e.clientX - aimStateRef.current.startX;
    const dy = e.clientY - aimStateRef.current.startY;

    const pullRight = THREE.MathUtils.clamp(dx / 115, -1.25, 1.25);
    const pullDown = THREE.MathUtils.clamp(dy / 110, 0.05, 1.45);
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
    });
    emitPresenceSnapshot('Целится из рогатки', false);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);

    if (gestureModeRef.current === 'pinch') {
      if (pointersRef.current.size < 2) {
        gestureModeRef.current = 'none';
      }
      return;
    }

    if (gestureModeRef.current === 'orbit') {
      gestureModeRef.current = 'none';
      return;
    }

    if (gestureModeRef.current === 'aim' && aimStateRef.current.active) {
      const { powerPct, launchVel } = aimStateRef.current;
      aimStateRef.current.active = false;
      gestureModeRef.current = 'none';
      setAimHud((prev) => ({ ...prev, active: false }));

      if (powerPct < 15) {
        emitPresenceSnapshot('В игре', true);
        return;
      }
      fireSlingshot(launchVel, powerPct);
    }
  };

  const handleWheelZoom = (e: React.WheelEvent<HTMLDivElement>) => {
    const delta = e.deltaY > 0 ? 1.07 : 0.93;
    cameraOffsetRef.current.zoom = THREE.MathUtils.clamp(
      cameraOffsetRef.current.zoom * delta,
      0.58,
      1.85,
    );
  };

  const handleResetCamera = () => {
    cameraOffsetRef.current = { yaw: 0, pitch: 0, zoom: 1 };
    setCameraPreset('first_person');
    setInteractionMode('aim');
    showToast('Камера сброшена на рогатку');
  };

  const handleReclaimAllFallen = () => {
    if (fallenBlockIds.length === 0 || isDynamiteLocked) return;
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
      <div className="min-h-[100dvh] w-full bg-gradient-to-b from-[#77C6FA] to-[#58BA48] flex items-center justify-center p-6">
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
    <div className="relative h-[100dvh] w-screen overflow-hidden select-none">
      {/* 3D WebGL Viewport with touch gestures */}
      <div
        ref={mountRef}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={handleWheelZoom}
        className={`absolute inset-0 z-0 game-canvas-surface touch-none ${
          interactionMode === 'camera'
            ? 'cursor-move'
            : isSingleBlockPickMode
              ? 'cursor-crosshair'
              : 'cursor-grab active:cursor-grabbing'
        }`}
      />

      {/* Compact Non-Blocking Toast */}
      {toast && (
        <div className="fixed top-16 sm:top-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-2xl bg-[#7548E8] text-white font-display font-bold text-xs sm:text-sm shadow-[0_4px_0_#4F25B8] pointer-events-none text-center max-w-[90vw] sm:max-w-md">
          {toast}
        </div>
      )}

      {/* TEAM-WIDE DYNAMITE LOCK BANNER */}
      {isDynamiteLocked && (
        <div className="fixed top-24 sm:top-28 left-1/2 -translate-x-1/2 z-40 px-4 py-2.5 rounded-2xl bg-[#D95B4D] border-2 border-white text-white shadow-[0_5px_0_#9E2F23] flex items-center gap-2.5 max-w-[92vw] pointer-events-auto animate-pulse">
          <Lock className="w-4 h-4 shrink-0" />
          <div className="text-left">
            <div className="font-display font-black text-xs sm:text-sm leading-tight">
              {team.dynamiteLock?.mode === 'mini'
                ? 'Срабатывает мини-динамит...'
                : 'Установка динамита. Подождите'}
            </div>
            {team.dynamiteLock?.actorName && (
              <div className="text-[10px] sm:text-[11px] text-white/90 font-semibold">
                {team.dynamiteLock.mode === 'mini'
                  ? `${team.dynamiteLock.actorName} установил мини-заряд на 1 элемент...`
                  : team.dynamiteLock.mode === 'precision'
                    ? `Дрон игрока ${team.dynamiteLock.actorName} крепит заряд...`
                    : `Бросок динамита (${team.dynamiteLock.actorName})...`}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TOP COMPACT RESPONSIVE HUD (Always leaves center 3D scene open) */}
      <header className="relative z-10 px-2 sm:px-4 pt-[max(0.5rem,env(safe-area-inset-top))] flex flex-wrap items-center justify-between gap-1.5 sm:gap-2 pointer-events-none">
        <div className="flex flex-wrap items-center gap-1.5 pointer-events-auto">
          <button
            onClick={onBackToMenu}
            aria-label="Вернуться в меню"
            className="min-h-[40px] h-10 px-2.5 sm:px-3 rounded-2xl bg-[#F5E8D0]/[0.94] hover:bg-[#FAF1E0] border-2 border-white text-[#7548E8] font-display font-extrabold text-xs flex items-center gap-1.5 shadow-[0_3px_0_rgba(117,72,232,0.2)] cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="hidden sm:inline">Меню</span>
          </button>

          <div className="min-h-[40px] h-10 px-2.5 sm:px-3 rounded-2xl bg-[#F5E8D0]/[0.94] border-2 border-white flex items-center gap-2 shadow-[0_3px_0_rgba(117,72,232,0.2)]">
            <span
              className="w-3 h-3 rounded-full shrink-0 border border-black/15"
              style={{ backgroundColor: team.color }}
            />
            <span className="font-display font-extrabold text-xs text-[#2E1065] truncate max-w-[95px] sm:max-w-[160px]">
              {team.name}
            </span>
            <span className="font-mono text-[11px] font-black text-[#7548E8] tabular-nums">
              {myMember ? myMember.score : player.points} б.
            </span>
            <button
              type="button"
              onClick={() => {
                if (connectionState !== 'connected') void handleManualReconnect();
              }}
              title={
                connectionState === 'connected'
                  ? 'Синхронизировано с сервером в реальном времени'
                  : 'Нажмите для принудительного переподключения'
              }
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-extrabold transition-colors ${
                connectionState === 'connected'
                  ? 'bg-emerald-100 text-emerald-800 cursor-default'
                  : connectionState === 'connecting'
                    ? 'bg-amber-100 text-amber-800 hover:bg-amber-200 cursor-pointer'
                    : 'bg-rose-100 text-rose-800 hover:bg-rose-200 cursor-pointer'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  connectionState === 'connected'
                    ? 'bg-emerald-500'
                    : connectionState === 'connecting'
                      ? 'bg-amber-500 animate-pulse'
                      : 'bg-rose-500'
                }`}
              />
              <span className="hidden sm:inline">
                {connectionState === 'connected'
                  ? 'В сети'
                  : connectionState === 'connecting'
                    ? 'Синхр...'
                    : 'Нет сети'}
              </span>
            </button>
          </div>

          {!isSpectating && team.buildMode === 'turn_based' && (
            <div className="min-h-[40px] h-10 px-2.5 rounded-2xl bg-[#F5E8D0]/[0.94] border-2 border-white flex items-center gap-1.5 shadow-[0_3px_0_rgba(117,72,232,0.18)]">
              <span
                className={`px-2 py-0.5 rounded-lg text-[11px] font-extrabold ${
                  isMyTurn ? 'bg-[#B7F542] text-[#7548E8]' : 'bg-amber-100 text-[#92400E]'
                }`}
              >
                {isMyTurn ? 'Ваш ход!' : `Ход: ${turnMember?.name ?? '...'}`}
              </span>
            </div>
          )}

          {team.timer?.active && (
            <div
              className={`min-h-[40px] h-10 px-2.5 rounded-2xl border-2 border-white font-mono text-xs font-black flex items-center gap-1 shadow-[0_3px_0_rgba(0,0,0,0.15)] tabular-nums ${
                timerSecondsLeft <= 15 ? 'bg-[#D95B4D] text-white' : 'bg-[#FFB83D] text-[#3B1805]'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>
                {Math.floor(timerSecondsLeft / 60)}:{String(timerSecondsLeft % 60).padStart(2, '0')}
              </span>
            </div>
          )}

          {isSpectating && (
            <div className="min-h-[40px] h-10 px-2.5 rounded-2xl bg-[#48C9D8] border-2 border-white text-[#161038] font-display font-extrabold text-xs flex items-center gap-1">
              <Eye className="w-4 h-4" />
              <span>Гость</span>
            </div>
          )}
        </div>

        {/* Right Compact Action Cluster */}
        <div className="flex flex-wrap items-center gap-1.5 pointer-events-auto">
          {/* Touch / Desktop Camera Switcher & Aim/Orbit toggle */}
          <div className="flex items-center gap-1 p-1 rounded-2xl bg-[#F5E8D0]/[0.94] border-2 border-white shadow-[0_3px_0_rgba(117,72,232,0.18)]">
            <button
              onClick={() => setInteractionMode((m) => (m === 'aim' ? 'camera' : 'aim'))}
              title={interactionMode === 'aim' ? 'Переключить в режим вращения камеры' : 'Вернуться к рогатке'}
              className={`min-h-[30px] px-2 py-1 rounded-xl font-display text-[11px] font-extrabold flex items-center gap-1 cursor-pointer ${
                interactionMode === 'camera' ? 'bg-[#48C9D8] text-[#161038]' : 'bg-white text-[#7548E8]'
              }`}
            >
              <Move className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{interactionMode === 'camera' ? 'Обзор' : 'Рогатка'}</span>
            </button>

            {(['first_person', 'side', 'top'] as CameraPreset[]).map((p) => (
              <button
                key={p}
                onClick={() => setCameraPreset(p)}
                className={`min-h-[30px] px-2 py-1 rounded-xl font-display text-[11px] font-extrabold cursor-pointer ${
                  cameraPreset === p ? 'bg-[#7548E8] text-white' : 'text-[#2E1065]'
                }`}
              >
                {p === 'first_person' ? 'Вид' : p === 'side' ? 'Сбоку' : 'Сверху'}
              </button>
            ))}

            <button
              onClick={handleResetCamera}
              title="Сброс камеры"
              aria-label="Сброс камеры"
              className="min-h-[30px] px-1.5 py-1 rounded-xl text-[#7548E8] hover:bg-white cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Toggleable Blueprint / Project Progress Chip (replaces giant always-open right card) */}
          <button
            onClick={() => setProjectPanelOpen((v) => !v)}
            className="min-h-[40px] h-10 px-2.5 sm:px-3 rounded-2xl bg-[#F5E8D0]/[0.94] hover:bg-white border-2 border-white text-[#7548E8] font-display font-extrabold text-xs flex items-center gap-1.5 shadow-[0_3px_0_rgba(117,72,232,0.18)] cursor-pointer"
          >
            <Layers className="w-4 h-4" />
            <span className="tabular-nums">{houseProgressPct}%</span>
            {fallenBlockIds.length > 0 && !isSpectating && (
              <span className="px-1.5 py-0.5 rounded-full bg-[#FFB83D] text-[#3B1805] text-[10px] font-black">
                +{fallenBlockIds.length}
              </span>
            )}
          </button>

          {/* Audio Mute + Volume Popover Toggle */}
          <div className="relative">
            <button
              onClick={() => setAudioPopoverOpen((v) => !v)}
              title="Громкость звука"
              aria-label="Громкость звука"
              className={`min-h-[40px] h-10 w-10 rounded-2xl border-2 border-white flex items-center justify-center shadow-[0_3px_0_rgba(117,72,232,0.18)] cursor-pointer ${
                soundMuted ? 'bg-[#777B87] text-white' : 'bg-[#F5E8D0]/[0.94] text-[#7548E8]'
              }`}
            >
              {soundMuted || soundVolume === 0 ? (
                <VolumeX className="w-4 h-4" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
            </button>

            {audioPopoverOpen && (
              <div className="absolute right-0 top-12 z-40 w-56 bg-[#F5E8D0] border-2 border-white rounded-2xl p-3 shadow-xl space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-display font-extrabold text-xs text-[#2E1065]">
                    Громкость: {soundMuted ? 'Выкл' : `${soundVolume}%`}
                  </span>
                  <button
                    onClick={() => soundEngine.setMuted(!soundMuted)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold cursor-pointer ${
                      soundMuted ? 'bg-[#7548E8] text-white' : 'bg-[#B7F542] text-[#7548E8]'
                    }`}
                  >
                    {soundMuted ? 'Включить' : 'Без звука'}
                  </button>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={soundMuted ? 0 : soundVolume}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    if (val > 0 && soundMuted) soundEngine.setMuted(false);
                    soundEngine.setVolume(val / 100);
                  }}
                  className="w-full accent-[#7548E8] cursor-pointer"
                />
              </div>
            )}
          </div>

          {!isSpectating && (
            <button
              onClick={() => setShopOpen(true)}
              title="Магазин"
              className="min-h-[40px] h-10 px-2.5 sm:px-3 rounded-2xl bg-[#FFB83D] hover:bg-[#FFCA63] border-2 border-white text-[#3B1805] font-display font-extrabold text-xs flex items-center gap-1 shadow-[0_3px_0_#C97C10] cursor-pointer"
            >
              <ShoppingBag className="w-4 h-4" />
              <span className="hidden md:inline">Магазин</span>
            </button>
          )}

          {!isSpectating && (isCaptain || isCreator) && (
            <button
              onClick={() => {
                setCaptainActionStep('menu');
                setResetNextBlueprint('free');
                setCaptainProjectModalOpen(true);
              }}
              title="Управление проектом и командой"
              className="min-h-[40px] h-10 px-2.5 sm:px-3 rounded-2xl bg-[#F5E8D0]/[0.94] hover:bg-white border-2 border-white text-[#D95B4D] font-display font-extrabold text-xs flex items-center gap-1 shadow-[0_3px_0_rgba(117,72,232,0.18)] cursor-pointer"
            >
              <Sliders className="w-4 h-4" />
              <span className="hidden lg:inline">Проект</span>
            </button>
          )}

          <button
            onClick={() => setScoreLogsOpen(true)}
            title="История баллов"
            aria-label="История баллов"
            className="hidden sm:flex min-h-[40px] h-10 w-10 rounded-2xl bg-[#F5E8D0]/[0.94] hover:bg-white border-2 border-white text-[#7548E8] items-center justify-center shadow-[0_3px_0_rgba(117,72,232,0.18)] cursor-pointer"
          >
            <History className="w-4 h-4" />
          </button>

          <button
            onClick={onOpenCityMap}
            title="Карта города"
            className="min-h-[40px] h-10 px-2.5 rounded-2xl bg-[#48C9D8] hover:bg-[#5DD5E3] border-2 border-white text-[#161038] font-display font-extrabold text-xs flex items-center gap-1 shadow-[0_3px_0_#208C9B] cursor-pointer"
          >
            <MapIcon className="w-4 h-4" />
            <span className="hidden xl:inline">Город</span>
          </button>

          <button
            onClick={() => setRosterModalOpen(true)}
            title={`В сети: ${onlineMembersCount} из ${team.members.length} (мест: ${team.slingshotSlots.length})`}
            className="flex min-h-[40px] h-10 px-2.5 rounded-2xl bg-[#F5E8D0]/[0.94] hover:bg-white border-2 border-white text-[#7548E8] font-display font-extrabold text-xs items-center gap-1.5 shadow-[0_3px_0_rgba(117,72,232,0.18)] cursor-pointer"
          >
            {isCaptain && <Crown className="w-3.5 h-3.5 text-[#FFB83D] shrink-0" />}
            <Users className="w-4 h-4" />
            <span className="tabular-nums">{team.members.length}/{team.slingshotSlots.length}</span>
            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-black tabular-nums">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              {onlineMembersCount}
            </span>
          </button>

          {!isSpectating && !team.completedHouse && (
            <button
              onClick={() => {
                onCompleteHouse(team.id);
                soundEngine.playChime();
                showToast('Дом добавлен в историю города! +200 очков');
              }}
              title="Сдать дом"
              className="min-h-[40px] h-10 px-2.5 sm:px-3 rounded-2xl bg-[#B7F542] hover:bg-[#CAFA66] border-2 border-white text-[#7548E8] font-display font-black text-xs flex items-center gap-1 shadow-[0_3px_0_#7EB81B] cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span className="hidden md:inline">Сдать</span>
            </button>
          )}

          {isSpectating && (
            <div className="flex items-center gap-1">
              <button
                onClick={() => onLikeTeam(team.id)}
                className={`min-h-[40px] h-10 px-2.5 rounded-2xl border-2 border-white font-display font-extrabold text-xs flex items-center gap-1 cursor-pointer ${
                  liked ? 'bg-[#D95B4D] text-white' : 'bg-[#F5E8D0] text-[#D95B4D]'
                }`}
              >
                <Heart className={`w-4 h-4 ${liked ? 'fill-white' : ''}`} />
                <span>{team.likes.length}</span>
              </button>
              <button
                onClick={() => onVoteTeam(team.id)}
                className={`min-h-[40px] h-10 px-2.5 rounded-2xl border-2 border-white font-display font-extrabold text-xs flex items-center gap-1 cursor-pointer ${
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
            aria-label="Открыть чат"
            className="min-h-[40px] h-10 w-10 rounded-2xl bg-[#7548E8] border-2 border-white text-white flex items-center justify-center shadow-[0_3px_0_#4C24B5] cursor-pointer"
          >
            <MessageSquare className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* RECONNECTION BANNER (Only visible when offline or reconnecting) */}
      {connectionState !== 'connected' && (
        <div className="relative z-20 px-3 sm:px-5 pt-2 flex justify-center pointer-events-none">
          <div
            className={`pointer-events-auto flex flex-wrap items-center gap-2.5 px-3.5 py-2 rounded-2xl border-2 border-white shadow-lg text-xs font-display font-extrabold ${
              connectionState === 'offline'
                ? 'bg-[#D95B4D] text-white'
                : 'bg-[#FFB83D] text-[#3B1805]'
            }`}
          >
            <span className="w-2.5 h-2.5 rounded-full bg-white animate-pulse shrink-0" />
            <span>
              {connectionState === 'offline'
                ? 'Нет подключения к сети. Запуски приостановлены до восстановления.'
                : 'Переподключение и синхронизация строительной площадки...'}
            </span>
            {onReconnect && (
              <button
                type="button"
                disabled={manualReconnecting || isReconnecting}
                onClick={() => void handleManualReconnect()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-white text-[#2E1065] hover:bg-[#FAF1E0] disabled:opacity-60 font-black text-[11px] cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${manualReconnecting || isReconnecting ? 'animate-spin' : ''}`}
                />
                <span>Переподключиться</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* MINIMAL TELEMETRY ONLY WHEN AIMING OR USING DYNAMITE */}
      <div className="relative z-10 px-3 sm:px-5 pt-2 flex justify-start pointer-events-none">
        {aimHud.active && !isDynamiteLocked && (
          <div className="bg-[#7548E8]/95 border-2 border-white text-white px-3.5 py-1.5 rounded-2xl font-mono text-xs font-extrabold shadow-[0_4px_0_#4C24B5] flex items-center gap-3 tabular-nums">
            <span>СИЛА: {aimHud.powerPct}%</span>
            <span>УГОЛ: {aimHud.pitchDeg}°</span>
            <span>КУРС: {aimHud.yawDeg}°</span>
          </div>
        )}
        {!aimHud.active && isAnyDynamiteSelected && !isSpectating && !isDynamiteLocked && (
          <div
            className={`${
              isMiniDynamiteSelected
                ? 'bg-[#EA580C]/95 shadow-[0_4px_0_#9A3412]'
                : 'bg-[#D95B4D]/95 shadow-[0_4px_0_#9E2F23]'
            } border-2 border-white text-white px-3.5 py-1.5 rounded-2xl font-display text-xs font-extrabold flex items-center gap-2 pointer-events-auto max-w-[92vw]`}
          >
            {isMiniDynamiteSelected ? (
              <Crosshair className="w-4 h-4 shrink-0" />
            ) : (
              <Bomb className="w-4 h-4 shrink-0" />
            )}
            <span>
              {isMiniDynamiteSelected
                ? `Мини-динамит (${team.materials.mini_dynamite ?? 0} шт.): нажмите на 1 блок — уничтожит только его, соседние не пострадают.`
                : dynamiteMode === 'throw'
                  ? 'Динамит (Бросок): наведите рогатку и бросьте — разрушит блоки в красном круге.'
                  : 'Динамит (Точечно): нажмите на 1 неверный блок — дрон удалит только его.'}
            </span>
          </div>
        )}
      </div>

      {/* ON-DEMAND COLLAPSIBLE BLUEPRINT & RECLAIM POPOVER (Zero plot overlap when closed!) */}
      {projectPanelOpen && (
        <div className="fixed right-3 sm:right-5 top-16 z-30 bg-[#F5E8D0]/[0.97] border-2 border-white rounded-3xl p-3.5 w-[280px] max-w-[90vw] shadow-2xl space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-display text-xs font-black text-[#7548E8] uppercase truncate">
              {activeBlueprint.name}
            </span>
            <button
              onClick={() => setProjectPanelOpen(false)}
              className="p-1 rounded-lg bg-white text-[#7548E8] cursor-pointer"
              aria-label="Закрыть панель чертежа"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {blueprintProgress.total > 0 ? (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-bold text-[#2E1065] tabular-nums">
                <span>{STAGE_TITLES[blueprintProgress.activeStage]}</span>
                <span>
                  {blueprintProgress.filled}/{blueprintProgress.total}
                </span>
              </div>
              <div className="w-full h-2.5 bg-white rounded-full overflow-hidden border border-[#7548E8]/20">
                <div className="h-full bg-[#B7F542]" style={{ width: `${houseProgressPct}%` }} />
              </div>
              {blueprintProgress.nextSlot && !isSpectating && (
                <button
                  onClick={handleLoadNextBlueprintSlot}
                  className="w-full py-2 px-3 rounded-xl bg-[#7548E8] text-white font-display font-extrabold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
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
                  className={`text-xs flex items-center gap-1.5 ${
                    ms.completed ? 'font-extrabold text-emerald-800' : 'font-semibold text-slate-600'
                  }`}
                >
                  <Award
                    className={`w-3.5 h-3.5 shrink-0 ${ms.completed ? 'text-emerald-600' : 'text-slate-400'}`}
                  />
                  <span className="truncate">{ms.title}</span>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap gap-1.5 pt-1 border-t border-[#7548E8]/15">
            <button
              onClick={() => setBlueprintVisible((v) => !v)}
              className="flex-1 py-1.5 px-2 rounded-xl bg-white text-[11px] font-extrabold text-[#2E1065] cursor-pointer"
            >
              {blueprintVisible ? 'Скрыть 3D-сетку' : 'Показать 3D-сетку'}
            </button>
            <button
              onClick={() => setPreviewBlueprint(activeBlueprint)}
              className="flex-1 py-1.5 px-2 rounded-xl bg-cyan-50 text-[11px] font-extrabold text-cyan-800 flex items-center justify-center gap-1 cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" />
              Посмотреть
            </button>
            {!isSpectating && (
              <>
                <button
                  onClick={() => {
                    setProjectPanelOpen(false);
                    setBlueprintModalOpen(true);
                  }}
                  className="flex-1 py-1.5 px-2 rounded-xl bg-[#7548E8]/10 text-[11px] font-extrabold text-[#7548E8] cursor-pointer"
                >
                  Сменить чертёж
                </button>
                {onSaveCustomBlueprint && (
                  <button
                    onClick={() => {
                      setProjectPanelOpen(false);
                      setEditorInitialBp(null);
                      setEditorOpen(true);
                    }}
                    className="w-full py-1.5 px-2 rounded-xl bg-[#B7F542] text-[11px] font-black text-[#2E1065] flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    Создать свой чертёж
                  </button>
                )}
              </>
            )}
          </div>

          <div className="flex items-center justify-between text-[11px] font-bold text-[#7548E8]">
            <span className="flex items-center gap-1">
              <Magnet className="w-3.5 h-3.5 text-[#48C9D8]" />
              <span>Сцепка: {magnetLinksCount}</span>
            </span>
            {!isSpectating && isCaptain && (
              <button
                onClick={() => {
                  setProjectPanelOpen(false);
                  setTimerModalOpen(true);
                }}
                className="text-[11px] font-extrabold text-[#D95B4D] hover:underline cursor-pointer"
              >
                Таймер этапа
              </button>
            )}
          </div>

          {!isSpectating && isCaptain && (
            <button
              onClick={() =>
                onSetBuildMode(team.id, team.buildMode === 'free' ? 'turn_based' : 'free')
              }
              className="w-full py-1.5 px-2.5 rounded-xl bg-white text-[11px] font-extrabold text-[#7548E8] cursor-pointer"
            >
              Режим: {team.buildMode === 'turn_based' ? 'По очереди (сменить)' : 'Свободный (сменить)'}
            </button>
          )}

          {!isSpectating && fallenBlockIds.length > 0 && (
            <button
              disabled={isDynamiteLocked}
              onClick={handleReclaimAllFallen}
              className="w-full py-2 px-3 rounded-xl bg-[#FFB83D] hover:bg-[#FFCA63] disabled:opacity-50 text-[#3B1805] font-display font-extrabold text-xs flex items-center justify-center gap-1.5 shadow-[0_3px_0_#C97C10] cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Вернуть упавшие ({fallenBlockIds.length})</span>
            </button>
          )}
        </div>
      )}

      {/* CHAT DRAWER */}
      {chatOpen && (
        <aside className="fixed right-3 sm:right-5 top-16 bottom-36 w-80 max-w-[90vw] z-30 bg-[#F5E8D0]/[0.96] border-2 border-white rounded-3xl shadow-[0_8px_0_rgba(117,72,232,0.25)] flex flex-col overflow-hidden">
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
              className="flex-1 px-3 py-2 rounded-xl bg-white text-base sm:text-xs font-semibold focus:outline-none"
            />
            <button type="submit" className="p-2 rounded-xl bg-[#7548E8] text-white cursor-pointer">
              <Send className="w-4 h-4" />
            </button>
          </form>
        </aside>
      )}

      {/* BOTTOM SLINGSHOT & DYNAMITE DOCK (Mobile-friendly, collapsible, never covers build plot) */}
      {!isSpectating && (
        <div className="fixed bottom-[max(0.45rem,env(safe-area-inset-bottom))] inset-x-2 sm:inset-x-5 z-20 flex flex-col items-center pointer-events-none">
          <div className="w-full max-w-[1140px] pointer-events-auto">
            <div className="flex items-center justify-center gap-2 mb-1">
              <button
                onClick={() => setInventoryOpen((o) => !o)}
                className="min-h-[34px] px-4 py-1 rounded-t-2xl bg-[#F5E8D0]/[0.95] border-2 border-b-0 border-white font-display text-xs font-extrabold text-[#7548E8] cursor-pointer"
              >
                {inventoryOpen
                  ? '▾ Скрыть панель'
                  : `▴ ${
                      isMiniDynamiteSelected
                        ? MINI_DYNAMITE_DEF.name
                        : isDynamiteSelected
                          ? DYNAMITE_DEF.name
                          : activeElement.name
                    } (${activeStock} шт.)`}
              </button>
              {!inventoryOpen && !isAnyDynamiteSelected && (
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
                  disabled={!isMyTurn || activeStock <= 0 || isDynamiteLocked}
                  className="min-h-[34px] px-4 py-1 rounded-t-2xl bg-[#B7F542] border-2 border-b-0 border-white text-[#7548E8] font-display font-black text-xs cursor-pointer disabled:opacity-50"
                >
                  Запуск!
                </button>
              )}
            </div>

            {inventoryOpen && (
              <div className="bg-[#F5E8D0]/[0.96] border-2 border-white rounded-3xl p-2 sm:p-2.5 shadow-[0_6px_0_rgba(117,72,232,0.22)] space-y-2 max-h-[36dvh] overflow-y-auto thin-scroll">
                {/* Mobile Sub-tabs (< sm) to save vertical space in portrait & landscape */}
                <div className="flex sm:hidden items-center justify-between gap-1.5">
                  <div className="flex gap-1 bg-white/80 p-1 rounded-xl flex-1">
                    {(
                      [
                        { id: 'blocks', label: 'Детали' },
                        { id: 'aim', label: 'Прицел' },
                        { id: 'materials', label: 'Материал' },
                      ] as { id: MobileDockTab; label: string }[]
                    ).map((t) => (
                      <button
                        key={t.id}
                        onClick={() => setMobileDockTab(t.id)}
                        className={`flex-1 min-h-[34px] rounded-lg font-display text-xs font-extrabold cursor-pointer ${
                          mobileDockTab === t.id ? 'bg-[#7548E8] text-white' : 'text-[#2E1065]'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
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
                    disabled={
                      !isMyTurn ||
                      activeStock <= 0 ||
                      isDynamiteLocked ||
                      isSingleBlockPickMode
                    }
                    className="min-h-[40px] px-3.5 rounded-xl bg-[#B7F542] disabled:opacity-45 text-[#7548E8] font-display font-black text-xs shadow-[0_3px_0_#7EB81B] flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <Flame className="w-3.5 h-3.5" />
                    <span>
                      {isMiniDynamiteSelected
                        ? 'Тап по блоку'
                        : isDynamiteSelected
                          ? 'Бросок'
                          : 'Запуск!'}
                    </span>
                  </button>
                </div>

                {/* Row 1: Fine Aim OR Dynamite / Mini-Dynamite Mode Selector */}
                <div
                  className={`${
                    mobileDockTab === 'aim' ? 'flex' : 'hidden sm:flex'
                  } flex-wrap items-center justify-between gap-1.5`}
                >
                  {isMiniDynamiteSelected ? (
                    <div className="flex flex-wrap items-center gap-2 bg-orange-50 rounded-xl px-2.5 py-1.5 border border-orange-200">
                      <Crosshair className="w-3.5 h-3.5 text-[#C2410C] shrink-0" />
                      <span className="text-[11px] font-black text-[#9A3412]">
                        Мини-динамит ({team.materials.mini_dynamite ?? 0} шт.):
                      </span>
                      <span className="text-[11px] font-bold text-[#7C2D12]">
                        выберите 1 блок в 3D — удалит только его, верхние без опоры упадут
                      </span>
                    </div>
                  ) : isDynamiteSelected ? (
                    <div className="flex flex-wrap items-center gap-2 bg-rose-50 rounded-xl p-1.5 border border-rose-200">
                      <span className="text-[11px] font-black text-[#9E2F23] px-1">
                        Режим динамита:
                      </span>
                      <button
                        onClick={() => setDynamiteMode('throw')}
                        className={`min-h-[34px] px-3 py-1 rounded-lg font-display text-xs font-extrabold cursor-pointer ${
                          dynamiteMode === 'throw'
                            ? 'bg-[#D95B4D] text-white shadow'
                            : 'bg-white text-[#9E2F23]'
                        }`}
                      >
                        Бросок (радиус)
                      </button>
                      <button
                        onClick={() => setDynamiteMode('precision')}
                        className={`min-h-[34px] px-3 py-1 rounded-lg font-display text-xs font-extrabold cursor-pointer ${
                          dynamiteMode === 'precision'
                            ? 'bg-[#D95B4D] text-white shadow'
                            : 'bg-white text-[#9E2F23]'
                        }`}
                      >
                        Точечное удаление (дрон)
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1 bg-white/90 rounded-xl p-1 border border-[#7548E8]/15">
                      <span className="text-[11px] font-extrabold text-[#2E1065] px-1">
                        Дуга:
                      </span>
                      {(['low', 'medium', 'high'] as ThrowArc[]).map((arc) => (
                        <button
                          key={arc}
                          onClick={() => setThrowArc(arc)}
                          className={`min-h-[32px] px-2 py-1 rounded-lg text-[11px] font-extrabold cursor-pointer ${
                            throwArc === arc
                              ? 'bg-[#7548E8] text-white'
                              : 'text-[#2E1065] hover:bg-slate-100'
                          }`}
                        >
                          {arc === 'low' ? 'Низк.' : arc === 'medium' ? 'Средн.' : 'Высок.'}
                        </button>
                      ))}
                    </div>
                  )}

                  {(!isAnyDynamiteSelected || (isDynamiteSelected && dynamiteMode === 'throw')) && (
                    <div className="flex flex-wrap items-center gap-2.5 bg-white/90 rounded-xl px-2.5 py-1.5 border border-[#7548E8]/15">
                      <label className="flex items-center gap-1.5 text-[11px] font-extrabold text-[#2E1065]">
                        <span>Сила {manualPower}%</span>
                        <input
                          type="range"
                          min={15}
                          max={100}
                          value={manualPower}
                          onChange={(e) => setManualPower(Number(e.target.value))}
                          className="w-20 sm:w-24 accent-[#7548E8] cursor-pointer"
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
                          className="w-16 sm:w-20 accent-[#48C9D8] cursor-pointer"
                        />
                      </label>
                      <label className="hidden md:flex items-center gap-1.5 text-[11px] font-extrabold text-[#2E1065]">
                        <span>
                          Угол {manualPitchOffset >= 0 ? `+${manualPitchOffset}` : manualPitchOffset}°
                        </span>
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
                  )}

                  <div className="flex items-center gap-1.5">
                    {!isAnyDynamiteSelected && (
                      <>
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
                            className="min-h-[32px] min-w-[32px] flex items-center justify-center text-[#7548E8] hover:bg-slate-100 rounded-lg cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                          <span className="font-mono text-[10px] font-bold text-[#2E1065] w-7 text-center">
                            {((yawSteps * 45) % 360 + 360) % 360}°
                          </span>
                          <button
                            onClick={() => setYawSteps((y) => y + 1)}
                            className="min-h-[32px] min-w-[32px] flex items-center justify-center text-[#7548E8] hover:bg-slate-100 rounded-lg cursor-pointer"
                          >
                            <RotateCw className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </>
                    )}

                    {(!isAnyDynamiteSelected || (isDynamiteSelected && dynamiteMode === 'throw')) && (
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
                        disabled={!isMyTurn || activeStock <= 0 || isDynamiteLocked}
                        className="hidden sm:flex min-h-[36px] px-3.5 py-1.5 rounded-xl bg-[#B7F542] hover:bg-[#CAFA66] disabled:opacity-45 text-[#7548E8] font-display font-black text-xs shadow-[0_3px_0_#7EB81B] items-center gap-1 cursor-pointer"
                      >
                        <Flame className="w-3.5 h-3.5" />
                        <span>{isDynamiteSelected ? 'Бросить!' : 'Запуск!'}</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Row 2: Materials Strip */}
                <div
                  className={`${
                    mobileDockTab === 'materials' ? 'flex' : 'hidden sm:flex'
                  } items-center justify-between gap-2 flex-wrap`}
                >
                  <div className="flex items-center gap-1.5 overflow-x-auto thin-scroll">
                    <span className="text-[11px] font-extrabold text-[#7548E8] mr-1">
                      Материал:
                    </span>
                    {MATERIALS_3D.map((mat) => (
                      <button
                        key={mat.id}
                        onClick={() => setSelectedMaterial(mat.id)}
                        title={mat.traitLabel}
                        className={`min-h-[34px] px-2.5 py-1 rounded-xl text-[11px] font-bold flex items-center gap-1 cursor-pointer shrink-0 ${
                          selectedMaterial === mat.id
                            ? 'bg-[#7548E8] text-white'
                            : 'bg-white/85 text-[#2E1065]'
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
                    <span>Докупить</span>
                  </button>
                </div>

                {/* Row 3: Dynamite + Building Elements Strip */}
                <div
                  className={`${
                    mobileDockTab === 'blocks' ? 'flex' : 'hidden sm:flex'
                  } items-center gap-1.5 overflow-x-auto thin-scroll pb-0.5`}
                >
                  <button
                    onClick={() => {
                      setSelectedTool('mini_dynamite');
                      setInteractionMode('aim');
                      soundEngine.playPlace(false);
                    }}
                    title="Устанавливается прямо на 1 элемент и уничтожает только его, не повреждая соседние блоки"
                    className={`min-h-[40px] px-3 py-1.5 rounded-2xl border-2 flex items-center gap-1.5 shrink-0 cursor-pointer transition-transform ${
                      isMiniDynamiteSelected
                        ? 'bg-[#EA580C] border-white text-white shadow-[0_3px_0_#9A3412]'
                        : 'bg-orange-50 border-white text-[#9A3412] hover:bg-orange-100'
                    } ${(team.materials.mini_dynamite ?? 0) === 0 ? 'opacity-45' : ''}`}
                  >
                    <Crosshair className="w-4 h-4 shrink-0" />
                    <span className="font-display text-xs font-black whitespace-nowrap">
                      Мини-динамит
                    </span>
                    <span className="font-mono text-[11px] font-extrabold tabular-nums">
                      {team.materials.mini_dynamite ?? 0}
                    </span>
                  </button>

                  <button
                    onClick={() => {
                      setSelectedTool('dynamite');
                      soundEngine.playPlace(false);
                    }}
                    className={`min-h-[40px] px-3 py-1.5 rounded-2xl border-2 flex items-center gap-1.5 shrink-0 cursor-pointer transition-transform ${
                      isDynamiteSelected
                        ? 'bg-[#D95B4D] border-white text-white shadow-[0_3px_0_#9E2F23]'
                        : 'bg-rose-50 border-white text-[#9E2F23] hover:bg-rose-100'
                    } ${(team.materials.dynamite ?? 0) === 0 ? 'opacity-45' : ''}`}
                  >
                    <Bomb className="w-4 h-4 shrink-0" />
                    <span className="font-display text-xs font-black whitespace-nowrap">
                      Динамит
                    </span>
                    <span className="font-mono text-[11px] font-extrabold tabular-nums">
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
                        className={`min-h-[40px] px-3 py-1.5 rounded-2xl border-2 flex items-center gap-2 shrink-0 cursor-pointer transition-transform ${
                          active
                            ? 'bg-[#B7F542] border-[#7548E8] shadow-[0_3px_0_#7548E8]'
                            : 'bg-white/85 border-white hover:bg-white'
                        } ${count === 0 ? 'opacity-45' : ''}`}
                      >
                        <span
                          className="w-3 h-3 rounded-sm shrink-0 border border-black/15"
                          style={{
                            backgroundColor: MATERIAL_3D_MAP[el.defaultMaterial].colorPrimary,
                          }}
                        />
                        <span className="font-display text-xs font-extrabold text-[#2E1065] whitespace-nowrap">
                          {el.name}
                        </span>
                        <span className="font-mono text-[11px] font-bold text-[#7548E8] tabular-nums">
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

      {/* MINI-DYNAMITE FLOATING BAR (Keeps 3D scene open so player sees the mounted charge on the chosen block!) */}
      {pendingDynamiteConfirm && pendingDynamiteConfirm.mode === 'mini' && (
        <div className="fixed top-20 sm:top-24 left-1/2 -translate-x-1/2 z-50 w-[min(94vw,460px)] pointer-events-auto">
          <div className="bg-[#F5E8D0] border-4 border-white rounded-3xl shadow-2xl overflow-hidden">
            <div className="bg-[#EA580C] px-4 py-2.5 flex items-center justify-between text-white">
              <div className="flex items-center gap-2 min-w-0">
                <Crosshair className="w-4 h-4 shrink-0" />
                <h3 className="font-display font-black text-sm truncate">
                  {pendingDynamiteConfirm.label}
                </h3>
              </div>
              <button
                onClick={() => setPendingDynamiteConfirm(null)}
                aria-label="Снять мини-динамит"
                className="p-1 rounded-xl bg-white/20 hover:bg-white/30 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <p className="text-[11px] font-semibold text-slate-700 leading-snug">
                Заряд установлен на 1 элемент. Соседние блоки не пострадают; потерявшие опору — упадут естественно.
              </p>
              <div className="flex items-center justify-end gap-2 shrink-0">
                <button
                  onClick={() => setPendingDynamiteConfirm(null)}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 font-display font-bold text-xs text-slate-700 cursor-pointer"
                >
                  Отмена
                </button>
                <button
                  onClick={() => void executeConfirmedDynamite()}
                  className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[#EA580C] hover:bg-[#C2410C] text-white font-display font-black text-xs shadow-[0_3px_0_#9A3412] flex items-center gap-1.5 cursor-pointer"
                >
                  <Flame className="w-3.5 h-3.5" />
                  <span>Взорвать блок</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* DYNAMITE CONFIRMATION POPUP (Throw & Precision Drone modes) */}
      {pendingDynamiteConfirm && pendingDynamiteConfirm.mode !== 'mini' && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-[#F5E8D0] border-4 border-white rounded-3xl max-w-md w-full shadow-2xl overflow-hidden">
            <div className="bg-[#D95B4D] px-5 py-4 flex items-center justify-between text-white">
              <div className="flex items-center gap-2">
                <Bomb className="w-5 h-5" />
                <h3 className="font-display font-black text-base sm:text-lg">
                  {pendingDynamiteConfirm.mode === 'precision'
                    ? 'Точечное удаление дроном'
                    : 'Бросок динамита из рогатки'}
                </h3>
              </div>
              <button
                onClick={() => setPendingDynamiteConfirm(null)}
                className="p-1.5 rounded-xl bg-white/20 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-sm font-bold text-[#2E1065]">{pendingDynamiteConfirm.label}</p>
              <p className="text-xs text-slate-700 leading-relaxed">
                {pendingDynamiteConfirm.mode === 'precision'
                  ? 'Квадрокоптер подлетит и закрепит заряд на выбранном блоке. После взрыва будет удалён ТОЛЬКО он. Во время операции действия команды временно блокируются.'
                  : 'Динамит полетит из рогатки и взорвётся в указанной точке, разрушив все блоки в радиусе поражения. Во время взрыва действия команды временно блокируются.'}
              </p>
              <div className="flex justify-end gap-2.5">
                <button
                  onClick={() => setPendingDynamiteConfirm(null)}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-white font-display font-bold text-sm text-slate-700 cursor-pointer"
                >
                  Отмена
                </button>
                <button
                  onClick={() => void executeConfirmedDynamite()}
                  className="min-h-[42px] px-5 py-2 rounded-xl bg-[#D95B4D] hover:bg-[#C24538] text-white font-display font-black text-sm shadow-[0_3px_0_#9E2F23] cursor-pointer"
                >
                  {pendingDynamiteConfirm.mode === 'precision' ? 'Отправить дрон' : 'Взорвать'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CAPTAIN & CREATOR PROJECT MANAGEMENT MODAL */}
      {captainProjectModalOpen && (isCaptain || isCreator) && (
        <div className="fixed inset-0 z-50 bg-slate-950/65 flex items-center justify-center p-4">
          <div className="bg-[#F5E8D0] border-4 border-white rounded-3xl max-w-md w-full shadow-2xl overflow-hidden">
            <div className="bg-[#7548E8] px-5 py-4 flex items-center justify-between text-white">
              <h3 className="font-display font-black text-lg">Управление проектом</h3>
              <button
                onClick={() => setCaptainProjectModalOpen(false)}
                className="p-1.5 rounded-xl bg-white/20 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              {captainActionStep === 'menu' && (
                <>
                  <p className="text-xs text-slate-700 leading-relaxed">
                    Капитан может полностью очистить стройплощадку и начать новый дом с чистого листа. Удалить команду целиком может только её создатель.
                  </p>
                  {isCaptain && (
                    <button
                      onClick={() => setCaptainActionStep('confirm_reset')}
                      className="w-full min-h-[46px] p-3.5 rounded-2xl bg-[#FFB83D] hover:bg-[#FFCA63] text-[#3B1805] font-display font-black text-sm flex items-center justify-center gap-2 shadow-[0_4px_0_#C97C10] cursor-pointer"
                    >
                      <RefreshCw className="w-4 h-4" />
                      <span>Удалить проект и начать с пустой площадки</span>
                    </button>
                  )}
                  {isCreator && (
                    <button
                      onClick={() => setCaptainActionStep('confirm_delete')}
                      className="w-full min-h-[46px] p-3.5 rounded-2xl bg-[#D95B4D] hover:bg-[#C24538] text-white font-display font-black text-sm flex items-center justify-center gap-2 shadow-[0_4px_0_#9E2F23] cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                      <span>Удалить команду</span>
                    </button>
                  )}
                </>
              )}

              {captainActionStep === 'confirm_reset' && isCaptain && (
                <div className="space-y-3">
                  <div className="p-3 rounded-2xl bg-amber-50 border border-amber-300 text-xs text-amber-950 space-y-1.5">
                    <div className="font-extrabold flex items-center gap-1.5 text-[#9E2F23]">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>Внимание: последствия сброса проекта</span>
                    </div>
                    <ul className="list-disc pl-4 space-y-1">
                      <li>Все установленные блоки, текущий чертёж и прогресс постройки будут удалены.</li>
                      <li>Площадка станет полностью пустой для нового строительства.</li>
                      <li>
                        <strong>Ваши накопленные игровые баллы обнулятся до 0.</strong>
                      </li>
                      <li>Личные аккаунты и профили сокомандников полностью сохраняются.</li>
                    </ul>
                  </div>

                  <div>
                    <label className="block text-xs font-extrabold text-[#2E1065] mb-1">
                      С чего начать пустую площадку?
                    </label>
                    <select
                      value={resetNextBlueprint}
                      onChange={(e) => setResetNextBlueprint(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl bg-white border border-[#7548E8]/25 font-bold text-xs"
                    >
                      {BLUEPRINT_TEMPLATES.map((bp) => (
                        <option key={bp.id} value={bp.id}>
                          {bp.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex justify-end gap-2">
                    <button
                      disabled={captainActionBusy}
                      onClick={() => setCaptainActionStep('menu')}
                      className="min-h-[40px] px-4 py-2 rounded-xl bg-white font-display font-bold text-xs text-slate-700 cursor-pointer"
                    >
                      Назад
                    </button>
                    <button
                      disabled={captainActionBusy}
                      onClick={async () => {
                        setCaptainActionBusy(true);
                        try {
                          await onResetProject(team.id, resetNextBlueprint);
                          for (const id of Array.from(blockEntitiesRef.current.keys())) {
                            removeEntity(id);
                          }
                          setFallenBlockIds([]);
                          setCaptainProjectModalOpen(false);
                          soundEngine.playChime();
                          showToast('Проект очищен! Начинаем с пустой площадки.');
                        } catch (err) {
                          const msg =
                            err instanceof Error && err.message
                              ? err.message
                              : 'Не удалось сбросить проект. Попробуйте ещё раз.';
                          showToast(msg);
                        } finally {
                          setCaptainActionBusy(false);
                        }
                      }}
                      className="min-h-[40px] px-4 py-2 rounded-xl bg-[#D95B4D] text-white font-display font-black text-xs cursor-pointer disabled:opacity-60"
                    >
                      {captainActionBusy ? 'Сброс...' : 'Подтвердить сброс'}
                    </button>
                  </div>
                </div>
              )}

              {captainActionStep === 'confirm_delete' && isCreator && (
                <div className="space-y-3">
                  <div className="p-3 rounded-2xl bg-rose-50 border border-rose-300 text-xs text-rose-950 space-y-1">
                    <div className="font-extrabold flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 shrink-0 text-[#D95B4D]" />
                      <span>Удалить команду «{team.name}»?</span>
                    </div>
                    <p>
                      Команда и вся стройплощадка будут удалены безвозвратно. Личные аккаунты участников останутся нетронутыми.
                    </p>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      disabled={captainActionBusy}
                      onClick={() => setCaptainActionStep('menu')}
                      className="min-h-[40px] px-4 py-2 rounded-xl bg-white font-display font-bold text-xs text-slate-700 cursor-pointer"
                    >
                      Отмена
                    </button>
                    <button
                      disabled={captainActionBusy}
                      onClick={async () => {
                        setCaptainActionBusy(true);
                        try {
                          await onDeleteTeam(team.id);
                          setCaptainProjectModalOpen(false);
                        } catch (err) {
                          const msg =
                            err instanceof Error && err.message
                              ? err.message
                              : 'Не удалось удалить команду. Удалить может только создатель.';
                          showToast(msg);
                        } finally {
                          setCaptainActionBusy(false);
                        }
                      }}
                      className="min-h-[40px] px-4 py-2 rounded-xl bg-[#D95B4D] text-white font-display font-black text-xs cursor-pointer disabled:opacity-60"
                    >
                      {captainActionBusy ? 'Удаление...' : 'Удалить команду'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* BLUEPRINT SELECTOR & CUSTOM LIBRARY MODAL */}
      {blueprintModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-[#F5E8D0] border-4 border-white rounded-3xl max-w-2xl w-full shadow-2xl overflow-hidden">
            <div className="bg-[#7548E8] px-5 py-4 flex items-center justify-between text-white gap-2">
              <div>
                <h3 className="font-display font-black text-lg">3D-чертежи дома</h3>
                <p className="text-[11px] text-white/85">
                  Просматривайте любой чертёж в 3D или создайте собственный проект команды
                </p>
              </div>
              <div className="flex items-center gap-2">
                {onSaveCustomBlueprint && (
                  <button
                    onClick={() => {
                      setBlueprintModalOpen(false);
                      setEditorInitialBp(null);
                      setEditorOpen(true);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-[#B7F542] text-[#2E1065] font-display font-black text-xs flex items-center gap-1 cursor-pointer"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    Создать свой чертёж
                  </button>
                )}
                <button onClick={() => setBlueprintModalOpen(false)} className="p-1.5 rounded-xl bg-white/20 cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-5 space-y-3 max-h-[72vh] overflow-y-auto thin-scroll">
              {!isCaptain && (
                <div className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold flex items-center gap-2">
                  <Crown className="w-4 h-4 text-amber-600 shrink-0" />
                  Выбирать активный чертёж для всей команды может только капитан. Вы можете осматривать чертежи в 3D или проектировать свой вариант!
                </div>
              )}

              {(team.customBlueprints?.length ?? 0) > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-black uppercase text-[#7548E8]">
                    Авторские чертежи команды ({team.customBlueprints?.length})
                  </div>
                  {team.customBlueprints?.map((cbp) => {
                    const active = team.blueprintId === cbp.id;
                    return (
                      <div
                        key={cbp.id}
                        className={`p-3.5 rounded-2xl border-2 transition-all space-y-2 ${
                          active ? 'bg-white border-[#7548E8] shadow-[0_4px_0_#7548E8]' : 'bg-white/85 border-white'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <span className="font-display font-black text-sm text-[#2E1065]">
                              {cbp.name}
                            </span>
                            <div className="text-[11px] text-slate-500">
                              Автор: {cbp.createdByName} · {cbp.slots.length} эл. · {cbp.floors} эт.
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              onClick={() => setPreviewBlueprint(cbp)}
                              className="px-2.5 py-1.5 rounded-xl bg-cyan-50 text-cyan-800 text-[11px] font-extrabold flex items-center gap-1 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              Посмотреть
                            </button>
                            <button
                              onClick={() => {
                                setBlueprintModalOpen(false);
                                setEditorInitialBp(cbp);
                                setEditorOpen(true);
                              }}
                              className="px-2.5 py-1.5 rounded-xl bg-amber-100 text-amber-900 text-[11px] font-extrabold flex items-center gap-1 cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                              Редакт.
                            </button>
                            {isCaptain && (
                              <button
                                onClick={async () => {
                                  await onSetBlueprint(team.id, cbp.id);
                                  setBlueprintModalOpen(false);
                                  showToast(`Выбран авторский чертёж: ${cbp.name}`);
                                }}
                                className="px-2.5 py-1.5 rounded-xl bg-[#B7F542] text-[#2E1065] text-[11px] font-black cursor-pointer"
                              >
                                {active ? 'Активен' : 'Выбрать'}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="text-xs font-black uppercase text-[#7548E8] pt-1">
                Типовые архитектурные шаблоны
              </div>
              {BLUEPRINT_TEMPLATES.map((bp) => {
                const active = team.blueprintId === bp.id;
                return (
                  <div
                    key={bp.id}
                    className={`w-full text-left p-4 rounded-2xl border-2 transition-all ${
                      active ? 'bg-white border-[#7548E8] shadow-[0_4px_0_#7548E8]' : 'bg-white/80 border-white'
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
                    <p className="text-xs text-slate-600 mb-2.5">{bp.description}</p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        onClick={() => setPreviewBlueprint(bp)}
                        className="px-3 py-1.5 rounded-xl bg-cyan-50 hover:bg-cyan-100 text-cyan-800 text-xs font-extrabold flex items-center gap-1 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Посмотреть чертёж
                      </button>
                      {isCaptain && (
                        <button
                          onClick={async () => {
                            await onSetBlueprint(team.id, bp.id);
                            setBlueprintModalOpen(false);
                            showToast(`Выбран чертёж: ${bp.name}`);
                          }}
                          className={`px-3 py-1.5 rounded-xl text-xs font-black cursor-pointer ${
                            active
                              ? 'bg-[#7548E8] text-white'
                              : 'bg-[#B7F542] hover:bg-[#a6ea2c] text-[#2E1065]'
                          }`}
                        >
                          {active ? 'Выбран сейчас' : 'Выбрать для стройки'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TEAM ROSTER MODAL WITH CLEAR CAPTAIN VS MEMBER ROLES */}
      {rosterModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-[#F5E8D0] border-4 border-white rounded-3xl max-w-md w-full shadow-2xl overflow-hidden">
            <div className="bg-[#7548E8] px-5 py-4 flex items-center justify-between text-white">
              <div>
                <h3 className="font-display font-black text-lg">
                  Команда «{team.name}»
                </h3>
                <p className="text-[11px] text-white/85">
                  Участники: {team.members.length}/{team.slingshotSlots.length} · ID: {team.id}
                  {team.projectId ? ` · Проект: ${team.projectId}` : ''}
                </p>
              </div>
              <button
                onClick={() => setRosterModalOpen(false)}
                className="p-1.5 rounded-xl bg-white/20 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-2.5 max-h-[65vh] overflow-y-auto thin-scroll">
              {[...team.members]
                .sort((a, b) => (a.role === 'captain' ? -1 : b.role === 'captain' ? 1 : b.score - a.score))
                .map((m) => {
                  const isCap = m.role === 'captain' || m.id === team.captainId;
                  const roleLabel = isCap
                    ? 'КАПИТАН'
                    : m.role === 'helper'
                      ? 'ПОМОЩНИК'
                      : 'УЧАСТНИК';
                  const pr = (team.presence ?? []).find((item) => item.uid === m.id);
                  const memberStatus: PresenceStatus =
                    m.id === player.id
                      ? connectionState === 'connected'
                        ? 'in_game'
                        : connectionState
                      : (pr?.status ?? (m.online ? 'in_game' : 'offline'));
                  const statusText =
                    memberStatus === 'in_game'
                      ? 'В игре'
                      : memberStatus === 'connecting'
                        ? 'Подключается'
                        : 'Не в сети';
                  return (
                    <div
                      key={m.id}
                      className={`p-3 rounded-2xl border-2 flex items-center justify-between gap-2.5 ${
                        isCap
                          ? 'bg-amber-50 border-[#FFB83D]'
                          : 'bg-white border-white'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <PlayerAvatar avatarId={m.avatarId} color={m.color} size={36} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-display font-black text-sm text-[#2E1065] truncate">
                              {m.name}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-lg text-[10px] font-black inline-flex items-center gap-1 ${
                                isCap
                                  ? 'bg-[#FFB83D] text-[#3B1805]'
                                  : m.role === 'helper'
                                    ? 'bg-cyan-100 text-cyan-800'
                                    : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {isCap && <Crown className="w-3 h-3" />}
                              {roleLabel}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded-lg text-[10px] font-extrabold inline-flex items-center gap-1 ${
                                memberStatus === 'in_game'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : memberStatus === 'connecting'
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-slate-100 text-slate-500'
                              }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  memberStatus === 'in_game'
                                    ? 'bg-emerald-500'
                                    : memberStatus === 'connecting'
                                      ? 'bg-amber-500 animate-pulse'
                                      : 'bg-slate-400'
                                }`}
                              />
                              {statusText}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-600">
                            Блоков на участке: {m.blocksOnPlot} · В цель: {m.accuracyHits}
                            {pr?.lastAction && memberStatus === 'in_game' ? ` · ${pr.lastAction}` : ''}
                          </div>
                        </div>
                      </div>
                      <div className="font-mono font-black text-xs text-[#7548E8] shrink-0">
                        {m.score} б.
                      </div>
                    </div>
                  );
                })}
            </div>
            <div className="px-4 py-3 bg-[#EDE2CE] border-t border-white flex justify-between gap-2">
              <button
                onClick={() => {
                  setRosterModalOpen(false);
                  onOpenTeams();
                }}
                className="px-4 py-2 rounded-xl bg-[#7548E8] text-white font-display font-extrabold text-xs cursor-pointer"
              >
                Управление командой
              </button>
              <button
                onClick={() => setRosterModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-white text-slate-700 font-bold text-xs cursor-pointer"
              >
                Закрыть
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3D INTERACTIVE BLUEPRINT PREVIEW MODAL */}
      {previewBlueprint && (
        <BlueprintPreview3DModal
          blueprint={previewBlueprint}
          team={team}
          isCaptain={isCaptain}
          filledSlotIds={blueprintProgress.filledSlotIds}
          onSelectForBuild={
            isCaptain
              ? async (bpId) => {
                  await onSetBlueprint(team.id, bpId);
                  setBlueprintModalOpen(false);
                  showToast(`Чертёж активирован: ${previewBlueprint.name}`);
                }
              : undefined
          }
          onEditCustom={
            'teamId' in previewBlueprint && onSaveCustomBlueprint
              ? () => {
                  const custom = previewBlueprint as CustomBlueprint;
                  setPreviewBlueprint(null);
                  setEditorInitialBp(custom);
                  setEditorOpen(true);
                }
              : undefined
          }
          onClose={() => setPreviewBlueprint(null)}
        />
      )}

      {/* 3D CUSTOM TEAM BLUEPRINT EDITOR MODAL */}
      {editorOpen && onSaveCustomBlueprint && onDeleteCustomBlueprint && (
        <BlueprintEditor3D
          team={team}
          player={player}
          isCaptain={isCaptain}
          teamChat={teamChat}
          initialBlueprint={editorInitialBp}
          onSaveCustomBlueprint={onSaveCustomBlueprint}
          onDeleteCustomBlueprint={onDeleteCustomBlueprint}
          onActivateBlueprint={async (tId, bpId) => {
            await onSetBlueprint(tId, bpId);
            showToast('Авторский чертёж команды установлен на площадку!');
          }}
          onSendChat={async (channel, text, tId) => {
            await onSendChat(channel, text, tId);
          }}
          onClose={() => setEditorOpen(false)}
        />
      )}

      {/* SHOP MODAL */}
      {shopOpen && (
        <MaterialsShopModal
          team={team}
          player={player}
          onBuyMaterial={async (tId, key, qty, balType) => {
            const res = await onBuyMaterial(tId, key, qty, balType);
            if (res.ok) soundEngine.playScoreBonus();
            showToast(res.message);
            return res;
          }}
          onClaimMilestoneReward={
            onClaimMilestoneReward
              ? async (tId, mId) => {
                  const res = await onClaimMilestoneReward(tId, mId);
                  if (res.ok) soundEngine.playScoreBonus();
                  showToast(res.message);
                  return res;
                }
              : undefined
          }
          onClose={() => setShopOpen(false)}
        />
      )}

      {/* TIMER SETUP MODAL (Captain) */}
      {timerModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-[#F5E8D0] border-4 border-white rounded-3xl max-w-md w-full shadow-2xl overflow-hidden">
            <div className="bg-[#7548E8] px-5 py-4 flex items-center justify-between text-white">
              <h3 className="font-display font-black text-lg">Таймер этапа</h3>
              <button onClick={() => setTimerModalOpen(false)} className="p-1.5 rounded-xl bg-white/20 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <p className="text-xs text-slate-700 leading-relaxed">
                Установите время на текущий этап ({STAGE_TITLES[blueprintProgress.activeStage]}). При успехе +80 бонусных баллов, при просрочке -35 баллов с капитана.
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
                    className="min-h-[44px] py-3 rounded-2xl bg-[#FFB83D] hover:bg-[#FFCA63] text-[#3B1805] font-display font-black text-sm shadow-[0_4px_0_#C97C10] cursor-pointer"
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

      {/* CAPTAIN ELECTION VOTING MODAL */}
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
