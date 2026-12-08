import React, { useEffect, useMemo, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  Award,
  Bomb,
  Check,
  Coins,
  History,
  Minus,
  Package,
  Plus,
  ShoppingBag,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import {
  ACHIEVEMENT_MATERIAL_REWARDS,
  evaluateHouseMilestones,
  SHOP_CATEGORIES,
  SHOP_ITEMS,
  type ShopItemDef,
} from '../../shared/catalog.ts';
import type {
  HouseMilestone,
  MaterialStockKey,
  PlayerProfile,
  ShopCategoryId,
  TeamData,
} from '../../shared/types.ts';
import {
  createDynamiteMesh3D,
  createElementMesh3D,
  createMaterialBank,
  createMiniDynamiteMesh3D,
} from '../utils/blocks3d.ts';

let cachedThumbnails: Partial<Record<MaterialStockKey, string>> | null = null;

function generateShopThumbnails(): Partial<Record<MaterialStockKey, string>> {
  if (cachedThumbnails) return cachedThumbnails;
  const result: Partial<Record<MaterialStockKey, string>> = {};
  if (typeof document === 'undefined') return result;

  try {
    const size = 220;
    const renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: true,
    });
    renderer.setSize(size, size);
    renderer.setPixelRatio(1);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;

    const hemi = new THREE.HemisphereLight('#FFFBEB', '#94A3B8', 0.9);
    scene.add(hemi);
    const key = new THREE.DirectionalLight('#FFFFFF', 1.35);
    key.position.set(4, 6, 5);
    scene.add(key);
    const rim = new THREE.DirectionalLight('#A5B4FC', 0.55);
    rim.position.set(-4, 2, -4);
    scene.add(rim);

    const camera = new THREE.PerspectiveCamera(34, 1, 0.05, 50);
    const bank = createMaterialBank(2);

    const box = new THREE.Box3();
    const center = new THREE.Vector3();
    const sphere = new THREE.Sphere();

    for (const item of SHOP_ITEMS) {
      const obj =
        item.key === 'mini_dynamite'
          ? createMiniDynamiteMesh3D(1.15)
          : item.key === 'dynamite'
            ? createDynamiteMesh3D()
            : createElementMesh3D(
                item.key as Exclude<MaterialStockKey, 'dynamite' | 'mini_dynamite'>,
                item.defaultMaterial,
                bank,
              );

      obj.rotation.set(0.12, -0.58, 0);
      scene.add(obj);
      obj.updateMatrixWorld(true);

      box.setFromObject(obj);
      box.getCenter(center);
      box.getBoundingSphere(sphere);
      const r = Math.max(0.28, sphere.radius);
      const dist = r / Math.sin(THREE.MathUtils.degToRad(camera.fov * 0.5)) * 1.08;

      camera.position.set(center.x + dist * 0.55, center.y + dist * 0.38, center.z + dist * 0.85);
      camera.lookAt(center);
      camera.updateProjectionMatrix();

      renderer.render(scene, camera);
      result[item.key] = renderer.domElement.toDataURL('image/png');
      scene.remove(obj);
    }

    bank.dispose();
    envTex.dispose();
    pmrem.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    cachedThumbnails = result;
  } catch {
    // Graceful fallback if WebGL context cannot be created in headless browser
  }
  return result;
}

interface MaterialsShopModalProps {
  team: TeamData | null;
  player: PlayerProfile;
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
  onOpenTeams?: () => void;
  onClose: () => void;
}

type ShopTab = 'all' | ShopCategoryId | 'history' | 'achievements';

export const MaterialsShopModal: React.FC<MaterialsShopModalProps> = ({
  team,
  player,
  onBuyMaterial,
  onClaimMilestoneReward,
  onOpenTeams,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<ShopTab>('all');
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [buyingKey, setBuyingKey] = useState<string | null>(null);
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [thumbs, setThumbs] = useState<Partial<Record<MaterialStockKey, string>>>({});

  const isCaptain = Boolean(team && team.captainId === player.id);
  const teamBalance = team?.score ?? 0;
  const personalBalance = Math.max(0, Number(player.points ?? 0));

  const [balanceType, setBalanceType] = useState<'team' | 'personal'>(() =>
    isCaptain && teamBalance >= 20 ? 'team' : 'personal',
  );

  useEffect(() => {
    setThumbs(generateShopThumbnails());
  }, []);

  useEffect(() => {
    if (!isCaptain && balanceType === 'team') {
      setBalanceType('personal');
    }
  }, [isCaptain, balanceType]);

  const activeBalance = balanceType === 'team' ? teamBalance : personalBalance;

  const filteredItems = useMemo<ShopItemDef[]>(() => {
    if (activeTab === 'all') return SHOP_ITEMS;
    if (activeTab === 'history' || activeTab === 'achievements') return [];
    return SHOP_ITEMS.filter((item) => item.category === activeTab);
  }, [activeTab]);

  const milestones = useMemo(
    () => (team ? evaluateHouseMilestones(team.blocks, team.completedHouse) : []),
    [team],
  );

  const itemNameMap = useMemo(
    () => Object.fromEntries(SHOP_ITEMS.map((i) => [i.key, i.name])) as Record<MaterialStockKey, string>,
    [],
  );

  const getQty = (key: MaterialStockKey) => quantities[key] ?? 1;
  const adjustQty = (key: MaterialStockKey, delta: number) => {
    setQuantities((prev) => {
      const next = Math.max(1, Math.min(20, (prev[key] ?? 1) + delta));
      return { ...prev, [key]: next };
    });
  };

  const handleBuy = async (item: ShopItemDef) => {
    if (!team || buyingKey) return;
    const qty = getQty(item.key);
    setBuyingKey(item.key);
    setStatusMsg(null);
    try {
      const res = await onBuyMaterial(team.id, item.key, qty, balanceType);
      setStatusMsg({ ok: res.ok, text: res.message });
      if (res.ok) {
        setQuantities((prev) => ({ ...prev, [item.key]: 1 }));
      }
    } finally {
      setBuyingKey(null);
    }
  };

  const handleClaimMilestone = async (milestoneId: HouseMilestone['id']) => {
    if (!team || !onClaimMilestoneReward || claimingId) return;
    setClaimingId(milestoneId);
    setStatusMsg(null);
    try {
      const res = await onClaimMilestoneReward(team.id, milestoneId);
      setStatusMsg({ ok: res.ok, text: res.message });
    } finally {
      setClaimingId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/65 flex items-center justify-center p-3 sm:p-4">
      <div className="bg-[#F5E8D0] border-4 border-white rounded-3xl max-w-5xl w-full max-h-[92vh] shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="bg-[#7548E8] px-5 py-4 flex flex-wrap items-center justify-between gap-3 text-white shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center">
              <ShoppingBag className="w-6 h-6 text-[#B7F542]" />
            </div>
            <div>
              <h3 className="font-display font-black text-lg sm:text-xl leading-tight">
                Магазин стройматериалов
              </h3>
              <p className="text-xs text-white/85">
                {team
                  ? `Общий склад команды «${team.name}» · Все покупки сразу доступны участникам`
                  : 'Выберите или создайте команду, чтобы закупать материалы на общий склад'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {team && (
              <div className="flex items-center gap-2 bg-[#2E1065]/40 rounded-2xl px-3 py-1.5 border border-white/15">
                <div className="text-right">
                  <div className="text-[10px] text-white/75 uppercase tracking-wider">Баланс команды</div>
                  <div className="font-mono font-black text-sm text-[#B7F542] tabular-nums">
                    {teamBalance} б.
                  </div>
                </div>
                <div className="w-px h-6 bg-white/20" />
                <div className="text-right">
                  <div className="text-[10px] text-white/75 uppercase tracking-wider">Мои баллы</div>
                  <div className="font-mono font-black text-sm text-[#FFB83D] tabular-nums">
                    {personalBalance} б.
                  </div>
                </div>
              </div>
            )}
            <button
              onClick={onClose}
              aria-label="Закрыть магазин"
              className="p-2 rounded-xl bg-white/20 hover:bg-white/30 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Balance source bar & Status */}
        <div className="bg-white/80 border-b border-[#7548E8]/15 px-5 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
          {team ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-[#2E1065] flex items-center gap-1.5">
                <Coins className="w-4 h-4 text-[#FFB83D]" />
                Источник оплаты:
              </span>
              <button
                onClick={() => isCaptain && setBalanceType('team')}
                disabled={!isCaptain}
                className={`px-3 py-1.5 rounded-xl text-xs font-display font-extrabold transition ${
                  balanceType === 'team'
                    ? 'bg-[#7548E8] text-white'
                    : isCaptain
                      ? 'bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer'
                      : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                }`}
                title={
                  isCaptain
                    ? 'Пополнить склад за счёт общего баланса команды'
                    : 'Общий баланс команды тратит только капитан'
                }
              >
                Счёт команды ({teamBalance} б.)
              </button>
              <button
                onClick={() => setBalanceType('personal')}
                className={`px-3 py-1.5 rounded-xl text-xs font-display font-extrabold transition cursor-pointer ${
                  balanceType === 'personal'
                    ? 'bg-[#7548E8] text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                Мои баллы ({personalBalance} б.)
              </button>
              {!isCaptain && (
                <span className="text-[11px] text-slate-500">
                  Капитан управляет бюджетом команды, а вы можете докупать детали за личные баллы.
                </span>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs font-bold text-[#2E1065]">
                Чтобы покупать стройматериалы и динамит, вступите в команду или создайте свою.
              </span>
              {onOpenTeams && (
                <button
                  onClick={() => {
                    onClose();
                    onOpenTeams();
                  }}
                  className="px-3.5 py-1.5 rounded-xl bg-[#B7F542] text-[#7548E8] font-display font-black text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Users className="w-3.5 h-3.5" />
                  Перейти к командам
                </button>
              )}
            </div>
          )}

          {statusMsg && (
            <div
              className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
                statusMsg.ok
                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                  : 'bg-rose-100 text-rose-800 border border-rose-300'
              }`}
            >
              {statusMsg.ok && <Check className="w-3.5 h-3.5 shrink-0" />}
              <span>{statusMsg.text}</span>
            </div>
          )}
        </div>

        {/* Category Tabs */}
        <div className="px-5 pt-3 pb-2 flex gap-1.5 overflow-x-auto thin-scroll border-b border-white/70 shrink-0">
          <button
            onClick={() => setActiveTab('all')}
            className={`px-3 py-1.5 rounded-xl font-display font-extrabold text-xs whitespace-nowrap cursor-pointer ${
              activeTab === 'all'
                ? 'bg-[#7548E8] text-white'
                : 'bg-white/80 text-[#2E1065] hover:bg-white'
            }`}
          >
            Все ({SHOP_ITEMS.length})
          </button>
          {SHOP_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              onClick={() => setActiveTab(cat.id)}
              className={`px-3 py-1.5 rounded-xl font-display font-extrabold text-xs whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                activeTab === cat.id
                  ? cat.id === 'dynamite'
                    ? 'bg-[#D95B4D] text-white'
                    : 'bg-[#7548E8] text-white'
                  : 'bg-white/80 text-[#2E1065] hover:bg-white'
              }`}
            >
              {cat.id === 'dynamite' && <Bomb className="w-3.5 h-3.5" />}
              {cat.label}
            </button>
          ))}
          {team && (
            <>
              <button
                onClick={() => setActiveTab('achievements')}
                className={`px-3 py-1.5 rounded-xl font-display font-extrabold text-xs whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                  activeTab === 'achievements'
                    ? 'bg-[#FFB83D] text-[#3B1805]'
                    : 'bg-white/80 text-[#2E1065] hover:bg-white'
                }`}
              >
                <Award className="w-3.5 h-3.5" />
                Достижения
              </button>
              <button
                onClick={() => setActiveTab('history')}
                className={`px-3 py-1.5 rounded-xl font-display font-extrabold text-xs whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                  activeTab === 'history'
                    ? 'bg-[#2E1065] text-white'
                    : 'bg-white/80 text-[#2E1065] hover:bg-white'
                }`}
              >
                <History className="w-3.5 h-3.5" />
                История покупок ({team.purchases?.length ?? 0})
              </button>
            </>
          )}
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto thin-scroll flex-1">
          {activeTab === 'history' && team ? (
            <div className="space-y-2.5">
              {(team.purchases ?? []).length === 0 ? (
                <div className="bg-white/85 rounded-2xl p-8 text-center text-slate-500 text-sm">
                  История покупок команды пока пуста. Купленные материалы появятся здесь сразу после подтверждения.
                </div>
              ) : (
                (team.purchases ?? []).map((pur) => (
                  <div
                    key={pur.id}
                    className="bg-white/95 rounded-2xl p-3.5 border-2 border-white flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-12 h-12 rounded-xl bg-[#F5E8D0]/70 flex items-center justify-center shrink-0 overflow-hidden">
                        {thumbs[pur.itemKey] ? (
                          <img src={thumbs[pur.itemKey]} alt={pur.itemName} className="w-11 h-11 object-contain" />
                        ) : (
                          <Package className="w-5 h-5 text-[#7548E8]" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="font-display font-black text-sm text-[#2E1065]">
                          {pur.itemName} · +{pur.totalUnits} шт.
                        </div>
                        <div className="text-[11px] text-slate-600">
                          Покупатель: <span className="font-bold">{pur.buyerName}</span> ·{' '}
                          {pur.balanceType === 'team' ? 'Счёт команды' : 'Личные баллы'} ·{' '}
                          {new Date(pur.createdAt).toLocaleString('ru-RU', {
                            day: '2-digit',
                            month: '2-digit',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono font-black text-sm text-[#D95B4D] tabular-nums">
                        -{pur.totalCost} б.
                      </div>
                      <div className="text-[10px] text-slate-500">
                        {pur.quantity} × {pur.unitPrice} б.
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          ) : activeTab === 'achievements' && team ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {milestones.map((ms) => {
                const reward = ACHIEVEMENT_MATERIAL_REWARDS[ms.id];
                const claimed = (team.claimedMilestones ?? []).includes(ms.id);
                return (
                  <div
                    key={ms.id}
                    className={`rounded-2xl p-4 border-2 flex flex-col justify-between gap-3 ${
                      claimed
                        ? 'bg-emerald-50 border-emerald-200'
                        : ms.completed
                          ? 'bg-amber-50 border-[#FFB83D]'
                          : 'bg-white/90 border-white'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display font-black text-sm text-[#2E1065] flex items-center gap-1.5">
                          <Sparkles className="w-4 h-4 text-[#FFB83D]" />
                          {ms.title}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-lg text-[10px] font-bold ${
                            claimed
                              ? 'bg-emerald-600 text-white'
                              : ms.completed
                                ? 'bg-[#FFB83D] text-[#3B1805]'
                                : 'bg-slate-200 text-slate-600'
                          }`}
                        >
                          {claimed ? 'Получено' : ms.completed ? 'Готово к получению' : 'В процессе'}
                        </span>
                      </div>
                      <div className="mt-2 text-xs text-slate-600 font-semibold">
                        Бонус материалов ({reward.title}):
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {Object.entries(reward.items).map(([k, q]) => (
                          <span
                            key={k}
                            className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-bold text-[#2E1065]"
                          >
                            {itemNameMap[k as MaterialStockKey] ?? k}: +{q} шт.
                          </span>
                        ))}
                      </div>
                    </div>
                    <button
                      onClick={() => handleClaimMilestone(ms.id)}
                      disabled={!ms.completed || claimed || claimingId === ms.id || !onClaimMilestoneReward}
                      className="w-full py-2.5 rounded-xl bg-[#B7F542] disabled:bg-slate-200 text-[#7548E8] disabled:text-slate-500 font-display font-black text-xs cursor-pointer disabled:cursor-not-allowed"
                    >
                      {claimed
                        ? 'Награда зачислена на склад'
                        : claimingId === ms.id
                          ? 'Начисление...'
                          : ms.completed
                            ? 'Забрать материалы на склад команды'
                            : 'Выполните этап на стройке'}
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {filteredItems.map((item) => {
                const currentQty = team ? (team.materials[item.key] ?? 0) : 0;
                const qty = getQty(item.key);
                const totalUnits = item.packSize * qty;
                const totalCost = item.price * qty;
                const canAfford = Boolean(team) && activeBalance >= totalCost;
                const isBuying = buyingKey === item.key;
                const catLabel = SHOP_CATEGORIES.find((c) => c.id === item.category)?.label ?? '';
                const thumbUrl = thumbs[item.key];

                return (
                  <div
                    key={item.key}
                    className={`rounded-2xl p-3.5 border-2 flex flex-col justify-between gap-3 ${
                      item.isDynamite ? 'bg-rose-50/95 border-rose-200' : 'bg-white/95 border-white'
                    }`}
                  >
                    <div className="flex gap-3 items-start">
                      <div className="w-20 h-20 rounded-2xl bg-gradient-to-br from-[#FBF7EF] to-[#EDE2CC] border border-[#E2D4B7] flex items-center justify-center shrink-0 overflow-hidden">
                        {thumbUrl ? (
                          <img
                            src={thumbUrl}
                            alt={`3D модель: ${item.name}`}
                            className="w-18 h-18 object-contain drop-shadow-sm"
                          />
                        ) : item.isDynamite ? (
                          <Bomb className="w-8 h-8 text-[#D95B4D]" />
                        ) : (
                          <Package className="w-8 h-8 text-[#7548E8]" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-[10px] font-bold uppercase tracking-wide text-[#7548E8]/75 truncate">
                          {catLabel}
                        </div>
                        <div className="font-display font-black text-sm text-[#2E1065] leading-snug">
                          {item.name}
                        </div>
                        <p className="text-[11px] text-slate-600 mt-0.5 line-clamp-2">{item.description}</p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded-lg bg-[#7548E8]/10 text-[#7548E8] font-mono font-bold text-[11px]">
                            На складе: {team ? `${currentQty} шт.` : '—'}
                          </span>
                          <span className="px-2 py-0.5 rounded-lg bg-amber-100 text-[#92400E] font-mono font-bold text-[11px]">
                            {item.price} б. / {item.packSize} шт.
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                      {/* Quantity selector ("Добавить количество") */}
                      <div className="flex items-center gap-1 bg-slate-100 rounded-xl p-1">
                        <button
                          type="button"
                          onClick={() => adjustQty(item.key, -1)}
                          disabled={qty <= 1 || isBuying}
                          aria-label="Уменьшить количество"
                          className="w-7 h-7 rounded-lg bg-white hover:bg-slate-50 disabled:opacity-40 flex items-center justify-center text-[#2E1065] cursor-pointer"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="w-7 text-center font-mono font-black text-xs text-[#2E1065] tabular-nums">
                          {qty}
                        </span>
                        <button
                          type="button"
                          onClick={() => adjustQty(item.key, 1)}
                          disabled={qty >= 20 || isBuying}
                          aria-label="Добавить количество"
                          className="w-7 h-7 rounded-lg bg-white hover:bg-slate-50 disabled:opacity-40 flex items-center justify-center text-[#2E1065] cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleBuy(item)}
                        disabled={!canAfford || Boolean(buyingKey)}
                        className="flex-1 min-h-[38px] px-3 py-2 rounded-xl bg-[#B7F542] hover:bg-[#C6F864] disabled:bg-slate-200 text-[#7548E8] disabled:text-slate-500 font-display font-black text-xs shadow-[0_3px_0_#7EB81B] disabled:shadow-none cursor-pointer disabled:cursor-not-allowed transition"
                      >
                        {isBuying
                          ? 'Покупка...'
                          : `Купить +${totalUnits} · ${totalCost} б.`}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
