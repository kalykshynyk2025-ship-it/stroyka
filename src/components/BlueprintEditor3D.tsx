import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  Check,
  Copy,
  Crown,
  FolderOpen,
  Layers,
  MessageCircle,
  Plus,
  RotateCw,
  Save,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { BLUEPRINT_TEMPLATES, STAGE_TITLES } from '../../shared/blueprints.ts';
import {
  BUILDING_ELEMENTS,
  ELEMENT_MAP,
  MATERIALS_3D,
} from '../../shared/catalog.ts';
import type {
  BlueprintSlot,
  ChatMessage,
  CustomBlueprint,
  MaterialId,
  PlayerProfile,
  ShapeId,
  TeamData,
} from '../../shared/types.ts';
import { createElementMesh3D, createMaterialBank } from '../utils/blocks3d.ts';

interface BlueprintEditor3DProps {
  team: TeamData;
  player: PlayerProfile;
  isCaptain: boolean;
  teamChat: ChatMessage[];
  initialBlueprint?: CustomBlueprint | null;
  onSaveCustomBlueprint: (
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
  onDeleteCustomBlueprint: (teamId: string, blueprintId: string) => Promise<void>;
  onActivateBlueprint: (teamId: string, blueprintId: string) => Promise<void>;
  onSendChat: (channel: 'city' | 'team', text: string, teamId?: string) => Promise<void>;
  onClose: () => void;
}

const SNAP_STEP = 0.25;
function snapVal(v: number): number {
  return Math.round(v / SNAP_STEP) * SNAP_STEP;
}

export const BlueprintEditor3D: React.FC<BlueprintEditor3DProps> = ({
  team,
  player,
  isCaptain,
  teamChat,
  initialBlueprint,
  onSaveCustomBlueprint,
  onDeleteCustomBlueprint,
  onActivateBlueprint,
  onSendChat,
  onClose,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const slotMeshesRef = useRef<Map<string, THREE.Group>>(new Map());
  const padMeshRef = useRef<THREE.Mesh | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);

  const [editingId, setEditingId] = useState<string | undefined>(
    initialBlueprint?.id,
  );
  const [name, setName] = useState<string>(
    initialBlueprint?.name ?? `Проект ${team.name}`.slice(0, 32),
  );
  const [floors, setFloors] = useState<number>(initialBlueprint?.floors ?? 2);
  const [footprint, setFootprint] = useState<string>(
    initialBlueprint?.footprint ?? '4×4 м',
  );
  const [slots, setSlots] = useState<BlueprintSlot[]>(() => {
    if (initialBlueprint?.slots?.length) {
      return initialBlueprint.slots.map((s) => ({
        ...s,
        position: [...s.position] as [number, number, number],
      }));
    }
    const base = BLUEPRINT_TEMPLATES.find((b) => b.id === 'cottage');
    return base
      ? base.slots.map((s, idx) => ({
          ...s,
          id: `ed-${idx + 1}`,
          position: [...s.position] as [number, number, number],
        }))
      : [];
  });

  const [selectedSlotId, setSelectedSlotId] = useState<string | null>(
    slots[0]?.id ?? null,
  );
  const [brushShape, setBrushShape] = useState<ShapeId>('wall');
  const [brushMaterial, setBrushMaterial] = useState<MaterialId>('brick');
  const [brushStage, setBrushStage] = useState<number>(2);
  const [placeMode, setPlaceMode] = useState<'select' | 'place'>('place');
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [rightTab, setRightTab] = useState<'inspector' | 'library' | 'chat'>(
    'inspector',
  );
  const [chatText, setChatText] = useState('');

  const selectedSlot = useMemo(
    () => slots.find((s) => s.id === selectedSlotId) ?? null,
    [slots, selectedSlotId],
  );

  const clickHandlerRef = useRef<(clientX: number, clientY: number) => void>(() => {});
  clickHandlerRef.current = (clientX: number, clientY: number) => {
    const container = mountRef.current;
    const camera = cameraRef.current;
    if (!container || !camera) return;
    const rect = container.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(ndc, camera);

    const targets: THREE.Object3D[] = Array.from(slotMeshesRef.current.values());
    if (padMeshRef.current) targets.push(padMeshRef.current);

    const hits = raycaster.intersectObjects(targets, true);
    if (hits.length === 0) return;

    const hit = hits[0];
    let cur: THREE.Object3D | null = hit.object;
    let hitSlotId: string | null = null;
    while (cur) {
      if (cur.userData?.slotId) {
        hitSlotId = String(cur.userData.slotId);
        break;
      }
      cur = cur.parent;
    }

    if (placeMode === 'select') {
      if (hitSlotId) {
        setSelectedSlotId(hitSlotId);
        setRightTab('inspector');
      }
      return;
    }

    const def = ELEMENT_MAP[brushShape];
    const [bw, bh, bd] = def.size;
    let posX = snapVal(hit.point.x);
    let posY = 0.4 + bh / 2;
    let posZ = snapVal(hit.point.z);

    if (hitSlotId && hit.face) {
      const normal = hit.face.normal
        .clone()
        .transformDirection(hit.object.matrixWorld)
        .normalize();
      const targetSlot = slots.find((s) => s.id === hitSlotId);
      const targetDef = targetSlot ? ELEMENT_MAP[targetSlot.shapeId] : null;
      const targetScale = targetSlot?.scale ?? [1, 1, 1];
      if (targetSlot && targetDef) {
        const halfTargetX = (targetDef.size[0] * targetScale[0]) / 2;
        const halfTargetY = (targetDef.size[1] * targetScale[1]) / 2;
        const halfTargetZ = (targetDef.size[2] * targetScale[2]) / 2;

        if (Math.abs(normal.y) > 0.65) {
          posX = targetSlot.position[0];
          posZ = targetSlot.position[2];
          posY =
            normal.y > 0
              ? targetSlot.position[1] + halfTargetY + bh / 2
              : Math.max(0.4 + bh / 2, targetSlot.position[1] - halfTargetY - bh / 2);
        } else if (Math.abs(normal.x) > 0.65) {
          posX = targetSlot.position[0] + Math.sign(normal.x) * (halfTargetX + bw / 2);
          posY = targetSlot.position[1];
          posZ = targetSlot.position[2];
        } else {
          posX = targetSlot.position[0];
          posY = targetSlot.position[1];
          posZ = targetSlot.position[2] + Math.sign(normal.z) * (halfTargetZ + bd / 2);
        }
      }
    }

    posX = Math.max(-2.1, Math.min(2.1, Math.round(posX * 100) / 100));
    posY = Math.max(0.4 + bh / 2, Math.min(5.2, Math.round(posY * 100) / 100));
    posZ = Math.max(-2.1, Math.min(2.1, Math.round(posZ * 100) / 100));

    const newSlot: BlueprintSlot = {
      id: `cbp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      shapeId: brushShape,
      materialId: brushMaterial,
      position: [posX, posY, posZ],
      yawDeg: 0,
      stage: brushStage,
      isFoundation: brushStage === 1,
      points: brushStage === 1 ? 35 : 50,
      label: def.name,
    };
    setSlots((prev) => [...prev, newSlot]);
    setSelectedSlotId(newSlot.id);
    setStatusMsg('');
  };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#DAEFFF');

    const w = container.clientWidth || 560;
    const h = container.clientHeight || 400;
    const camera = new THREE.PerspectiveCamera(44, w / h, 0.1, 120);
    camera.position.set(5.2, 4.4, 5.6);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(w, h);
    renderer.shadowMap.enabled = true;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const bank = createMaterialBank(renderer.capabilities.getMaxAnisotropy());
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.target.set(0, 1.3, 0);
    controls.maxPolarAngle = Math.PI / 2 - 0.04;
    controls.minDistance = 2.5;
    controls.maxDistance = 13;

    scene.add(new THREE.HemisphereLight('#ffffff', '#94A3B8', 0.9));
    const sun = new THREE.DirectionalLight('#fff8eb', 1.15);
    sun.position.set(7, 11, 8);
    sun.castShadow = true;
    scene.add(sun);

    const lawn = new THREE.Mesh(
      new THREE.BoxGeometry(10, 0.2, 10),
      new THREE.MeshStandardMaterial({ color: '#69C658', roughness: 0.9 }),
    );
    lawn.position.set(0, 0.1, 0);
    scene.add(lawn);

    const pad = new THREE.Mesh(
      new THREE.BoxGeometry(4.8, 0.4, 4.8),
      new THREE.MeshStandardMaterial({ color: '#DCE3EC', roughness: 0.85 }),
    );
    pad.position.set(0, 0.2, 0);
    pad.receiveShadow = true;
    scene.add(pad);
    padMeshRef.current = pad;

    const grid = new THREE.GridHelper(4.6, 18, '#94A3B8', '#CBD5E1');
    grid.position.set(0, 0.405, 0);
    scene.add(grid);

    const slotsGroup = new THREE.Group();
    scene.add(slotsGroup);

    const linksGroup = new THREE.Group();
    scene.add(linksGroup);

    slotMeshesRef.current.clear();
    slots.forEach((slot) => {
      const mesh = createElementMesh3D(
        slot.shapeId,
        slot.materialId,
        bank,
        undefined,
        slot.scale,
      );
      mesh.position.set(slot.position[0], slot.position[1], slot.position[2]);
      mesh.rotation.y = THREE.MathUtils.degToRad(slot.yawDeg);
      mesh.userData.slotId = slot.id;
      slotsGroup.add(mesh);
      slotMeshesRef.current.set(slot.id, mesh);

      if (slot.id === selectedSlotId) {
        const def = ELEMENT_MAP[slot.shapeId];
        const sc = slot.scale ?? [1, 1, 1];
        const wire = new THREE.LineSegments(
          new THREE.EdgesGeometry(
            new THREE.BoxGeometry(
              def.size[0] * sc[0] + 0.08,
              def.size[1] * sc[1] + 0.08,
              def.size[2] * sc[2] + 0.08,
            ),
          ),
          new THREE.LineBasicMaterial({ color: '#22D3EE' }),
        );
        wire.position.copy(mesh.position);
        wire.rotation.y = mesh.rotation.y;
        slotsGroup.add(wire);
      }
    });

    // Visual magnetic link lines between adjacent draft elements
    for (let i = 0; i < slots.length; i++) {
      for (let j = i + 1; j < slots.length; j++) {
        const pa = new THREE.Vector3(...slots[i].position);
        const pb = new THREE.Vector3(...slots[j].position);
        if (pa.distanceTo(pb) <= 1.65) {
          const lineGeo = new THREE.BufferGeometry().setFromPoints([pa, pb]);
          const lineMat = new THREE.LineBasicMaterial({
            color: '#38BDF8',
            transparent: true,
            opacity: 0.45,
          });
          linksGroup.add(new THREE.Line(lineGeo, lineMat));
        }
      }
    }

    let pointerDownPt = { x: 0, y: 0 };
    const onPointerDown = (e: PointerEvent) => {
      pointerDownPt = { x: e.clientX, y: e.clientY };
    };
    const onPointerUp = (e: PointerEvent) => {
      const moved = Math.hypot(
        e.clientX - pointerDownPt.x,
        e.clientY - pointerDownPt.y,
      );
      if (moved < 6) {
        clickHandlerRef.current(e.clientX, e.clientY);
      }
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    let rafId = 0;
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    const ro = new ResizeObserver(() => {
      if (!container) return;
      const cw = container.clientWidth || 560;
      const ch = container.clientHeight || 400;
      camera.aspect = cw / ch;
      camera.updateProjectionMatrix();
      renderer.setSize(cw, ch);
    });
    ro.observe(container);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      controls.dispose();
      bank.dispose();
      renderer.dispose();
    };
  }, [slots, selectedSlotId]);

  const updateSelected = (updater: (s: BlueprintSlot) => BlueprintSlot) => {
    if (!selectedSlotId) return;
    setSlots((prev) => prev.map((s) => (s.id === selectedSlotId ? updater(s) : s)));
  };

  const handleLoadTemplate = (templateId: string) => {
    const custom = team.customBlueprints?.find((b) => b.id === templateId);
    const built = BLUEPRINT_TEMPLATES.find((b) => b.id === templateId);
    const src = custom ?? built;
    if (!src) return;
    if (custom) {
      setEditingId(custom.id);
      setName(custom.name);
      setFloors(custom.floors);
      setFootprint(custom.footprint);
    } else {
      setEditingId(undefined);
      setName(src.id === 'free' ? 'Новый проект' : `${src.name} (свой)`);
    }
    const cloned = src.slots.map((s, idx) => ({
      ...s,
      id: `ed-${Date.now().toString(36)}-${idx}`,
      position: [...s.position] as [number, number, number],
      ...(s.scale ? { scale: [...s.scale] as [number, number, number] } : {}),
    }));
    setSlots(cloned);
    setSelectedSlotId(cloned[0]?.id ?? null);
    setStatusMsg(`Загружена основа: ${src.name}`);
  };

  const handleSave = async (andActivate = false) => {
    setErrorMsg('');
    setStatusMsg('');
    if (slots.length === 0) {
      setErrorMsg('Добавьте хотя бы один элемент в чертёж.');
      return;
    }
    setBusy(true);
    try {
      const savedId = await onSaveCustomBlueprint(team.id, {
        id: editingId,
        name,
        floors,
        footprint,
        slots,
      });
      setEditingId(savedId);
      if (andActivate && isCaptain) {
        await onActivateBlueprint(team.id, savedId);
        setStatusMsg('Чертёж сохранён и установлен на площадку!');
      } else {
        setStatusMsg('Чертёж сохранён в библиотеке команды!');
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Не удалось сохранить чертёж.',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4">
      <div className="bg-[#FAF5EB] border-4 border-white rounded-3xl max-w-6xl w-full max-h-[95vh] overflow-hidden shadow-2xl flex flex-col">
        {/* Top bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-[#EDE2CE] border-b-2 border-[#D9C7A8]">
          <div className="min-w-0">
            <h2 className="font-display font-black text-base text-[#2E1065]">
              Конструктор 3D-чертежа команды «{team.name}»
            </h2>
            <p className="text-[11px] text-slate-600">
              Клик по площадке или грани блока устанавливает элемент · Перетаскивайте камеру для обзора
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              disabled={busy}
              onClick={() => void handleSave(false)}
              className="px-3 py-2 rounded-xl bg-[#7548E8] hover:bg-[#6134D4] text-white font-extrabold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              Сохранить
            </button>
            {isCaptain ? (
              <button
                disabled={busy}
                onClick={() => void handleSave(true)}
                className="px-3 py-2 rounded-xl bg-[#B7F542] hover:bg-[#a6ea2c] text-[#2E1065] font-display font-black text-xs shadow-[0_3px_0_#7EB81B] flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Check className="w-3.5 h-3.5" />
                Использовать в строительстве
              </button>
            ) : (
              <span className="px-2.5 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold flex items-center gap-1">
                <Crown className="w-3 h-3" />
                Активирует капитан
              </span>
            )}
            <button
              onClick={onClose}
              className="p-2 rounded-xl bg-white hover:bg-rose-50 text-slate-700 border border-slate-200 cursor-pointer"
              aria-label="Закрыть конструктор чертежа"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {(errorMsg || statusMsg) && (
          <div
            className={`px-4 py-1.5 text-xs font-bold border-b ${
              errorMsg
                ? 'bg-rose-50 text-rose-700 border-rose-200'
                : 'bg-emerald-50 text-emerald-700 border-emerald-200'
            }`}
          >
            {errorMsg || statusMsg}
          </div>
        )}

        {/* Main 3-Column Studio */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 p-3 overflow-y-auto flex-1">
          {/* Left: Metadata & Brush Catalog */}
          <div className="lg:col-span-3 flex flex-col gap-2.5">
            <div className="bg-white rounded-2xl border border-[#E2D4BC] p-3 space-y-2">
              <label className="block text-[11px] font-black text-slate-600 uppercase">
                Название проекта
              </label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={40}
                className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-800"
                placeholder="Мой дом мечты"
              />
              <div className="grid grid-cols-2 gap-1.5">
                <div>
                  <label className="text-[10px] font-bold text-slate-500">
                    Этажи
                  </label>
                  <select
                    value={floors}
                    onChange={(e) => setFloors(Number(e.target.value))}
                    className="w-full px-2 py-1 rounded-lg border border-slate-300 text-xs font-bold"
                  >
                    <option value={1}>1 этаж</option>
                    <option value={2}>2 этажа</option>
                    <option value={3}>3 этажа</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-500">
                    Габарит
                  </label>
                  <input
                    value={footprint}
                    onChange={(e) => setFootprint(e.target.value)}
                    className="w-full px-2 py-1 rounded-lg border border-slate-300 text-xs font-bold"
                  />
                </div>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-[#E2D4BC] p-3 space-y-2 flex-1">
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  onClick={() => setPlaceMode('place')}
                  className={`py-1.5 rounded-xl text-xs font-extrabold cursor-pointer flex items-center justify-center gap-1 ${
                    placeMode === 'place'
                      ? 'bg-[#7548E8] text-white'
                      : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5" />
                  Добавить
                </button>
                <button
                  onClick={() => setPlaceMode('select')}
                  className={`py-1.5 rounded-xl text-xs font-extrabold cursor-pointer ${
                    placeMode === 'select'
                      ? 'bg-cyan-600 text-white'
                      : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  Выбор блока
                </button>
              </div>

              <div>
                <div className="text-[10px] font-black text-slate-500 uppercase mb-1">
                  Этап сборки
                </div>
                <select
                  value={brushStage}
                  onChange={(e) => setBrushStage(Number(e.target.value))}
                  className="w-full px-2 py-1.5 rounded-xl border border-slate-300 text-xs font-bold"
                >
                  {[1, 2, 3, 4].map((st) => (
                    <option key={st} value={st}>
                      {STAGE_TITLES[st] ?? `Этап ${st}`}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <div className="text-[10px] font-black text-slate-500 uppercase mb-1">
                  Материал
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {MATERIALS_3D.map((m) => (
                    <button
                      key={m.id}
                      onClick={() => setBrushMaterial(m.id)}
                      className={`px-1.5 py-1 rounded-lg text-[10px] font-bold border cursor-pointer truncate ${
                        brushMaterial === m.id
                          ? 'border-[#7548E8] bg-violet-50 text-[#2E1065]'
                          : 'border-slate-200 bg-white text-slate-600'
                      }`}
                    >
                      <span
                        className="inline-block w-2 h-2 rounded-full mr-1"
                        style={{ backgroundColor: m.colorPrimary }}
                      />
                      {m.name}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-[10px] font-black text-slate-500 uppercase mb-1">
                  Элемент ({BUILDING_ELEMENTS.length})
                </div>
                <div className="grid grid-cols-2 gap-1 max-h-40 overflow-y-auto pr-0.5">
                  {BUILDING_ELEMENTS.map((item) => (
                    <button
                      key={item.id}
                      onClick={() => {
                        setBrushShape(item.id);
                        setBrushMaterial(item.defaultMaterial);
                        setPlaceMode('place');
                      }}
                      className={`px-2 py-1.5 rounded-xl text-[11px] font-bold text-left border cursor-pointer truncate ${
                        brushShape === item.id
                          ? 'bg-[#7548E8] text-white border-[#542DC2]'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {item.name}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Center: 3D Scene */}
          <div className="lg:col-span-5 flex flex-col gap-2">
            <div className="relative rounded-2xl overflow-hidden border-2 border-[#C7DDF0] bg-[#DAEFFF] h-[320px] lg:h-[430px]">
              <div ref={mountRef} className="w-full h-full" />
              <div className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-xl bg-white/90 text-[11px] font-extrabold text-[#2E1065] shadow">
                Элементов: {slots.length}/60 ·{' '}
                {placeMode === 'place'
                  ? `Клик = поставить «${ELEMENT_MAP[brushShape].name}»`
                  : 'Клик = выбрать элемент'}
              </div>
              <button
                onClick={() => {
                  setSlots([]);
                  setSelectedSlotId(null);
                  setEditingId(undefined);
                }}
                className="absolute bottom-2.5 right-2.5 px-2.5 py-1.5 rounded-xl bg-white/95 hover:bg-rose-50 text-rose-700 text-[11px] font-bold border border-rose-200 shadow cursor-pointer"
              >
                Очистить поле
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-black text-slate-600 mr-1">
                Основа:
              </span>
              {BLUEPRINT_TEMPLATES.map((bp) => (
                <button
                  key={bp.id}
                  onClick={() => handleLoadTemplate(bp.id)}
                  className="px-2.5 py-1 rounded-xl bg-white hover:bg-violet-50 border border-slate-200 text-[11px] font-bold text-slate-700 cursor-pointer"
                >
                  {bp.name}
                </button>
              ))}
            </div>
          </div>

          {/* Right: Inspector / Library / Team Chat */}
          <div className="lg:col-span-4 bg-white rounded-2xl border border-[#E2D4BC] flex flex-col overflow-hidden">
            <div className="grid grid-cols-3 border-b border-slate-200 bg-slate-50">
              <button
                onClick={() => setRightTab('inspector')}
                className={`py-2 text-[11px] font-black cursor-pointer ${
                  rightTab === 'inspector'
                    ? 'bg-white text-[#7548E8] border-b-2 border-[#7548E8]'
                    : 'text-slate-600'
                }`}
              >
                <Layers className="w-3.5 h-3.5 inline mr-1" />
                Деталь
              </button>
              <button
                onClick={() => setRightTab('library')}
                className={`py-2 text-[11px] font-black cursor-pointer ${
                  rightTab === 'library'
                    ? 'bg-white text-[#7548E8] border-b-2 border-[#7548E8]'
                    : 'text-slate-600'
                }`}
              >
                <FolderOpen className="w-3.5 h-3.5 inline mr-1" />
                Свои ({team.customBlueprints?.length ?? 0})
              </button>
              <button
                onClick={() => setRightTab('chat')}
                className={`py-2 text-[11px] font-black cursor-pointer ${
                  rightTab === 'chat'
                    ? 'bg-white text-[#7548E8] border-b-2 border-[#7548E8]'
                    : 'text-slate-600'
                }`}
              >
                <MessageCircle className="w-3.5 h-3.5 inline mr-1" />
                Чат ({teamChat.length})
              </button>
            </div>

            {rightTab === 'inspector' && (
              <div className="p-3 space-y-3 overflow-y-auto flex-1">
                {selectedSlot ? (
                  <>
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="text-xs font-black text-[#2E1065]">
                          {ELEMENT_MAP[selectedSlot.shapeId].name}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {STAGE_TITLES[selectedSlot.stage] ?? `Этап ${selectedSlot.stage}`}
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => {
                            const copy: BlueprintSlot = {
                              ...selectedSlot,
                              id: `cbp-${Date.now().toString(36)}`,
                              position: [
                                Math.min(2.1, selectedSlot.position[0] + 0.5),
                                selectedSlot.position[1],
                                selectedSlot.position[2],
                              ],
                            };
                            setSlots((prev) => [...prev, copy]);
                            setSelectedSlotId(copy.id);
                          }}
                          className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                          title="Дублировать элемент"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => {
                            setSlots((prev) => {
                              const next = prev.filter((s) => s.id !== selectedSlot.id);
                              setSelectedSlotId(next[0]?.id ?? null);
                              return next;
                            });
                          }}
                          className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 cursor-pointer"
                          title="Удалить элемент"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div>
                      <div className="text-[10px] font-black text-slate-500 uppercase mb-1">
                        Координаты (X / Y / Z)
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(['X', 'Y', 'Z'] as const).map((axis, idx) => (
                          <div
                            key={axis}
                            className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-xl px-1.5 py-1"
                          >
                            <button
                              onClick={() =>
                                updateSelected((s) => {
                                  const pos = [...s.position] as [number, number, number];
                                  pos[idx] = Math.round((pos[idx] - 0.25) * 100) / 100;
                                  if (idx === 1) pos[idx] = Math.max(0.5, pos[idx]);
                                  return { ...s, position: pos };
                                })
                              }
                              className="px-1.5 font-black text-slate-700 hover:text-[#7548E8] cursor-pointer"
                            >
                              -
                            </button>
                            <span className="text-[11px] font-bold">
                              {axis}:{selectedSlot.position[idx].toFixed(2)}
                            </span>
                            <button
                              onClick={() =>
                                updateSelected((s) => {
                                  const pos = [...s.position] as [number, number, number];
                                  pos[idx] = Math.round((pos[idx] + 0.25) * 100) / 100;
                                  return { ...s, position: pos };
                                })
                              }
                              className="px-1.5 font-black text-slate-700 hover:text-[#7548E8] cursor-pointer"
                            >
                              +
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        onClick={() =>
                          updateSelected((s) => ({
                            ...s,
                            yawDeg: (s.yawDeg + 45) % 360,
                          }))
                        }
                        className="px-2.5 py-1.5 rounded-xl bg-violet-50 hover:bg-violet-100 text-[#2E1065] text-xs font-extrabold flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                        Поворот ({selectedSlot.yawDeg}°)
                      </button>
                      <select
                        value={selectedSlot.stage}
                        onChange={(e) => {
                          const st = Number(e.target.value);
                          updateSelected((s) => ({
                            ...s,
                            stage: st,
                            isFoundation: st === 1,
                          }));
                        }}
                        className="px-2 py-1.5 rounded-xl border border-slate-300 text-xs font-bold"
                      >
                        {[1, 2, 3, 4].map((st) => (
                          <option key={st} value={st}>
                            Этап {st}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <div className="text-[10px] font-black text-slate-500 uppercase mb-1">
                        Размер элемента (масштаб)
                      </div>
                      <div className="space-y-1">
                        {(['Ширина X', 'Высота Y', 'Глубина Z'] as const).map(
                          (lbl, idx) => {
                            const curScale = selectedSlot.scale?.[idx] ?? 1;
                            return (
                              <div key={lbl} className="flex items-center gap-2 text-[11px]">
                                <span className="w-20 font-bold text-slate-600">{lbl}</span>
                                <input
                                  type="range"
                                  min={0.6}
                                  max={1.8}
                                  step={0.1}
                                  value={curScale}
                                  onChange={(e) => {
                                    const val = Number(e.target.value);
                                    updateSelected((s) => {
                                      const sc = [...(s.scale ?? [1, 1, 1])] as [
                                        number,
                                        number,
                                        number,
                                      ];
                                      sc[idx] = val;
                                      return { ...s, scale: sc };
                                    });
                                  }}
                                  className="flex-1 accent-[#7548E8]"
                                />
                                <span className="w-9 text-right font-black text-[#2E1065]">
                                  {curScale.toFixed(1)}×
                                </span>
                              </div>
                            );
                          },
                        )}
                      </div>
                    </div>

                    <div>
                      <div className="text-[10px] font-black text-slate-500 uppercase mb-1">
                        Материал детали
                      </div>
                      <div className="grid grid-cols-3 gap-1">
                        {MATERIALS_3D.map((m) => (
                          <button
                            key={m.id}
                            onClick={() =>
                              updateSelected((s) => ({ ...s, materialId: m.id }))
                            }
                            className={`px-1.5 py-1 rounded-lg text-[10px] font-bold border cursor-pointer truncate ${
                              selectedSlot.materialId === m.id
                                ? 'border-[#7548E8] bg-violet-50 text-[#2E1065]'
                                : 'border-slate-200 bg-white text-slate-600'
                            }`}
                          >
                            {m.name}
                          </button>
                        ))}
                      </div>
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-slate-500 text-center py-6">
                    Выберите элемент на 3D-сцене или в списке ниже.
                  </p>
                )}

                <div className="border-t border-slate-200 pt-2">
                  <div className="text-[10px] font-black text-slate-500 uppercase mb-1">
                    Элементы в чертеже ({slots.length})
                  </div>
                  <div className="max-h-32 overflow-y-auto space-y-1">
                    {slots.map((s, i) => (
                      <button
                        key={s.id}
                        onClick={() => setSelectedSlotId(s.id)}
                        className={`w-full flex items-center justify-between px-2 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                          s.id === selectedSlotId
                            ? 'bg-cyan-50 text-cyan-900 border border-cyan-300'
                            : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <span className="truncate">
                          {i + 1}. {ELEMENT_MAP[s.shapeId]?.name}
                        </span>
                        <span className="text-[10px] text-slate-500">
                          Эт.{s.stage}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {rightTab === 'library' && (
              <div className="p-3 space-y-2 overflow-y-auto flex-1">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-black text-[#2E1065]">
                    Сохранённые чертежи команды
                  </h4>
                  <button
                    onClick={() => {
                      setEditingId(undefined);
                      setName(`Проект #${(team.customBlueprints?.length ?? 0) + 1}`);
                      setSlots([]);
                      setSelectedSlotId(null);
                      setRightTab('inspector');
                    }}
                    className="px-2 py-1 rounded-lg bg-[#7548E8] text-white text-[11px] font-bold cursor-pointer"
                  >
                    + Новый
                  </button>
                </div>

                {(team.customBlueprints?.length ?? 0) === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">
                    Команда ещё не сохраняла авторских чертежей. Нажмите «Сохранить» сверху!
                  </p>
                ) : (
                  team.customBlueprints?.map((cbp) => {
                    const isUsed = team.blueprintId === cbp.id;
                    const canDelete = isCaptain || cbp.createdBy === player.id;
                    return (
                      <div
                        key={cbp.id}
                        className={`p-2.5 rounded-xl border space-y-2 ${
                          isUsed
                            ? 'bg-emerald-50 border-emerald-300'
                            : 'bg-slate-50 border-slate-200'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="text-xs font-black text-[#2E1065]">
                              {cbp.name}
                            </div>
                            <div className="text-[10px] text-slate-600">
                              Автор: {cbp.createdByName} · {cbp.slots.length} деталей ·{' '}
                              {cbp.floors} эт.
                            </div>
                          </div>
                          {isUsed && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[9px] font-black">
                              В работе
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            onClick={() => {
                              handleLoadTemplate(cbp.id);
                              setRightTab('inspector');
                            }}
                            className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-[11px] font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                          >
                            Редактировать
                          </button>
                          {isCaptain && !isUsed && (
                            <button
                              onClick={() => void onActivateBlueprint(team.id, cbp.id)}
                              className="px-2.5 py-1 rounded-lg bg-[#B7F542] text-[#2E1065] text-[11px] font-black cursor-pointer"
                            >
                              На стройку
                            </button>
                          )}
                          {canDelete && (
                            <button
                              onClick={() =>
                                void onDeleteCustomBlueprint(team.id, cbp.id)
                              }
                              className="px-2 py-1 rounded-lg bg-rose-50 text-rose-700 text-[11px] font-bold cursor-pointer"
                            >
                              Удалить
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {rightTab === 'chat' && (
              <div className="p-3 flex flex-col flex-1 overflow-hidden">
                <div className="text-[11px] font-bold text-slate-600 mb-2">
                  Обсудите планировку дома с командой прямо во время проектирования:
                </div>
                <div className="flex-1 overflow-y-auto space-y-1.5 pr-1 max-h-72 mb-2">
                  {teamChat.length === 0 ? (
                    <p className="text-xs text-slate-400 text-center py-4">
                      Сообщений пока нет — предложите идею чертежа!
                    </p>
                  ) : (
                    teamChat.map((m) => (
                      <div
                        key={m.id}
                        className="px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs"
                      >
                        <span
                          className="font-black mr-1.5"
                          style={{ color: m.playerColor }}
                        >
                          {m.playerName}:
                        </span>
                        <span className="text-slate-800">{m.text}</span>
                      </div>
                    ))
                  )}
                </div>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const trimmed = chatText.trim();
                    if (!trimmed) return;
                    setChatText('');
                    await onSendChat('team', trimmed, team.id);
                  }}
                  className="flex gap-1.5"
                >
                  <input
                    value={chatText}
                    onChange={(e) => setChatText(e.target.value)}
                    placeholder="Обсудить чертёж..."
                    className="flex-1 px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs"
                  />
                  <button
                    type="submit"
                    className="px-3 py-1.5 rounded-xl bg-[#7548E8] text-white cursor-pointer"
                    aria-label="Отправить сообщение в чат команды"
                  >
                    <Send className="w-3.5 h-3.5" />
                  </button>
                </form>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
