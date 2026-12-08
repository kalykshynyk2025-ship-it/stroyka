export type GameMode = 'coop' | 'team' | 'sandbox';

export type ScreenView =
  | 'menu'
  | 'teams'
  | 'arena'
  | 'city'
  | 'leaderboard';

export type ShapeId =
  | 'brick_block'
  | 'wood_beam'
  | 'round_log'
  | 'cube'
  | 'rectangle'
  | 'triangle'
  | 'cylinder'
  | 'cone'
  | 'metal_sheet'
  | 'glass_panel'
  | 'window'
  | 'door'
  | 'roof'
  | 'balcony'
  | 'chimney'
  | 'wall'
  | 'slab'
  | 'stairs';

export type MaterialId =
  | 'brick'
  | 'wood'
  | 'log'
  | 'metal'
  | 'tin'
  | 'glass'
  | 'stone'
  | 'plank';

export type MaterialStockKey = ShapeId | 'dynamite' | 'mini_dynamite';

export type ShopCategoryId =
  | 'bricks'
  | 'wood'
  | 'metal'
  | 'glass'
  | 'doors_roofs'
  | 'decor'
  | 'dynamite';

export interface TeamPurchase {
  id: string;
  teamId: string;
  buyerUid: string;
  buyerName: string;
  itemKey: MaterialStockKey;
  itemName: string;
  quantity: number;
  packSize: number;
  totalUnits: number;
  unitPrice: number;
  totalCost: number;
  balanceType: 'team' | 'personal';
  createdAt: number;
}

export type TeamRole = 'captain' | 'helper' | 'member';

export type BuildMode = 'turn_based' | 'free';

export type PlotSide = 'south' | 'north' | 'west' | 'east';

export type ThrowArc = 'low' | 'medium' | 'high';

export type DynamiteMode = 'throw' | 'precision' | 'mini';

export interface DynamiteLockState {
  active: boolean;
  mode: DynamiteMode;
  actorId: string;
  actorName: string;
  targetBlockIds: string[];
  targetPos: [number, number, number];
  radius: number;
  startedAtMs: number;
  expiresAtMs: number;
}

export interface BuildingElementDef {
  id: ShapeId;
  name: string;
  defaultMaterial: MaterialId;
  size: [number, number, number]; // width, height, depth in 3D world units (meters)
  kind: 'box' | 'cylinder' | 'cone' | 'prism' | 'roof' | 'stairs' | 'window' | 'door' | 'balcony';
  houseTag?: 'wall' | 'window' | 'door' | 'slab' | 'roof' | 'balcony' | 'chimney' | 'stairs';
  description: string;
  initialStock: number;
  shopPackSize: number;
  shopPrice: number;
}

export interface MaterialPhysicsDef {
  id: MaterialId;
  name: string;
  massMultiplier: number; // density factor
  friction: number;
  restitution: number;
  colorPrimary: string;
  colorSecondary: string;
  roughness: number;
  metalness: number;
  opacity?: number;
  traitLabel: string;
}

export type PlayerAchievementId =
  | 'first_steps'
  | 'verified_email'
  | 'team_player'
  | 'team_captain'
  | 'first_block'
  | 'master_builder'
  | 'sharpshooter'
  | 'house_owner'
  | 'rich_architect'
  | 'rising_level';

export interface PlayerAchievementDef {
  id: PlayerAchievementId;
  title: string;
  description: string;
  icon: 'star' | 'mail' | 'users' | 'crown' | 'box' | 'layers' | 'target' | 'home' | 'coins' | 'award';
}

export interface PlayerProfile {
  id: string;
  name: string;
  nicknameKey?: string;
  email: string;
  age: number;
  avatarId: string;
  color: string;
  points: number;
  level: number;
  xp: number;
  role: 'player' | 'admin';
  emailVerified?: boolean;
  achievements?: PlayerAchievementId[];
}

export interface PublicPlayer {
  uid: string;
  displayName: string;
  avatarId: string;
  color: string;
  points: number;
  level?: number;
  teamId: string | null;
  online: boolean;
}

export interface SlingshotSlot {
  id: string;
  label: string;
  side: PlotSide;
  position: [number, number, number];
  yaw: number;
  playerId: string | null;
}

export interface BuildTimer {
  active: boolean;
  label: string;
  targetStage: number;
  durationSec: number;
  startedAtMs: number;
  endsAtMs: number;
  penaltyPoints: number;
  rewardPoints: number;
  resolved: boolean;
}

export interface CaptainElection {
  active: boolean;
  round: number;
  candidateIds: string[];
  votes: Record<string, string>; // voterUid -> candidateUid
  startedAtMs: number;
  endsAtMs: number;
  reason: string;
}

export interface ScoreLogEntry {
  id: string;
  teamId: string;
  playerId: string;
  playerName: string;
  delta: number;
  reason: string;
  category:
    | 'accuracy'
    | 'blueprint'
    | 'timer_bonus'
    | 'timer_penalty'
    | 'shop'
    | 'milestone'
    | 'launch'
    | 'dynamite'
    | 'election'
    | 'project_reset';
  createdAt: number;
}

export interface TeamInvite {
  id: string;
  fromUid: string;
  fromName: string;
  toUid: string;
  toName: string;
  teamId: string;
  teamName: string;
  slingshotSlotId: string;
  status: 'pending' | 'accepted' | 'declined';
  createdAt: number;
}

export interface BlueprintSlot {
  id: string;
  stage: number;
  label: string;
  shapeId: ShapeId;
  materialId: MaterialId;
  position: [number, number, number];
  yawDeg: number;
  scale?: [number, number, number];
  isFoundation: boolean;
  points: number;
}

export interface BlueprintDef {
  id: string;
  name: string;
  description: string;
  difficulty: string;
  slots: BlueprintSlot[];
}

export interface CustomBlueprint extends BlueprintDef {
  teamId: string;
  floors: number;
  footprint: string;
  createdBy: string;
  createdByName: string;
  updatedAt: number;
}

export type PresenceStatus = 'in_game' | 'connecting' | 'offline';

export type ConnectionState = 'connected' | 'connecting' | 'offline';

export interface TeamPlayerPresence {
  uid: string;
  teamId: string;
  displayName: string;
  avatarId: string;
  color: string;
  role: TeamRole;
  slingshotSlotId: string;
  status: PresenceStatus;
  position: [number, number, number];
  lookYaw: number;
  aiming: boolean;
  pullRatio: number;
  aimYawDeg: number;
  aimPitchDeg: number;
  heldShapeId?: MaterialStockKey | null;
  heldMaterialId?: MaterialId | null;
  lastAction?: string | null;
  seq: number;
  lastSeenAt: number;
}

export type BlockSyncStatus = 'flying' | 'settling' | 'locked' | 'deleted';

export interface PlacedBlock3D {
  id: string;
  teamId: string;
  projectId?: string | null;
  actionId?: string;
  launchSeq?: number;
  shapeId: ShapeId;
  materialId: MaterialId;
  position: [number, number, number];
  quaternion: [number, number, number, number];
  scale?: [number, number, number];
  velocity?: [number, number, number];
  ownerId: string;
  ownerName: string;
  ownerColor: string;
  settled: boolean;
  onPlot: boolean;
  status?: BlockSyncStatus;
  isFoundation?: boolean;
  magnetLinks?: string[];
  blueprintSlotId?: string | null;
  accuracyBonus?: number;
  createdAt: number;
}

export interface TeamMember {
  id: string;
  name: string;
  avatarId: string;
  color: string;
  role: TeamRole;
  slingshotSlotId: string;
  score: number;
  blocksLaunched: number;
  blocksOnPlot: number;
  accuracyHits: number;
  online: boolean;
}

export interface JoinRequest {
  playerId: string;
  teamId: string;
  captainId: string;
  playerName: string;
  avatarId: string;
  color: string;
  timestamp: number;
}

export interface HouseMilestone {
  id: 'first_floor' | 'windows' | 'second_floor' | 'roof' | 'completed';
  title: string;
  completed: boolean;
  rewardPoints: number;
}

export interface TeamData {
  id: string;
  projectId?: string;
  name: string;
  emblem: string;
  color: string;
  captainId: string;
  creatorUid?: string;
  creatorName?: string;
  openJoin: boolean;
  plotIndex: number;
  score: number;
  level: number;
  buildMode: BuildMode;
  currentTurnPlayerId: string | null;
  blueprintId: string;
  materials: Record<MaterialStockKey, number>;
  claimedMilestones?: string[];
  purchases?: TeamPurchase[];
  slingshotSlots: SlingshotSlot[];
  timer: BuildTimer | null;
  election: CaptainElection | null;
  dynamiteLock?: DynamiteLockState | null;
  members: TeamMember[];
  presence?: TeamPlayerPresence[];
  joinRequests: JoinRequest[];
  blocks: PlacedBlock3D[];
  customBlueprints?: CustomBlueprint[];
  scoreLogs: ScoreLogEntry[];
  completedHouse: boolean;
  likes: string[];
  votes: string[];
  createdAt: number;
}

export interface ChatMessage {
  id: string;
  channel: 'city' | 'team';
  teamId?: string;
  playerId: string;
  playerName: string;
  playerColor: string;
  avatarId: string;
  text: string;
  timestamp: number;
  kind?: 'chat' | 'system' | 'achievement';
}

export interface CityState {
  teams: TeamData[];
  targetHouses: number;
  cityChat: ChatMessage[];
  teamChats: Record<string, ChatMessage[]>;
  onlinePlayers: PublicPlayer[];
}
