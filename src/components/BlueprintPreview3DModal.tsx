import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  CheckCircle2,
  Crown,
  Eye,
  Layers,
  Package,
  Pencil,
  RotateCcw,
  X,
} from 'lucide-react';
import {
  getBlueprintRequiredMaterials,
  STAGE_TITLES,
} from '../../shared/blueprints.ts';
import { ELEMENT_MAP, MATERIAL_3D_MAP } from '../../shared/catalog.ts';
import type {
  BlueprintDef,
  MaterialStockKey,
  TeamData,
} from '../../shared/types.ts';
import { createElementMesh3D, createMaterialBank } from '../utils/blocks3d.ts';

interface BlueprintPreview3DModalProps {
  blueprint: BlueprintDef;
  team: TeamData;
  isCaptain: boolean;
  filledSlotIds: Set<string>;
  onSelectForBuild?: (blueprintId: string) => void | Promise<void>;
  onEditCustom?: () => void;
  onClose: () => void;
}

export const BlueprintPreview3DModal: React.FC<BlueprintPreview3DModalProps> = ({
  blueprint,
  team,
  isCaptain,
  filledSlotIds,
  onSelectForBuild,
  onEditCustom,
  onClose,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [stageFilter, setStageFilter] = useState<number | 'all'>('all');
  const [autoSpin, setAutoSpin] = useState(true);
  const [applying, setApplying] = useState(false);

  const reqMaterials = useMemo(
    () => getBlueprintRequiredMaterials(blueprint.slots),
    [blueprint.slots],
  );

  const stagesPresent = useMemo(() => {
    const s = new Set<number>();
    blueprint.slots.forEach((slot) => s.add(slot.stage));
    return Array.from(s).sort((a, b) => a - b);
  }, [blueprint.slots]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#DDF1FF');

    const width = container.clientWidth || 560;
    const height = container.clientHeight || 360;
    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 120);
    camera.position.set(5.4, 4.4, 5.8);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const bank = createMaterialBank(renderer.capabilities.getMaxAnisotropy());
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.target.set(0, 1.5, 0);
    controls.minDistance = 2.6;
    controls.maxDistance = 14;
    controls.maxPolarAngle = Math.PI / 2 - 0.05;
    controls.autoRotate = autoSpin;
    controls.autoRotateSpeed = 1.1;

    const hemi = new THREE.HemisphereLight('#ffffff', '#8CA8C8', 0.9);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight('#fff8eb', 1.15);
    sun.position.set(7, 12, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    scene.add(sun);

    const lawn = new THREE.Mesh(
      new THREE.BoxGeometry(10, 0.2, 10),
      new THREE.MeshStandardMaterial({ color: '#69C658', roughness: 0.92 }),
    );
    lawn.position.set(0, 0.1, 0);
    lawn.receiveShadow = true;
    scene.add(lawn);

    const pad = new THREE.Mesh(
      new THREE.BoxGeometry(4.8, 0.4, 4.8),
      new THREE.MeshStandardMaterial({ color: '#DCE3EC', roughness: 0.85 }),
    );
    pad.position.set(0, 0.2, 0);
    pad.receiveShadow = true;
    scene.add(pad);

    const grid = new THREE.GridHelper(4.6, 10, '#94A3B8', '#CBD5E1');
    grid.position.set(0, 0.405, 0);
    scene.add(grid);

    const houseGroup = new THREE.Group();
    let maxY = 1.6;
    for (const slot of blueprint.slots) {
      const def = ELEMENT_MAP[slot.shapeId];
      if (!def) continue;
      const isHighlighted =
        stageFilter === 'all' || slot.stage === stageFilter;
      const isBuilt = filledSlotIds.has(slot.id);

      const mesh = createElementMesh3D(
        slot.shapeId,
        slot.materialId,
        bank,
        undefined,
        slot.scale,
      );
      mesh.position.set(slot.position[0], slot.position[1], slot.position[2]);
      mesh.rotation.y = THREE.MathUtils.degToRad(slot.yawDeg);

      if (!isHighlighted || isBuilt) {
        const sc = slot.scale ?? [1, 1, 1];
        const edgeMat = new THREE.LineBasicMaterial({
          color: isBuilt ? '#22C55E' : '#94A3B8',
          transparent: true,
          opacity: isBuilt ? 0.92 : 0.35,
        });
        const wire = new THREE.LineSegments(
          new THREE.EdgesGeometry(
            new THREE.BoxGeometry(
              def.size[0] * sc[0] + 0.04,
              def.size[1] * sc[1] + 0.04,
              def.size[2] * sc[2] + 0.04,
            ),
          ),
          edgeMat,
        );
        wire.position.copy(mesh.position);
        wire.rotation.y = mesh.rotation.y;
        houseGroup.add(wire);
      }

      if (!isHighlighted) {
        mesh.traverse((obj) => {
          const m = obj as THREE.Mesh;
          if (!m.isMesh) return;
          const orig = m.material;
          const cloneMat = (Array.isArray(orig) ? orig[0] : orig)?.clone();
          if (cloneMat && 'transparent' in cloneMat) {
            (cloneMat as THREE.MeshStandardMaterial).transparent = true;
            (cloneMat as THREE.MeshStandardMaterial).opacity = 0.2;
            m.material = cloneMat;
          }
        });
      }

      maxY = Math.max(maxY, slot.position[1] + def.size[1] * (slot.scale?.[1] ?? 1));
      houseGroup.add(mesh);
    }
    scene.add(houseGroup);
    controls.target.set(0, Math.max(1.1, maxY * 0.45), 0);
    controls.update();

    let rafId = 0;
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    const ro = new ResizeObserver(() => {
      if (!container) return;
      const w = container.clientWidth || 560;
      const h = container.clientHeight || 360;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    ro.observe(container);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      controls.dispose();
      bank.dispose();
      renderer.dispose();
    };
  }, [blueprint, stageFilter, filledSlotIds, autoSpin]);

  const isActive = team.blueprintId === blueprint.id;

  // Group counts per shapeId to compare directly against team.materials stock
  const stockByShape = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of reqMaterials) {
      map.set(r.shapeId, (map.get(r.shapeId) ?? 0) + r.count);
    }
    return Array.from(map.entries()).map(([shapeId, count]) => ({
      shapeId,
      name: ELEMENT_MAP[shapeId as keyof typeof ELEMENT_MAP]?.name ?? shapeId,
      count,
    }));
  }, [reqMaterials]);

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5">
      <div className="bg-[#FAF5EB] border-4 border-white rounded-3xl max-w-4xl w-full max-h-[92vh] overflow-hidden shadow-2xl flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 bg-[#EDE2CE] border-b-2 border-[#D9C7A8]">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="font-display font-black text-base sm:text-lg text-[#2E1065] truncate">
                Чертёж: {blueprint.name}
              </h2>
              <span className="px-2 py-0.5 rounded-lg bg-[#7548E8]/15 text-[#7548E8] text-[10px] font-black">
                {blueprint.difficulty}
              </span>
              {isActive && (
                <span className="px-2 py-0.5 rounded-lg bg-emerald-600 text-white text-[10px] font-black uppercase">
                  Активен на участке
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600 truncate">
              {blueprint.description} · {blueprint.slots.length} элементов
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl bg-white hover:bg-rose-50 text-slate-700 border border-slate-200 cursor-pointer"
            aria-label="Закрыть просмотр чертежа"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 p-4 overflow-y-auto">
          {/* 3D Viewport */}
          <div className="lg:col-span-7 flex flex-col gap-2">
            <div className="relative rounded-2xl overflow-hidden border-2 border-[#C7DDF0] bg-[#DDF1FF] h-[280px] sm:h-[360px]">
              <div ref={mountRef} className="w-full h-full" />
              <div className="absolute top-2.5 left-2.5 bg-white/90 backdrop-blur px-2.5 py-1 rounded-xl text-[11px] font-bold text-slate-700 flex items-center gap-1.5 shadow">
                <Eye className="w-3.5 h-3.5 text-[#7548E8]" />
                Вращайте мышью / пальцем · колёсико = зум
              </div>
              <button
                onClick={() => setAutoSpin((v) => !v)}
                className={`absolute bottom-2.5 right-2.5 px-2.5 py-1.5 rounded-xl text-[11px] font-bold border shadow cursor-pointer flex items-center gap-1 ${
                  autoSpin
                    ? 'bg-[#7548E8] text-white border-[#542DC2]'
                    : 'bg-white/95 text-slate-700 border-slate-300'
                }`}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {autoSpin ? 'Автоповорот вкл.' : 'Автоповорот выкл.'}
              </button>
            </div>

            {/* Stage Highlight Tabs */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                onClick={() => setStageFilter('all')}
                className={`px-2.5 py-1.5 rounded-xl text-xs font-extrabold cursor-pointer transition ${
                  stageFilter === 'all'
                    ? 'bg-[#7548E8] text-white'
                    : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
                }`}
              >
                <Layers className="w-3.5 h-3.5 inline mr-1" />
                Весь дом ({blueprint.slots.length})
              </button>
              {stagesPresent.map((st) => {
                const cnt = blueprint.slots.filter((s) => s.stage === st).length;
                return (
                  <button
                    key={st}
                    onClick={() => setStageFilter(st)}
                    className={`px-2.5 py-1.5 rounded-xl text-xs font-extrabold cursor-pointer transition ${
                      stageFilter === st
                        ? 'bg-[#7548E8] text-white'
                        : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {STAGE_TITLES[st] ?? `Этап ${st}`} ({cnt})
                  </button>
                );
              })}
            </div>
          </div>

          {/* Materials & Stage Checklist */}
          <div className="lg:col-span-5 flex flex-col gap-3">
            <div className="bg-white rounded-2xl border border-[#E2D4BC] p-3">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-xs font-black uppercase tracking-wide text-[#2E1065] flex items-center gap-1.5">
                  <Package className="w-4 h-4 text-[#7548E8]" />
                  Требуемые элементы и материалы
                </h3>
                <span className="text-[11px] font-bold text-emerald-700">
                  Собрано: {filledSlotIds.size}/{blueprint.slots.length}
                </span>
              </div>

              {stockByShape.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Свободный проект: используйте любые элементы со склада команды.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                  {stockByShape.map((item) => {
                    const inStock = team.materials[item.shapeId as MaterialStockKey] ?? 0;
                    const enough = inStock >= item.count;
                    const matNames = Array.from(
                      new Set(
                        reqMaterials
                          .filter((r) => r.shapeId === item.shapeId)
                          .map((r) => MATERIAL_3D_MAP[r.materialId]?.name ?? r.materialId),
                      ),
                    ).join(', ');
                    return (
                      <div
                        key={item.shapeId}
                        className="flex items-center justify-between text-xs px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-100 gap-2"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-slate-800 truncate">
                            {item.name}
                          </div>
                          <div className="text-[10px] text-slate-500 truncate">
                            {matNames}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-slate-600">
                            Надо: <b>{item.count}</b>
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-lg text-[11px] font-black ${
                              enough
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            Склад: {inStock}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Stage Breakdown */}
            <div className="bg-white rounded-2xl border border-[#E2D4BC] p-3 flex-1">
              <h3 className="text-xs font-black uppercase tracking-wide text-[#2E1065] mb-2">
                Последовательность сборки (этап за этапом)
              </h3>
              <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                {stagesPresent.map((st) => {
                  const stageSlots = blueprint.slots.filter((s) => s.stage === st);
                  const builtInStage = stageSlots.filter((s) =>
                    filledSlotIds.has(s.id),
                  ).length;
                  const done = builtInStage >= stageSlots.length && stageSlots.length > 0;
                  return (
                    <div
                      key={st}
                      className={`flex items-center justify-between text-xs px-2.5 py-2 rounded-xl border ${
                        done
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                          : 'bg-slate-50 border-slate-200 text-slate-700'
                      }`}
                    >
                      <span className="font-bold flex items-center gap-1.5">
                        {done && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />}
                        {STAGE_TITLES[st] ?? `Этап ${st}`}
                      </span>
                      <span className="font-black">
                        {builtInStage}/{stageSlots.length}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Actions */}
            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              {onEditCustom && (
                <button
                  onClick={onEditCustom}
                  className="px-3.5 py-2.5 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 font-extrabold text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  Редактировать в 3D
                </button>
              )}

              {onSelectForBuild && !isActive && (
                isCaptain ? (
                  <button
                    disabled={applying}
                    onClick={async () => {
                      setApplying(true);
                      try {
                        await onSelectForBuild(blueprint.id);
                        onClose();
                      } finally {
                        setApplying(false);
                      }
                    }}
                    className="px-4 py-2.5 rounded-xl bg-[#B7F542] hover:bg-[#a6ea2c] text-[#2E1065] font-display font-black text-xs shadow-[0_3px_0_#7EB81B] cursor-pointer disabled:opacity-60"
                  >
                    {applying ? 'Активация...' : 'Использовать в строительстве'}
                  </button>
                ) : (
                  <div className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold flex items-center gap-1.5">
                    <Crown className="w-3.5 h-3.5 text-amber-600" />
                    Активировать чертёж на стройку может капитан команды
                  </div>
                )
              )}

              <button
                onClick={onClose}
                className="px-4 py-2.5 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold text-xs cursor-pointer"
              >
                Закрыть
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
