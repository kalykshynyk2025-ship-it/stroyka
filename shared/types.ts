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

export type TeamRole = 'captain' | 'helper' | 'member';

export interface BuildingElementDef {
  id: ShapeId;
  name: string;
  defaultMaterial: MaterialId;
  size: [number, number, number]; // width, height, depth in 3D world units (meters)
  kind: 'box' | 'cylinder' | 'cone' | 'prism' | 'roof' | 'stairs' | 'window' | 'door' | 'balcony';
  houseTag?: 'wall' | 'window' | 'door' | 'slab' | 'roof' | 'balcony' | 'chimney' | 'stairs';
  description: string;
  initialStock: number;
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

export interface PlayerProfile {
  id: string;
  name: string;
  avatarId: string;
  color: string;
  level: number;
  xp: number;
  coins: number;
}

export interface PlacedBlock3D {
  id: string;
  teamId: string;
  shapeId: ShapeId;
  materialId: MaterialId;
  position: [number, number, number];
  quaternion: [number, number, number, number];
  ownerId: string;
  ownerName: string;
  ownerColor: string;
  settled: boolean;
  onPlot: boolean;
  magnetLinks?: string[];
  createdAt: number;
}

export interface TeamMember {
  id: string;
  name: string;
  avatarId: string;
  color: string;
  role: TeamRole;
  score: number;
  blocksLaunched: number;
  blocksOnPlot: number;
  online: boolean;
}

export interface JoinRequest {
  playerId: string;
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
  name: string;
  emblem: string;
  color: string;
  captainId: string;
  openJoin: boolean;
  plotIndex: number;
  score: number;
  level: number;
  members: TeamMember[];
  joinRequests: JoinRequest[];
  blocks: PlacedBlock3D[];
  completedHouse: boolean;
  likes: string[]; // playerIds
  votes: string[]; // playerIds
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
  onlinePlayers: { id: string; name: string; avatarId: string; color: string; teamId: string | null }[];
}

export interface QuestState {
  id: string;
  title: string;
  description: string;
  rewardPoints: number;
  badgeTitle: string;
  completed: boolean;
  progressText: string;
}

export interface RoomPlayer extends PlayerProfile {
  score: number;
  elementsPlaced: number;
  hitsDealt: number;
  praisesReceived: number;
  votesReceived: number;
  isHost: boolean;
  connected: boolean;
}
