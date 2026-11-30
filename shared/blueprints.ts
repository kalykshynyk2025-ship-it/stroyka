import type {
  BlueprintDef,
  BlueprintSlot,
  CustomBlueprint,
  MaterialId,
  ShapeId,
} from './types.ts';

// Concrete pad surface is at y = 0.40 on the 9.0m x 7.0m team plot.
// Slot Y coordinates represent exact resting center heights on top of pad (y=0.40) and lower layers.

export const BLUEPRINT_TEMPLATES: BlueprintDef[] = [
  {
    id: 'cottage',
    name: 'Уютный коттедж',
    description:
      'Классический кирпичный дом с каменным фундаментом, входной дверью, окном, балконом и двускатной крышей с дымоходом.',
    difficulty: 'Базовый · 12 деталей',
    slots: [
      // Stage 1: Foundation (4 heavy rectangular stone blocks)
      {
        id: 'cot-f1',
        stage: 1,
        label: 'Фундамент · Передний левый',
        shapeId: 'rectangle',
        materialId: 'stone',
        position: [-0.72, 0.64, 0.42],
        yawDeg: 0,
        isFoundation: true,
        points: 35,
      },
      {
        id: 'cot-f2',
        stage: 1,
        label: 'Фундамент · Передний правый',
        shapeId: 'rectangle',
        materialId: 'stone',
        position: [0.72, 0.64, 0.42],
        yawDeg: 0,
        isFoundation: true,
        points: 35,
      },
      {
        id: 'cot-f3',
        stage: 1,
        label: 'Фундамент · Задний левый',
        shapeId: 'rectangle',
        materialId: 'stone',
        position: [-0.72, 0.64, -0.42],
        yawDeg: 0,
        isFoundation: true,
        points: 35,
      },
      {
        id: 'cot-f4',
        stage: 1,
        label: 'Фундамент · Задний правый',
        shapeId: 'rectangle',
        materialId: 'stone',
        position: [0.72, 0.64, -0.42],
        yawDeg: 0,
        isFoundation: true,
        points: 35,
      },
      // Stage 2: Ground floor walls, door & window
      {
        id: 'cot-w1',
        stage: 2,
        label: 'Левая несущая стена',
        shapeId: 'wall',
        materialId: 'brick',
        position: [-0.95, 1.405, 0],
        yawDeg: 0,
        isFoundation: false,
        points: 45,
      },
      {
        id: 'cot-w2',
        stage: 2,
        label: 'Правая несущая стена',
        shapeId: 'wall',
        materialId: 'brick',
        position: [0.95, 1.405, 0],
        yawDeg: 0,
        isFoundation: false,
        points: 45,
      },
      {
        id: 'cot-d1',
        stage: 2,
        label: 'Входная дверь',
        shapeId: 'door',
        materialId: 'wood',
        position: [-0.28, 1.35, 0.48],
        yawDeg: 0,
        isFoundation: false,
        points: 45,
      },
      {
        id: 'cot-win1',
        stage: 2,
        label: 'Фасадное окно',
        shapeId: 'window',
        materialId: 'glass',
        position: [0.42, 1.36, 0.48],
        yawDeg: 0,
        isFoundation: false,
        points: 45,
      },
      // Stage 3: Inter-floor slab & balcony
      {
        id: 'cot-s1',
        stage: 3,
        label: 'Межэтажное перекрытие',
        shapeId: 'slab',
        materialId: 'plank',
        position: [0, 2.04, 0],
        yawDeg: 0,
        isFoundation: false,
        points: 55,
      },
      {
        id: 'cot-bal1',
        stage: 3,
        label: 'Балкон 2-го этажа',
        shapeId: 'balcony',
        materialId: 'tin',
        position: [0, 2.33, 0.56],
        yawDeg: 0,
        isFoundation: false,
        points: 50,
      },
      // Stage 4: Roof & Chimney
      {
        id: 'cot-r1',
        stage: 4,
        label: 'Двускатная крыша',
        shapeId: 'roof',
        materialId: 'brick',
        position: [0, 2.51, 0],
        yawDeg: 0,
        isFoundation: false,
        points: 75,
      },
      {
        id: 'cot-ch1',
        stage: 4,
        label: 'Дымоход',
        shapeId: 'chimney',
        materialId: 'brick',
        position: [0.44, 3.0, 0],
        yawDeg: 0,
        isFoundation: false,
        points: 65,
      },
    ],
  },
  {
    id: 'terem_2floor',
    name: 'Двухэтажный терем',
    description:
      'Просторный бревенчато-каменный терем с колоннадой, парадным крыльцом, двумя жилыми ярусами и резным балконом.',
    difficulty: 'Командный · 15 деталей',
    slots: [
      // Stage 1: Heavy stone cube pillars base
      {
        id: 'ter-f1',
        stage: 1,
        label: 'Каменная опора ЮЗ',
        shapeId: 'cube',
        materialId: 'stone',
        position: [-1.25, 0.69, 0.72],
        yawDeg: 0,
        isFoundation: true,
        points: 35,
      },
      {
        id: 'ter-f2',
        stage: 1,
        label: 'Каменная опора ЮВ',
        shapeId: 'cube',
        materialId: 'stone',
        position: [1.25, 0.69, 0.72],
        yawDeg: 0,
        isFoundation: true,
        points: 35,
      },
      {
        id: 'ter-f3',
        stage: 1,
        label: 'Каменная опора СЗ',
        shapeId: 'cube',
        materialId: 'stone',
        position: [-1.25, 0.69, -0.72],
        yawDeg: 0,
        isFoundation: true,
        points: 35,
      },
      {
        id: 'ter-f4',
        stage: 1,
        label: 'Каменная опора СВ',
        shapeId: 'cube',
        materialId: 'stone',
        position: [1.25, 0.69, -0.72],
        yawDeg: 0,
        isFoundation: true,
        points: 35,
      },
      // Stage 2: Columns, log walls & front porch door
      {
        id: 'ter-c1',
        stage: 2,
        label: 'Левая передняя колонна',
        shapeId: 'cylinder',
        materialId: 'stone',
        position: [-1.25, 1.45, 0.72],
        yawDeg: 0,
        isFoundation: false,
        points: 45,
      },
      {
        id: 'ter-c2',
        stage: 2,
        label: 'Правая передняя колонна',
        shapeId: 'cylinder',
        materialId: 'stone',
        position: [1.25, 1.45, 0.72],
        yawDeg: 0,
        isFoundation: false,
        points: 45,
      },
      {
        id: 'ter-log1',
        stage: 2,
        label: 'Задний сруб (нижнее бревно)',
        shapeId: 'round_log',
        materialId: 'log',
        position: [0, 1.17, -0.72],
        yawDeg: 0,
        isFoundation: false,
        points: 45,
      },
      {
        id: 'ter-log2',
        stage: 2,
        label: 'Задний сруб (верхнее бревно)',
        shapeId: 'round_log',
        materialId: 'log',
        position: [0, 1.55, -0.72],
        yawDeg: 0,
        isFoundation: false,
        points: 45,
      },
      {
        id: 'ter-d1',
        stage: 2,
        label: 'Парадная дверь',
        shapeId: 'door',
        materialId: 'wood',
        position: [0, 0.87, 0.72],
        yawDeg: 0,
        isFoundation: false,
        points: 45,
      },
      // Stage 3: Wide wooden slab, beam, second floor windows & balcony
      {
        id: 'ter-sl1',
        stage: 3,
        label: 'Широкое перекрытие 2-го этажа',
        shapeId: 'slab',
        materialId: 'plank',
        position: [0, 2.03, 0],
        yawDeg: 0,
        scale: [1.32, 1, 1.35],
        isFoundation: false,
        points: 55,
      },
      {
        id: 'ter-win1',
        stage: 3,
        label: 'Левое окно терема',
        shapeId: 'window',
        materialId: 'glass',
        position: [-0.56, 2.47, 0.18],
        yawDeg: 0,
        isFoundation: false,
        points: 50,
      },
      {
        id: 'ter-win2',
        stage: 3,
        label: 'Правое окно терема',
        shapeId: 'window',
        materialId: 'glass',
        position: [0.56, 2.47, 0.18],
        yawDeg: 0,
        isFoundation: false,
        points: 50,
      },
      {
        id: 'ter-bal1',
        stage: 3,
        label: 'Балкон терема',
        shapeId: 'balcony',
        materialId: 'tin',
        position: [0, 2.32, 0.78],
        yawDeg: 0,
        isFoundation: false,
        points: 55,
      },
      // Stage 4: Grand Roof & Brick Chimney
      {
        id: 'ter-r1',
        stage: 4,
        label: 'Высокая крыша терема',
        shapeId: 'roof',
        materialId: 'brick',
        position: [0, 3.16, 0],
        yawDeg: 0,
        scale: [1.22, 1.1, 1.15],
        isFoundation: false,
        points: 80,
      },
      {
        id: 'ter-ch1',
        stage: 4,
        label: 'Кирпичный дымоход',
        shapeId: 'chimney',
        materialId: 'brick',
        position: [-0.5, 3.68, 0],
        yawDeg: 0,
        isFoundation: false,
        points: 70,
      },
    ],
  },
  {
    id: 'watchtower',
    name: 'Башня Архитектора',
    description:
      'Высокая стройная башня с каменным постаментом, колоннадой, стальной площадкой, панорамным остеклением и конусным шпилем.',
    difficulty: 'Высотный · 11 деталей',
    slots: [
      // Stage 1: Compact twin foundation slabs
      {
        id: 'tw-f1',
        stage: 1,
        label: 'Постамент (Левый)',
        shapeId: 'rectangle',
        materialId: 'stone',
        position: [-0.48, 0.64, 0],
        yawDeg: 90,
        isFoundation: true,
        points: 35,
      },
      {
        id: 'tw-f2',
        stage: 1,
        label: 'Постамент (Правый)',
        shapeId: 'rectangle',
        materialId: 'stone',
        position: [0.48, 0.64, 0],
        yawDeg: 90,
        isFoundation: true,
        points: 35,
      },
      // Stage 2: Lower tower columns & arched door
      {
        id: 'tw-c1',
        stage: 2,
        label: 'Левая несущая колонна',
        shapeId: 'cylinder',
        materialId: 'stone',
        position: [-0.52, 1.35, 0],
        yawDeg: 0,
        isFoundation: false,
        points: 45,
      },
      {
        id: 'tw-c2',
        stage: 2,
        label: 'Правая несущая колонна',
        shapeId: 'cylinder',
        materialId: 'stone',
        position: [0.52, 1.35, 0],
        yawDeg: 0,
        isFoundation: false,
        points: 45,
      },
      {
        id: 'tw-d1',
        stage: 2,
        label: 'Входная дверь башни',
        shapeId: 'door',
        materialId: 'wood',
        position: [0, 1.35, 0.28],
        yawDeg: 0,
        isFoundation: false,
        points: 45,
      },
      // Stage 3: Steel deck & brick mid-tier
      {
        id: 'tw-ms1',
        stage: 3,
        label: 'Металлическая площадка',
        shapeId: 'metal_sheet',
        materialId: 'metal',
        position: [0, 1.91, 0],
        yawDeg: 0,
        isFoundation: false,
        points: 55,
      },
      {
        id: 'tw-b1',
        stage: 3,
        label: 'Кирпичный ярус (Лево)',
        shapeId: 'brick_block',
        materialId: 'brick',
        position: [-0.42, 2.2, 0],
        yawDeg: 0,
        isFoundation: false,
        points: 50,
      },
      {
        id: 'tw-b2',
        stage: 3,
        label: 'Кирпичный ярус (Право)',
        shapeId: 'brick_block',
        materialId: 'brick',
        position: [0.42, 2.2, 0],
        yawDeg: 0,
        isFoundation: false,
        points: 50,
      },
      // Stage 4: Panoramic observation tier & spire
      {
        id: 'tw-gp1',
        stage: 4,
        label: 'Панорамное окно башни',
        shapeId: 'glass_panel',
        materialId: 'glass',
        position: [0, 2.72, 0.14],
        yawDeg: 0,
        isFoundation: false,
        points: 60,
      },
      {
        id: 'tw-c3',
        stage: 4,
        label: 'Верхний куб-маяк',
        shapeId: 'cube',
        materialId: 'brick',
        position: [0, 3.05, -0.05],
        yawDeg: 0,
        isFoundation: false,
        points: 65,
      },
      {
        id: 'tw-cone1',
        stage: 4,
        label: 'Конический шпиль',
        shapeId: 'cone',
        materialId: 'brick',
        position: [0, 3.73, -0.05],
        yawDeg: 0,
        isFoundation: false,
        points: 95,
      },
    ],
  },
  {
    id: 'modern_villa',
    name: 'Модерн-вилла с террасой',
    description:
      'Современный асимметричный особняк со стеклянным фасадом, наружной лестницей на террасу, металлическими перекрытиями и светлой крышей.',
    difficulty: 'Мастер · 14 деталей',
    slots: [
      // Stage 1: Wide L-shaped stone & brick foundation
      {
        id: 'mv-f1',
        stage: 1,
        label: 'Фундамент · Основное крыло (Лево)',
        shapeId: 'rectangle',
        materialId: 'stone',
        position: [-1.1, 0.64, -0.25],
        yawDeg: 0,
        isFoundation: true,
        points: 35,
      },
      {
        id: 'mv-f2',
        stage: 1,
        label: 'Фундамент · Основное крыло (Право)',
        shapeId: 'rectangle',
        materialId: 'stone',
        position: [0.0, 0.64, -0.25],
        yawDeg: 0,
        isFoundation: true,
        points: 35,
      },
      {
        id: 'mv-f3',
        stage: 1,
        label: 'Фундамент · Правая терраса',
        shapeId: 'rectangle',
        materialId: 'stone',
        position: [1.15, 0.64, 0.25],
        yawDeg: 0,
        isFoundation: true,
        points: 35,
      },
      // Stage 2: Panoramic glass, solid wall, door & exterior stairs
      {
        id: 'mv-w1',
        stage: 2,
        label: 'Боковая стена виллы',
        shapeId: 'wall',
        materialId: 'stone',
        position: [-1.42, 1.405, -0.25],
        yawDeg: 0,
        isFoundation: false,
        points: 45,
      },
      {
        id: 'mv-gp1',
        stage: 2,
        label: 'Панорамная витрина 1-го этажа',
        shapeId: 'glass_panel',
        materialId: 'glass',
        position: [-0.62, 1.2, 0.16],
        yawDeg: 0,
        isFoundation: false,
        points: 50,
      },
      {
        id: 'mv-d1',
        stage: 2,
        label: 'Дизайнерская входная дверь',
        shapeId: 'door',
        materialId: 'metal',
        position: [0.2, 1.35, 0.12],
        yawDeg: 0,
        isFoundation: false,
        points: 45,
      },
      {
        id: 'mv-st1',
        stage: 2,
        label: 'Наружная лестница на террасу',
        shapeId: 'stairs',
        materialId: 'wood',
        position: [1.18, 1.21, 0.25],
        yawDeg: 180,
        isFoundation: false,
        points: 50,
      },
      // Stage 3: Cantilevered metal terrace & 2nd floor wood beams + glass studio
      {
        id: 'mv-ms1',
        stage: 3,
        label: 'Металлическая плита-терраса',
        shapeId: 'metal_sheet',
        materialId: 'metal',
        position: [0.65, 1.98, 0.0],
        yawDeg: 0,
        isFoundation: false,
        points: 55,
      },
      {
        id: 'mv-sl1',
        stage: 3,
        label: 'Перекрытие основного блока',
        shapeId: 'slab',
        materialId: 'plank',
        position: [-0.6, 2.02, -0.2],
        yawDeg: 0,
        isFoundation: false,
        points: 55,
      },
      {
        id: 'mv-bal1',
        stage: 3,
        label: 'Стеклянный балкон-терраса',
        shapeId: 'balcony',
        materialId: 'tin',
        position: [0.68, 2.25, 0.38],
        yawDeg: 0,
        isFoundation: false,
        points: 55,
      },
      {
        id: 'mv-gp2',
        stage: 3,
        label: 'Студия 2-го этажа (Окно)',
        shapeId: 'window',
        materialId: 'glass',
        position: [-0.65, 2.46, 0.12],
        yawDeg: 0,
        isFoundation: false,
        points: 55,
      },
      // Stage 4: Modern asymmetric beam & flat roof cap
      {
        id: 'mv-bm1',
        stage: 4,
        label: 'Несущая балка кровли',
        shapeId: 'wood_beam',
        materialId: 'wood',
        position: [-0.62, 2.91, -0.18],
        yawDeg: 0,
        isFoundation: false,
        points: 60,
      },
      {
        id: 'mv-tr1',
        stage: 4,
        label: 'Дизайнерский фронтон',
        shapeId: 'triangle',
        materialId: 'metal',
        position: [-0.62, 3.34, -0.18],
        yawDeg: 0,
        isFoundation: false,
        points: 75,
      },
      {
        id: 'mv-ch1',
        stage: 4,
        label: 'Каминная труба виллы',
        shapeId: 'chimney',
        materialId: 'stone',
        position: [-1.18, 2.49, -0.2],
        yawDeg: 0,
        isFoundation: false,
        points: 65,
      },
    ],
  },
  {
    id: 'free',
    name: 'Свободный проект (без шаблона)',
    description:
      'Команда самостоятельно проектирует и строит уникальный дом без готового шаблона (или по своему чертежу).',
    difficulty: 'Свободное творчество',
    slots: [],
  },
];

export const BLUEPRINT_MAP: Record<string, BlueprintDef> = Object.fromEntries(
  BLUEPRINT_TEMPLATES.map((bp) => [bp.id, bp]),
);

export const STAGE_TITLES: Record<number, string> = {
  1: '1 · Фундамент',
  2: '2 · Стены и проёмы 1-го этажа',
  3: '3 · Перекрытия и конструкции',
  4: '4 · Второй этаж, крыша и детали',
};

export function getBlueprintById(
  blueprintId: string,
  customBlueprints?: CustomBlueprint[],
): BlueprintDef {
  if (blueprintId.startsWith('custom:') && customBlueprints?.length) {
    const rawId = blueprintId.slice('custom:'.length);
    const found = customBlueprints.find((cb) => cb.id === rawId || cb.id === blueprintId);
    if (found) return found;
  }
  if (customBlueprints?.length) {
    const direct = customBlueprints.find((cb) => cb.id === blueprintId);
    if (direct) return direct;
  }
  return BLUEPRINT_MAP[blueprintId] ?? BLUEPRINT_MAP.free;
}

export function getBlueprintRequiredMaterials(
  slots: BlueprintSlot[],
): { shapeId: ShapeId; materialId: MaterialId; count: number }[] {
  const counts = new Map<string, { shapeId: ShapeId; materialId: MaterialId; count: number }>();
  for (const sl of slots) {
    const key = `${sl.shapeId}:${sl.materialId}`;
    const existing = counts.get(key);
    if (existing) existing.count += 1;
    else counts.set(key, { shapeId: sl.shapeId, materialId: sl.materialId, count: 1 });
  }
  return Array.from(counts.values());
}

export function getBlueprintSlotProgress(
  blueprintId: string,
  placedBlocks: { blueprintSlotId?: string | null; onPlot: boolean }[],
  customBlueprints?: CustomBlueprint[],
): {
  blueprint: BlueprintDef;
  filledSlotIds: Set<string>;
  total: number;
  filled: number;
  activeStage: number;
  completedStages: number[];
  nextSlot: BlueprintSlot | null;
} {
  const bp = getBlueprintById(blueprintId, customBlueprints);
  if (!bp || bp.slots.length === 0) {
    return {
      blueprint: bp ?? BLUEPRINT_MAP.free,
      filledSlotIds: new Set(),
      total: 0,
      filled: 0,
      activeStage: 1,
      completedStages: [],
      nextSlot: null,
    };
  }
  const filledSlotIds = new Set<string>();
  for (const b of placedBlocks) {
    if (b.onPlot && b.blueprintSlotId) {
      filledSlotIds.add(b.blueprintSlotId);
    }
  }

  const maxStage = Math.max(1, ...bp.slots.map((s) => s.stage));
  let activeStage = maxStage;
  const completedStages: number[] = [];

  for (let s = 1; s <= maxStage; s++) {
    const stageSlots = bp.slots.filter((sl) => sl.stage === s);
    if (stageSlots.length === 0) {
      completedStages.push(s);
      continue;
    }
    if (stageSlots.every((sl) => filledSlotIds.has(sl.id))) {
      completedStages.push(s);
    } else {
      activeStage = s;
      break;
    }
  }

  const nextSlot =
    bp.slots.find((sl) => sl.stage === activeStage && !filledSlotIds.has(sl.id)) ??
    bp.slots.find((sl) => !filledSlotIds.has(sl.id)) ??
    null;

  return {
    blueprint: bp,
    filledSlotIds,
    total: bp.slots.length,
    filled: filledSlotIds.size,
    activeStage,
    completedStages,
    nextSlot,
  };
}
