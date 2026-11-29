import * as THREE from 'three';
import { ELEMENT_MAP } from '../../shared/catalog.ts';
import type { ShapeId } from '../../shared/types.ts';

export interface SocketDef {
  offset: THREE.Vector3;
  normal: THREE.Vector3;
  kind: 'face' | 'end' | 'mount';
}

const socketCache = new Map<ShapeId, SocketDef[]>();

export function getElementSockets(shapeId: ShapeId): SocketDef[] {
  const cached = socketCache.get(shapeId);
  if (cached) return cached;

  const def = ELEMENT_MAP[shapeId];
  const [w, h, d] = def.size;
  const hx = w / 2;
  const hy = h / 2;
  const hz = d / 2;

  const sockets: SocketDef[] = [
    // Primary 6 faces & ends
    { offset: new THREE.Vector3(0, hy, 0), normal: new THREE.Vector3(0, 1, 0), kind: 'face' },
    { offset: new THREE.Vector3(0, -hy, 0), normal: new THREE.Vector3(0, -1, 0), kind: 'face' },
    { offset: new THREE.Vector3(hx, 0, 0), normal: new THREE.Vector3(1, 0, 0), kind: 'end' },
    { offset: new THREE.Vector3(-hx, 0, 0), normal: new THREE.Vector3(-1, 0, 0), kind: 'end' },
    { offset: new THREE.Vector3(0, 0, hz), normal: new THREE.Vector3(0, 0, 1), kind: 'face' },
    { offset: new THREE.Vector3(0, 0, -hz), normal: new THREE.Vector3(0, 0, -1), kind: 'face' },
  ];

  // Wide beams, slabs, metal sheets: extra mounts near left/right thirds for spanning pillars & walls
  if (w >= 1.1) {
    const mx = w * 0.32;
    sockets.push(
      { offset: new THREE.Vector3(-mx, hy, 0), normal: new THREE.Vector3(0, 1, 0), kind: 'mount' },
      { offset: new THREE.Vector3(mx, hy, 0), normal: new THREE.Vector3(0, 1, 0), kind: 'mount' },
      { offset: new THREE.Vector3(-mx, -hy, 0), normal: new THREE.Vector3(0, -1, 0), kind: 'mount' },
      { offset: new THREE.Vector3(mx, -hy, 0), normal: new THREE.Vector3(0, -1, 0), kind: 'mount' },
    );
  }

  // Tall walls & pillars: upper/lower side mounts for beams, windows, doors & balconies
  if (h >= 0.85) {
    const my = h * 0.28;
    sockets.push(
      { offset: new THREE.Vector3(hx, my, 0), normal: new THREE.Vector3(1, 0, 0), kind: 'mount' },
      { offset: new THREE.Vector3(-hx, my, 0), normal: new THREE.Vector3(-1, 0, 0), kind: 'mount' },
      { offset: new THREE.Vector3(0, my, hz), normal: new THREE.Vector3(0, 0, 1), kind: 'mount' },
      { offset: new THREE.Vector3(0, my, -hz), normal: new THREE.Vector3(0, 0, -1), kind: 'mount' },
    );
  }

  // Roof eaves mounts for connecting cleanly onto top of walls/slabs
  if (shapeId === 'roof') {
    sockets.push(
      { offset: new THREE.Vector3(-w * 0.28, -hy, 0), normal: new THREE.Vector3(0, -1, 0), kind: 'mount' },
      { offset: new THREE.Vector3(w * 0.28, -hy, 0), normal: new THREE.Vector3(0, -1, 0), kind: 'mount' },
      { offset: new THREE.Vector3(w * 0.16, hy * 0.72, 0), normal: new THREE.Vector3(0, 1, 0), kind: 'mount' },
    );
  }

  socketCache.set(shapeId, sockets);
  return sockets;
}

export interface MagneticTargetResult {
  partnerId: string;
  socketWorldPos: THREE.Vector3;
  socketWorldNormal: THREE.Vector3;
  targetCenterPos: THREE.Vector3;
  targetQuat: THREE.Quaternion;
  distance: number;
  kind: 'face' | 'end' | 'mount';
}

// Reusable scratch math objects (Zero GC inside physics loop)
const _posA = new THREE.Vector3();
const _posB = new THREE.Vector3();
const _quatA = new THREE.Quaternion();
const _quatB = new THREE.Quaternion();
const _sockWorldB = new THREE.Vector3();
const _normWorldB = new THREE.Vector3();
const _localDirA = new THREE.Vector3();
const _invQuatB = new THREE.Quaternion();
const _alignAxis = new THREE.Vector3();
const _deltaQuat = new THREE.Quaternion();
const _candCenter = new THREE.Vector3();
const _localAxes: [THREE.Vector3, number][] = [
  [new THREE.Vector3(1, 0, 0), 0],
  [new THREE.Vector3(-1, 0, 0), 0],
  [new THREE.Vector3(0, 1, 0), 1],
  [new THREE.Vector3(0, -1, 0), 1],
  [new THREE.Vector3(0, 0, 1), 2],
  [new THREE.Vector3(0, 0, -1), 2],
];
const _worldAxisA = new THREE.Vector3();
const _bestAxisWorldA = new THREE.Vector3();
const _localSnapQuat = new THREE.Quaternion();
const _eulerSnap = new THREE.Euler();

export interface MagnetBodyCandidate {
  id: string;
  shapeId: ShapeId;
  pos: { x: number; y: number; z: number };
  quat: { x: number; y: number; z: number; w: number };
  onPlot: boolean;
}

/**
 * Finds the nearest compatible face/end/mount socket on an existing block within magnetRange.
 * Returns null if all existing blocks are too far away (no magnetic attraction outside range).
 */
export function findBestMagneticTarget(
  blockA: MagnetBodyCandidate,
  candidates: MagnetBodyCandidate[],
  magnetStrength: number,
  alreadyConnectedCheck: (idA: string, idB: string) => boolean,
): MagneticTargetResult | null {
  if (magnetStrength <= 0) return null;

  const strengthNorm = THREE.MathUtils.clamp(magnetStrength / 100, 0, 1);
  // Range scales smoothly from 0.55m (weak) to 1.08m (strong) proportional to compact block scale
  const magnetRange = 0.55 + 0.53 * strengthNorm;

  const sizeA = ELEMENT_MAP[blockA.shapeId].size;
  const halfExtentsA: [number, number, number] = [sizeA[0] / 2, sizeA[1] / 2, sizeA[2] / 2];
  const maxDimA = Math.max(sizeA[0], sizeA[1], sizeA[2]);

  _posA.set(blockA.pos.x, blockA.pos.y, blockA.pos.z);
  _quatA.set(blockA.quat.x, blockA.quat.y, blockA.quat.z, blockA.quat.w);

  let bestScore = Infinity;
  let bestResult: MagneticTargetResult | null = null;

  for (let c = 0; c < candidates.length; c++) {
    const b = candidates[c];
    if (b.id === blockA.id) continue;
    if (alreadyConnectedCheck(blockA.id, b.id)) continue;

    _posB.set(b.pos.x, b.pos.y, b.pos.z);
    const sizeB = ELEMENT_MAP[b.shapeId].size;
    const maxDimB = Math.max(sizeB[0], sizeB[1], sizeB[2]);

    // Coarse sphere check before socket iteration — far blocks immediately ignored
    const centerDist = _posA.distanceTo(_posB);
    if (centerDist > (maxDimA + maxDimB) * 0.5 + magnetRange + 0.6) {
      continue;
    }

    _quatB.set(b.quat.x, b.quat.y, b.quat.z, b.quat.w);
    _invQuatB.copy(_quatB).invert();

    // Compute nearest orthogonal 90-degree aligned orientation of A relative to B's frame
    _localSnapQuat.copy(_invQuatB).multiply(_quatA);
    _eulerSnap.setFromQuaternion(_localSnapQuat, 'YXZ');
    _eulerSnap.x = Math.round(_eulerSnap.x / (Math.PI / 2)) * (Math.PI / 2);
    _eulerSnap.y = Math.round(_eulerSnap.y / (Math.PI / 4)) * (Math.PI / 4); // allows 45° or 90° yaw steps cleanly
    _eulerSnap.z = Math.round(_eulerSnap.z / (Math.PI / 2)) * (Math.PI / 2);
    _deltaQuat.setFromEuler(_eulerSnap);
    const alignedQuatA = _quatB.clone().multiply(_deltaQuat);

    const socketsB = getElementSockets(b.shapeId);
    for (let s = 0; s < socketsB.length; s++) {
      const sock = socketsB[s];
      _sockWorldB.copy(sock.offset).applyQuaternion(_quatB).add(_posB);
      _normWorldB.copy(sock.normal).applyQuaternion(_quatB).normalize();

      // Prevent snapping below ground slab (y < 0.35)
      if (_sockWorldB.y < 0.38 && _normWorldB.y < -0.5) continue;

      // Determine which local axis of A (in alignedQuatA) faces opposite _normWorldB
      let bestAxisIdx = 1;
      let bestDot = Infinity;
      for (let ax = 0; ax < _localAxes.length; ax++) {
        _worldAxisA.copy(_localAxes[ax][0]).applyQuaternion(alignedQuatA);
        const dot = _worldAxisA.dot(_normWorldB);
        if (dot < bestDot) {
          bestDot = dot;
          bestAxisIdx = _localAxes[ax][1];
          _bestAxisWorldA.copy(_worldAxisA);
        }
      }

      // Compute flush target center for block A against socket B along _normWorldB
      const halfAAlongNormal = halfExtentsA[bestAxisIdx];
      _candCenter
        .copy(_sockWorldB)
        .addScaledVector(_normWorldB, halfAAlongNormal + 0.008);

      // Keep above foundation top
      if (_candCenter.y - halfAAlongNormal < 0.38) continue;

      const distToCenter = _posA.distanceTo(_candCenter);
      if (distToCenter > magnetRange) continue;

      // Slight preference for face/mount stacking upward & matching height cleanly
      _localDirA.copy(_posA).sub(_sockWorldB);
      const surfaceDist = Math.max(0, distToCenter - 0.05);
      const kindBonus = sock.kind === 'mount' ? -0.08 : 0;
      const score = surfaceDist + kindBonus;

      if (score < bestScore) {
        bestScore = score;
        bestResult = {
          partnerId: b.id,
          socketWorldPos: _sockWorldB.clone(),
          socketWorldNormal: _normWorldB.clone(),
          targetCenterPos: _candCenter.clone(),
          targetQuat: alignedQuatA.clone(),
          distance: distToCenter,
          kind: sock.kind,
        };
      }
    }
  }

  return bestResult;
}
