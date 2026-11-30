import type {
  BuildingElementDef,
  HouseMilestone,
  MaterialId,
  MaterialPhysicsDef,
  MaterialStockKey,
  PlacedBlock3D,
  PlotSide,
  ShapeId,
  ShopCategoryId,
  SlingshotSlot,
} from './types.ts';

export const PLAYER_COLORS = [
  '#7548E8',
  '#B7F542',
  '#FFB83D',
  '#48C9D8',
  '#D95B4D',
  '#A96D43',
];

export const TEAM_EMBLEMS = [
  { id: 'tower', label: 'Башня' },
  { id: 'crown', label: 'Корона' },
  { id: 'hammer', label: 'Молот' },
  { id: 'bridge', label: 'Мост' },
  { id: 'home', label: 'Дом' },
  { id: 'star', label: 'Звезда' },
];

export const AVATARS: { id: string; label: string; bg: string }[] = [
  { id: 'architect', label: 'Архитектор', bg: '#EDE9FE' },
  { id: 'engineer', label: 'Инженер', bg: '#FFEDD5' },
  { id: 'mason', label: 'Каменщик', bg: '#FEE2E2' },
  { id: 'pilot', label: 'Пилот', bg: '#CFFAFE' },
  { id: 'artist', label: 'Дизайнер', bg: '#ECFCCB' },
  { id: 'captain', label: 'Капитан', bg: '#FEF3C7' },
];

export const MATERIALS_3D: MaterialPhysicsDef[] = [
  {
    id: 'brick',
    name: 'Кирпич',
    massMultiplier: 2.6,
    friction: 0.85,
    restitution: 0.08,
    colorPrimary: '#D95B4D',
    colorSecondary: '#B24033',
    roughness: 0.82,
    metalness: 0.04,
    traitLabel: 'Большой вес · Высокая плотность',
  },
  {
    id: 'wood',
    name: 'Дерево',
    massMultiplier: 1.25,
    friction: 0.65,
    restitution: 0.16,
    colorPrimary: '#A96D43',
    colorSecondary: '#86522E',
    roughness: 0.72,
    metalness: 0.04,
    traitLabel: 'Средний вес · Хорошая прочность',
  },
  {
    id: 'log',
    name: 'Бревно',
    massMultiplier: 1.5,
    friction: 0.68,
    restitution: 0.14,
    colorPrimary: '#945B34',
    colorSecondary: '#6F4020',
    roughness: 0.78,
    metalness: 0.03,
    traitLabel: 'Сруб · Устойчивое',
  },
  {
    id: 'metal',
    name: 'Металл',
    massMultiplier: 3.1,
    friction: 0.25,
    restitution: 0.22,
    colorPrimary: '#777B87',
    colorSecondary: '#585C68',
    roughness: 0.28,
    metalness: 0.82,
    traitLabel: 'Макс. прочность · Скользит',
  },
  {
    id: 'tin',
    name: 'Жесть',
    massMultiplier: 0.75,
    friction: 0.35,
    restitution: 0.42,
    colorPrimary: '#9BA2B0',
    colorSecondary: '#B8BFCB',
    roughness: 0.34,
    metalness: 0.68,
    traitLabel: 'Лёгкая · Пружинит при ударе',
  },
  {
    id: 'glass',
    name: 'Стекло',
    massMultiplier: 1.1,
    friction: 0.22,
    restitution: 0.32,
    colorPrimary: '#48C9D8',
    colorSecondary: '#BAE6FD',
    roughness: 0.1,
    metalness: 0.08,
    opacity: 0.68,
    traitLabel: 'Прозрачное · Упругий отскок',
  },
  {
    id: 'stone',
    name: 'Камень',
    massMultiplier: 3.3,
    friction: 0.88,
    restitution: 0.06,
    colorPrimary: '#6D6864',
    colorSecondary: '#524E4A',
    roughness: 0.9,
    metalness: 0.02,
    traitLabel: 'Фундамент · Тяжёлый',
  },
  {
    id: 'plank',
    name: 'Доска',
    massMultiplier: 0.95,
    friction: 0.72,
    restitution: 0.18,
    colorPrimary: '#C68B59',
    colorSecondary: '#A96D43',
    roughness: 0.7,
    metalness: 0.02,
    traitLabel: 'Лёгкая · Для перекрытий',
  },
];

export const MATERIAL_3D_MAP: Record<MaterialId, MaterialPhysicsDef> = Object.fromEntries(
  MATERIALS_3D.map((m) => [m.id, m]),
) as Record<MaterialId, MaterialPhysicsDef>;

export const BUILDING_ELEMENTS: BuildingElementDef[] = [
  {
    id: 'brick_block',
    name: 'Кирпич',
    defaultMaterial: 'brick',
    size: [0.76, 0.4, 0.48],
    kind: 'box',
    houseTag: 'wall',
    description: 'Плотный кирпичный блок для стен и опор',
    initialStock: 14,
    shopPackSize: 4,
    shopPrice: 20,
  },
  {
    id: 'wood_beam',
    name: 'Дер. балка',
    defaultMaterial: 'wood',
    size: [1.55, 0.24, 0.36],
    kind: 'box',
    houseTag: 'slab',
    description: 'Длинная деревянная балка для перекрытий',
    initialStock: 10,
    shopPackSize: 3,
    shopPrice: 25,
  },
  {
    id: 'round_log',
    name: 'Бревно',
    defaultMaterial: 'log',
    size: [1.25, 0.38, 0.38],
    kind: 'cylinder',
    houseTag: 'wall',
    description: 'Массивное круглое бревно',
    initialStock: 10,
    shopPackSize: 3,
    shopPrice: 25,
  },
  {
    id: 'cube',
    name: 'Куб',
    defaultMaterial: 'stone',
    size: [0.58, 0.58, 0.58],
    kind: 'box',
    houseTag: 'wall',
    description: 'Универсальный фундаментный или опорный куб',
    initialStock: 12,
    shopPackSize: 4,
    shopPrice: 20,
  },
  {
    id: 'rectangle',
    name: 'Блок 1-го эт.',
    defaultMaterial: 'stone',
    size: [1.05, 0.48, 0.5],
    kind: 'box',
    houseTag: 'wall',
    description: 'Широкий блок для фундамента и первого этажа',
    initialStock: 12,
    shopPackSize: 4,
    shopPrice: 25,
  },
  {
    id: 'triangle',
    name: 'Треугольник',
    defaultMaterial: 'wood',
    size: [0.74, 0.62, 0.5],
    kind: 'prism',
    description: 'Треугольный фронтон или упор',
    initialStock: 8,
    shopPackSize: 3,
    shopPrice: 20,
  },
  {
    id: 'cylinder',
    name: 'Колонна',
    defaultMaterial: 'stone',
    size: [0.48, 0.94, 0.48],
    kind: 'cylinder',
    houseTag: 'wall',
    description: 'Опорная колонна-цилиндр',
    initialStock: 10,
    shopPackSize: 3,
    shopPrice: 25,
  },
  {
    id: 'cone',
    name: 'Шпиль',
    defaultMaterial: 'brick',
    size: [0.66, 0.78, 0.66],
    kind: 'cone',
    houseTag: 'roof',
    description: 'Конический шпиль башенки',
    initialStock: 6,
    shopPackSize: 2,
    shopPrice: 30,
  },
  {
    id: 'metal_sheet',
    name: 'Металл. лист',
    defaultMaterial: 'metal',
    size: [1.35, 0.18, 0.78],
    kind: 'box',
    houseTag: 'slab',
    description: 'Прочная металлическая плита',
    initialStock: 8,
    shopPackSize: 2,
    shopPrice: 30,
  },
  {
    id: 'glass_panel',
    name: 'Стекло-панель',
    defaultMaterial: 'glass',
    size: [0.86, 0.64, 0.18],
    kind: 'box',
    houseTag: 'window',
    description: 'Прозрачная панорамная панель',
    initialStock: 8,
    shopPackSize: 3,
    shopPrice: 25,
  },
  {
    id: 'wall',
    name: 'Стена',
    defaultMaterial: 'brick',
    size: [0.36, 1.05, 0.86],
    kind: 'box',
    houseTag: 'wall',
    description: 'Вертикальная несущая стена',
    initialStock: 12,
    shopPackSize: 3,
    shopPrice: 30,
  },
  {
    id: 'window',
    name: 'Окно',
    defaultMaterial: 'glass',
    size: [0.72, 0.66, 0.32],
    kind: 'window',
    houseTag: 'window',
    description: 'Оконный блок в раме',
    initialStock: 8,
    shopPackSize: 2,
    shopPrice: 25,
  },
  {
    id: 'door',
    name: 'Дверь',
    defaultMaterial: 'wood',
    size: [0.6, 0.94, 0.32],
    kind: 'door',
    houseTag: 'door',
    description: 'Входная дверь дома',
    initialStock: 6,
    shopPackSize: 2,
    shopPrice: 25,
  },
  {
    id: 'slab',
    name: 'Перекрытие',
    defaultMaterial: 'plank',
    size: [1.9, 0.22, 1.02],
    kind: 'box',
    houseTag: 'slab',
    description: 'Межэтажное перекрытие',
    initialStock: 8,
    shopPackSize: 2,
    shopPrice: 35,
  },
  {
    id: 'roof',
    name: 'Крыша',
    defaultMaterial: 'brick',
    size: [1.58, 0.72, 1.12],
    kind: 'roof',
    houseTag: 'roof',
    description: 'Двускатная крыша дома',
    initialStock: 6,
    shopPackSize: 2,
    shopPrice: 40,
  },
  {
    id: 'balcony',
    name: 'Балкон',
    defaultMaterial: 'tin',
    size: [1.08, 0.36, 0.64],
    kind: 'balcony',
    houseTag: 'balcony',
    description: 'Лёгкий балкон с перилами',
    initialStock: 6,
    shopPackSize: 2,
    shopPrice: 30,
  },
  {
    id: 'chimney',
    name: 'Дымоход',
    defaultMaterial: 'brick',
    size: [0.38, 0.72, 0.38],
    kind: 'box',
    houseTag: 'chimney',
    description: 'Кирпичный дымоход на крышу',
    initialStock: 6,
    shopPackSize: 2,
    shopPrice: 20,
  },
  {
    id: 'stairs',
    name: 'Лестница',
    defaultMaterial: 'wood',
    size: [1.0, 0.66, 0.54],
    kind: 'stairs',
    houseTag: 'stairs',
    description: 'Лестничный марш',
    initialStock: 6,
    shopPackSize: 2,
    shopPrice: 25,
  },
];

export const ELEMENT_MAP: Record<ShapeId, BuildingElementDef> = Object.fromEntries(
  BUILDING_ELEMENTS.map((e) => [e.id, e]),
) as Record<ShapeId, BuildingElementDef>;

export const DYNAMITE_DEF = {
  id: 'dynamite' as const,
  name: 'Динамит',
  description: 'Точечно удаляет ОДИН неверно установленный блок, не разрушая остальную постройку.',
  initialStock: 3,
  shopPackSize: 1,
  shopPrice: 35,
};

export const SHOP_CATEGORIES: { id: ShopCategoryId; label: string }[] = [
  { id: 'bricks', label: 'Кирпичи и блоки' },
  { id: 'wood', label: 'Деревянные балки и брёвна' },
  { id: 'metal', label: 'Металлические элементы' },
  { id: 'glass', label: 'Стекло и окна' },
  { id: 'doors_roofs', label: 'Двери и крыши' },
  { id: 'decor', label: 'Декоративные элементы' },
  { id: 'dynamite', label: 'Динамит' },
];

const SHAPE_CATEGORY_MAP: Record<ShapeId, ShopCategoryId> = {
  brick_block: 'bricks',
  cube: 'bricks',
  rectangle: 'bricks',
  wall: 'bricks',
  wood_beam: 'wood',
  round_log: 'wood',
  slab: 'wood',
  stairs: 'wood',
  metal_sheet: 'metal',
  glass_panel: 'glass',
  window: 'glass',
  door: 'doors_roofs',
  roof: 'doors_roofs',
  cone: 'doors_roofs',
  cylinder: 'decor',
  triangle: 'decor',
  balcony: 'decor',
  chimney: 'decor',
};

export interface ShopItemDef {
  key: MaterialStockKey;
  name: string;
  category: ShopCategoryId;
  defaultMaterial: MaterialId;
  packSize: number;
  price: number;
  description: string;
  isDynamite?: boolean;
}

export const SHOP_ITEMS: ShopItemDef[] = [
  ...BUILDING_ELEMENTS.map((el) => ({
    key: el.id as MaterialStockKey,
    name: el.name,
    category: SHAPE_CATEGORY_MAP[el.id],
    defaultMaterial: el.defaultMaterial,
    packSize: el.shopPackSize,
    price: el.shopPrice,
    description: el.description,
  })),
  {
    key: 'dynamite',
    name: DYNAMITE_DEF.name,
    category: 'dynamite',
    defaultMaterial: 'brick',
    packSize: DYNAMITE_DEF.shopPackSize,
    price: DYNAMITE_DEF.shopPrice,
    description: DYNAMITE_DEF.description,
    isDynamite: true,
  },
];

export const ACHIEVEMENT_MATERIAL_REWARDS: Record<
  HouseMilestone['id'],
  { title: string; items: Partial<Record<MaterialStockKey, number>> }
> = {
  first_floor: {
    title: 'Набор первого этажа',
    items: { brick_block: 4, wood_beam: 2 },
  },
  windows: {
    title: 'Набор остекления',
    items: { window: 2, glass_panel: 2 },
  },
  second_floor: {
    title: 'Набор второго этажа',
    items: { slab: 2, wall: 3, stairs: 1 },
  },
  roof: {
    title: 'Кровельный набор',
    items: { roof: 2, chimney: 2 },
  },
  completed: {
    title: 'Премия архитекторов',
    items: { metal_sheet: 2, balcony: 2, dynamite: 2 },
  },
};

export function createInitialTeamMaterials(): Record<MaterialStockKey, number> {
  const map = {} as Record<MaterialStockKey, number>;
  for (const el of BUILDING_ELEMENTS) {
    map[el.id] = el.initialStock;
  }
  map.dynamite = DYNAMITE_DEF.initialStock;
  return map;
}

function makeSlot(id: string, label: string, side: PlotSide, x: number, z: number): SlingshotSlot {
  return {
    id,
    label,
    side,
    position: [Number(x.toFixed(2)), 0, Number(z.toFixed(2))],
    yaw: Number(Math.atan2(x, z).toFixed(4)),
    playerId: null,
  };
}

export function createDefaultSlingshotSlots(): SlingshotSlot[] {
  return [
    makeSlot('slot-sw', 'Юго-Запад (Капитан)', 'south', -3.0, 5.15),
    makeSlot('slot-se', 'Юго-Восток', 'south', 3.0, 5.15),
    makeSlot('slot-nw', 'Северо-Запад', 'north', -3.0, -5.15),
    makeSlot('slot-ne', 'Северо-Восток', 'north', 3.0, -5.15),
  ];
}

export const EXTRA_SLINGSHOT_CANDIDATES: Omit<SlingshotSlot, 'playerId'>[] = [
  makeSlot('slot-s-mid', 'Юг · Центр', 'south', 0, 5.35),
  makeSlot('slot-n-mid', 'Север · Центр', 'north', 0, -5.35),
  makeSlot('slot-w-1', 'Запад · Юг', 'west', -5.85, 2.1),
  makeSlot('slot-w-2', 'Запад · Центр', 'west', -5.95, 0),
  makeSlot('slot-w-3', 'Запад · Север', 'west', -5.85, -2.1),
  makeSlot('slot-e-1', 'Восток · Юг', 'east', 5.85, 2.1),
  makeSlot('slot-e-2', 'Восток · Центр', 'east', 5.95, 0),
  makeSlot('slot-e-3', 'Восток · Север', 'east', 5.85, -2.1),
  makeSlot('slot-sw-out', 'Юг · Левый край', 'south', -4.8, 5.15),
  makeSlot('slot-se-out', 'Юг · Правый край', 'south', 4.8, 5.15),
  makeSlot('slot-nw-out', 'Север · Левый край', 'north', -4.8, -5.15),
  makeSlot('slot-ne-out', 'Север · Правый край', 'north', 4.8, -5.15),
];

export const CITY_MILESTONES = [
  { houses: 10, label: 'Маленькое поселение' },
  { houses: 30, label: 'Небольшой город' },
  { houses: 60, label: 'Развитый город' },
  { houses: 100, label: 'Мегаполис' },
];

export function evaluateHouseMilestones(blocks: PlacedBlock3D[], completedHouse: boolean): HouseMilestone[] {
  const onPlot = blocks.filter((b) => b.onPlot);
  const count = onPlot.length;
  const maxY = onPlot.reduce((max, b) => Math.max(max, b.position[1]), 0);
  const hasWindows = onPlot.some((b) => b.shapeId === 'window' || b.shapeId === 'glass_panel');
  const hasRoof = onPlot.some((b) => b.shapeId === 'roof' || b.shapeId === 'cone');
  const hasSlab = onPlot.some((b) => b.shapeId === 'slab' || b.shapeId === 'wood_beam' || b.shapeId === 'metal_sheet');

  return [
    {
      id: 'first_floor',
      title: 'Первый этаж готов',
      completed: count >= 4,
      rewardPoints: 80,
    },
    {
      id: 'windows',
      title: 'Установлены окна',
      completed: hasWindows,
      rewardPoints: 70,
    },
    {
      id: 'second_floor',
      title: 'Построен второй этаж',
      completed: (maxY >= 1.25 && count >= 6) || (hasSlab && count >= 7),
      rewardPoints: 110,
    },
    {
      id: 'roof',
      title: 'Дом получил крышу',
      completed: hasRoof,
      rewardPoints: 100,
    },
    {
      id: 'completed',
      title: 'Дом полностью завершён',
      completed: completedHouse || (count >= 10 && hasRoof && hasWindows),
      rewardPoints: 200,
    },
  ];
}
