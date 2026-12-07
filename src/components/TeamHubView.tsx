import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Compass,
  Crown,
  Eye,
  Heart,
  LogOut,
  Map as MapIcon,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShoppingBag,
  ThumbsUp,
  Trash2,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import {
  BLUEPRINT_TEMPLATES,
  getBlueprintById,
  getBlueprintSlotProgress,
} from '../../shared/blueprints.ts';
import {
  EXTRA_SLINGSHOT_CANDIDATES,
  PLAYER_COLORS,
  TEAM_EMBLEMS,
} from '../../shared/catalog.ts';
import type {
  BlueprintDef,
  BlueprintSlot,
  BuildMode,
  CityState,
  CustomBlueprint,
  HouseMilestone,
  MaterialStockKey,
  PlayerProfile,
  PublicPlayer,
  SlingshotSlot,
  TeamData,
} from '../../shared/types.ts';
import { BlueprintEditor3D } from './BlueprintEditor3D.tsx';
import { BlueprintPreview3DModal } from './BlueprintPreview3DModal.tsx';
import { PlayerAvatar } from './GameIcons.tsx';
import { MaterialsShopModal } from './MaterialsShopModal.tsx';

interface TeamHubViewProps {
  initialTab: 'teams' | 'create' | 'manage' | 'leaderboard';
  city: CityState;
  player: PlayerProfile;
  myTeam: TeamData | null;
  onCreateTeam: (params: {
    name: string;
    emblem: string;
    color: string;
    openJoin: boolean;
    blueprintId: string;
    buildMode: BuildMode;
  }) => Promise<string>;
  onRequestJoin: (teamId: string) => Promise<string | void>;
  onAcceptRequest: (teamId: string, playerId: string) => Promise<void>;
  onRejectRequest: (teamId: string, playerId: string) => Promise<void>;
  onKickMember: (teamId: string, playerId: string) => Promise<void>;
  onPromoteHelper: (teamId: string, playerId: string) => Promise<void>;
  onTransferCaptain: (teamId: string, playerId: string) => Promise<void>;
  onLeaveTeam: (teamId: string) => Promise<void>;
  onAddSlingshotSlot: (teamId: string, candidate: Omit<SlingshotSlot, 'playerId'>) => Promise<void>;
  onInvitePlayer: (teamId: string, target: PublicPlayer, slingshotSlotId: string) => Promise<void>;
  onSetBuildMode: (teamId: string, mode: BuildMode) => Promise<void>;
  onSetBlueprint?: (teamId: string, blueprintId: string) => Promise<void>;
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
  onSendChat?: (channel: 'city' | 'team', text: string, teamId?: string) => Promise<void>;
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
  onEnterArena: (teamId: string) => void;
  onOpenCityMap: () => void;
  onBackToMenu: () => void;
}

export const TeamHubView: React.FC<TeamHubViewProps> = ({
  initialTab,
  city,
  player,
  myTeam,
  onCreateTeam,
  onRequestJoin,
  onAcceptRequest,
  onRejectRequest,
  onKickMember,
  onPromoteHelper,
  onTransferCaptain,
  onLeaveTeam,
  onAddSlingshotSlot,
  onInvitePlayer,
  onSetBuildMode,
  onSetBlueprint,
  onSaveCustomBlueprint,
  onDeleteCustomBlueprint,
  onSendChat,
  onResetProject,
  onDeleteTeam,
  onBuyMaterial,
  onClaimMilestoneReward,
  onEnterArena,
  onOpenCityMap,
  onBackToMenu,
}) => {
  const [tab, setTab] = useState<'teams' | 'create' | 'manage' | 'leaderboard'>(
    initialTab === 'manage' && !myTeam ? 'teams' : initialTab,
  );
  const [teamSearch, setTeamSearch] = useState('');
  const [teamFilter, setTeamFilter] = useState<'all' | 'open' | 'spots'>('all');
  const [shopOpen, setShopOpen] = useState(false);
  const [teamName, setTeamName] = useState('СтройОтряд');
  const [emblem, setEmblem] = useState('home');
  const [color, setColor] = useState(PLAYER_COLORS[0]);
  const [openJoin, setOpenJoin] = useState(true);
  const [blueprintId, setBlueprintId] = useState('cottage');
  const [buildMode, setBuildMode] = useState<BuildMode>('free');
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [kickConfirm, setKickConfirm] = useState<{
    playerId: string;
    name: string;
  } | null>(null);
  const [projectModal, setProjectModal] = useState<'reset' | 'delete' | null>(null);
  const [resetBlueprintChoice, setResetBlueprintChoice] = useState<string>('free');
  const [previewBlueprint, setPreviewBlueprint] = useState<BlueprintDef | null>(null);
  const [editorInitialBlueprint, setEditorInitialBlueprint] = useState<CustomBlueprint | null | undefined>(undefined);

  const isCaptain = myTeam?.captainId === player.id;
  const isCreator = Boolean(
    myTeam && (myTeam.creatorUid ? myTeam.creatorUid === player.id : myTeam.captainId === player.id),
  );

  useEffect(() => {
    setTab(initialTab === 'manage' && !myTeam ? 'teams' : initialTab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTab]);
  const myMember = myTeam?.members.find((m) => m.id === player.id);
  const canAccept = isCaptain || myMember?.role === 'helper';
  const myTeamCaptain = myTeam?.members.find((m) => m.id === myTeam.captainId || m.role === 'captain');
  const myTeamBp = myTeam ? getBlueprintById(myTeam.blueprintId, myTeam.customBlueprints) : null;
  const myTeamBpProg = myTeam
    ? getBlueprintSlotProgress(myTeam.blueprintId, myTeam.blocks, myTeam.customBlueprints)
    : null;

  // Deduplicate teams strictly by ID and filter out empty 0-member ghosts
  const activeTeams = React.useMemo(() => {
    const map = new Map<string, TeamData>();
    for (const t of city.teams) {
      if (t.members.length === 0 && t.captainId !== player.id) continue;
      if (!map.has(t.id)) map.set(t.id, t);
    }
    return Array.from(map.values());
  }, [city.teams, player.id]);

  const filteredTeams = React.useMemo(() => {
    const q = teamSearch.trim().toLowerCase();
    return activeTeams.filter((t) => {
      if (teamFilter === 'open' && !t.openJoin) return false;
      if (teamFilter === 'spots' && t.members.length >= t.slingshotSlots.length) return false;
      if (!q) return true;
      const capName = (
        t.creatorName ||
        t.members.find((m) => m.id === t.captainId || m.role === 'captain')?.name ||
        ''
      ).toLowerCase();
      return t.name.toLowerCase().includes(q) || capName.includes(q);
    });
  }, [activeTeams, teamSearch, teamFilter]);

  const sortedTeams = [...activeTeams].sort((a, b) => b.score - a.score);

  const showNotice = (msg: string) => {
    setErrorMsg('');
    setStatusMsg(msg);
    window.setTimeout(() => setStatusMsg(''), 2800);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = teamName.trim();
    if (trimmed.length < 2) {
      setErrorMsg('Название команды должно содержать минимум 2 символа.');
      return;
    }
    if (submitting) return;
    setErrorMsg('');
    setSubmitting(true);
    try {
      const newId = await onCreateTeam({
        name: trimmed,
        emblem,
        color,
        openJoin,
        blueprintId,
        buildMode,
      });
      setTab('manage');
      onEnterArena(newId);
    } catch (err) {
      setErrorMsg(
        err instanceof Error && err.message
          ? `Не удалось создать команду: ${err.message}`
          : 'Не удалось создать команду. Проверьте подключение и права Firestore.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const availableExtraSlots = myTeam
    ? EXTRA_SLINGSHOT_CANDIDATES.filter(
        (cand) => !myTeam.slingshotSlots.some((s) => s.id === cand.id),
      )
    : [];

  const invitablePlayers = myTeam
    ? city.onlinePlayers.filter(
        (op) => op.uid !== player.id && !myTeam.members.some((m) => m.id === op.uid),
      )
    : [];

  return (
    <div className="min-h-screen bg-gradient-to-b from-[#75C5FA] via-[#B4E3FC] to-[#5AB949] p-4 sm:p-6 flex flex-col">
      <header className="max-w-[1160px] w-full mx-auto flex flex-wrap items-center justify-between gap-3 mb-5">
        <div className="flex items-center gap-2.5">
          <button
            onClick={onBackToMenu}
            className="px-4 py-2.5 rounded-2xl bg-[#F5E8D0] border-2 border-white text-[#7548E8] font-display font-extrabold text-sm flex items-center gap-2 shadow-[0_4px_0_rgba(117,72,232,0.2)] cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Меню</span>
          </button>

          <h1 className="font-display text-2xl sm:text-3xl font-black text-white drop-shadow-[0_3px_0_#4C24B5]">
            Команды и Стройплощадки
          </h1>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={() => setShopOpen(true)}
            className="px-4 py-2.5 rounded-2xl bg-[#FFB83D] border-2 border-white text-[#3B1805] font-display font-black text-sm flex items-center gap-2 shadow-[0_4px_0_#C97C10] cursor-pointer"
          >
            <ShoppingBag className="w-4 h-4" />
            <span>Магазин</span>
          </button>

          <button
            onClick={onOpenCityMap}
            className="px-4 py-2.5 rounded-2xl bg-[#48C9D8] border-2 border-white text-[#161038] font-display font-extrabold text-sm flex items-center gap-2 shadow-[0_4px_0_#208C9B] cursor-pointer"
          >
            <MapIcon className="w-4 h-4" />
            <span>Карта города</span>
          </button>

          {myTeam && (
            <button
              onClick={() => onEnterArena(myTeam.id)}
              className="px-5 py-2.5 rounded-2xl bg-[#B7F542] border-2 border-white text-[#7548E8] font-display font-black text-sm shadow-[0_4px_0_#7EB81B] cursor-pointer"
            >
              К рогатке!
            </button>
          )}
        </div>
      </header>

      {statusMsg && (
        <div className="max-w-[1160px] w-full mx-auto mb-3 px-4 py-2.5 rounded-2xl bg-[#7548E8] text-white font-display font-bold text-xs text-center shadow">
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div className="max-w-[1160px] w-full mx-auto mb-3 px-4 py-2.5 rounded-2xl bg-rose-100 border border-rose-300 text-rose-800 font-display font-bold text-xs text-center shadow">
          {errorMsg}
        </div>
      )}

      <main className="max-w-[1160px] w-full mx-auto flex-1 bg-[#F5E8D0]/[0.96] border-4 border-white rounded-3xl shadow-[0_10px_0_#542DC2] overflow-hidden flex flex-col">
        <div className="bg-[#7548E8] p-3 flex flex-wrap gap-2">
          <button
            onClick={() => setTab('teams')}
            className={`px-4 py-2 rounded-xl font-display font-extrabold text-xs sm:text-sm cursor-pointer ${
              tab === 'teams' ? 'bg-[#B7F542] text-[#7548E8]' : 'bg-white/15 text-white'
            }`}
          >
            Выбор команды ({activeTeams.length})
          </button>
          <button
            onClick={() => setTab('create')}
            className={`px-4 py-2 rounded-xl font-display font-extrabold text-xs sm:text-sm cursor-pointer ${
              tab === 'create' ? 'bg-[#B7F542] text-[#7548E8]' : 'bg-white/15 text-white'
            }`}
          >
            Создать команду
          </button>
          {myTeam && (
            <button
              onClick={() => setTab('manage')}
              className={`px-4 py-2 rounded-xl font-display font-extrabold text-xs sm:text-sm cursor-pointer ${
                tab === 'manage' ? 'bg-[#B7F542] text-[#7548E8]' : 'bg-white/15 text-white'
              }`}
            >
              Моя команда ({myTeam.members.length}/{myTeam.slingshotSlots.length})
            </button>
          )}
          <button
            onClick={() => setTab('leaderboard')}
            className={`px-4 py-2 rounded-xl font-display font-extrabold text-xs sm:text-sm cursor-pointer ${
              tab === 'leaderboard' ? 'bg-[#B7F542] text-[#7548E8]' : 'bg-white/15 text-white'
            }`}
          >
            Рейтинг города
          </button>
        </div>

        <div className="p-5 sm:p-6 flex-1 overflow-y-auto thin-scroll">
          {/* 1. TEAMS BROWSER */}
          {tab === 'teams' && (
            <>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div className="relative flex-1 min-w-[230px]">
                  <Search className="w-4 h-4 text-[#7548E8] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={teamSearch}
                    onChange={(e) => setTeamSearch(e.target.value)}
                    placeholder="Поиск команды по названию или создателю..."
                    className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-white border-2 border-[#7548E8]/20 text-sm font-bold text-[#2E1065] placeholder:text-slate-400 focus:outline-none focus:border-[#7548E8]"
                  />
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {[
                    { id: 'all', label: `Все (${activeTeams.length})` },
                    { id: 'open', label: 'Открыт набор' },
                    { id: 'spots', label: 'Есть места' },
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setTeamFilter(f.id as 'all' | 'open' | 'spots')}
                      className={`px-3 py-2 rounded-xl font-display font-extrabold text-xs cursor-pointer ${
                        teamFilter === f.id
                          ? 'bg-[#7548E8] text-white'
                          : 'bg-white text-[#2E1065] border border-[#7548E8]/15'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {activeTeams.length === 0 ? (
                <div className="text-center py-12 space-y-4">
                  <p className="font-display font-bold text-base text-[#2E1065]">
                    Активных команд пока нет. Создайте первую команду и начните стройку!
                  </p>
                  <button
                    onClick={() => setTab('create')}
                    className="px-6 py-3 rounded-2xl bg-[#FFB83D] text-[#3B1805] font-display font-black text-sm shadow-[0_4px_0_#C97C10] cursor-pointer"
                  >
                    Создать команду
                  </button>
                </div>
              ) : filteredTeams.length === 0 ? (
                <div className="text-center py-12 space-y-3 bg-white/75 rounded-2xl">
                  <p className="font-display font-bold text-sm text-[#2E1065]">
                    По вашему запросу команд не найдено.
                  </p>
                  <button
                    onClick={() => {
                      setTeamSearch('');
                      setTeamFilter('all');
                    }}
                    className="px-4 py-2 rounded-xl bg-[#7548E8] text-white font-display font-bold text-xs cursor-pointer"
                  >
                    Сбросить фильтры
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {filteredTeams.map((t) => {
                    const isMine = myTeam?.id === t.id;
                    const requested = t.joinRequests.some((r) => r.playerId === player.id);
                    const captainMember = t.members.find(
                      (m) => m.id === t.captainId || m.role === 'captain',
                    );
                    const creatorLabel = t.creatorName || captainMember?.name || 'Строитель';
                    const isFull = t.members.length >= t.slingshotSlots.length;
                    const statusBadge = isFull
                      ? { label: 'Набор закрыт (мест нет)', cls: 'bg-slate-200 text-slate-600' }
                      : t.openJoin
                        ? { label: 'Открыт набор', cls: 'bg-emerald-100 text-emerald-800' }
                        : { label: 'Набор по заявке', cls: 'bg-amber-100 text-amber-800' };
                    const createdLabel =
                      t.createdAt > 0
                        ? new Date(t.createdAt).toLocaleString('ru-RU', {
                            day: '2-digit',
                            month: '2-digit',
                            year: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : 'Только что';
                    const bpDef = getBlueprintById(t.blueprintId, t.customBlueprints);
                    return (
                      <div
                        key={t.id}
                        className={`rounded-2xl border-2 p-4 flex flex-col justify-between gap-4 ${
                          isMine ? 'bg-white border-[#7548E8]' : 'bg-white/85 border-white'
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2 mb-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span
                                className="w-4 h-4 rounded-full shrink-0"
                                style={{ backgroundColor: t.color }}
                              />
                              <h3 className="font-display font-black text-base text-[#2E1065] truncate">
                                {t.name}
                              </h3>
                            </div>
                            <span className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold shrink-0 ${statusBadge.cls}`}>
                              {statusBadge.label}
                            </span>
                          </div>

                          <div className="text-xs text-slate-600 space-y-1 tabular-nums">
                            <div className="flex items-center gap-1.5 font-bold text-[#2E1065]">
                              <Crown className="w-3.5 h-3.5 text-[#FFB83D] shrink-0" />
                              <span className="truncate">
                                Создатель: {creatorLabel}
                              </span>
                            </div>
                            <div>
                              Дата создания: <span className="font-semibold text-[#2E1065]">{createdLabel}</span>
                            </div>
                            <div>
                              Участники: <span className="font-bold text-[#2E1065]">{t.members.length}/{t.slingshotSlots.length}</span> · В сети:{' '}
                              {
                                t.members.filter((m) => {
                                  const pr = t.presence?.find((p) => p.uid === m.id);
                                  return pr ? pr.status === 'in_game' : m.online;
                                }).length
                              }{' '}
                              · Участок #{t.plotIndex + 1}
                            </div>
                            <div>
                              Чертёж: <span className="font-bold text-[#7548E8]">{bpDef.name}</span> · Ур. {t.level}
                            </div>
                            <div>
                              Блоков: {t.blocks.filter((b) => b.onPlot).length} · Баланс команды: {t.score} очк.
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          {isMine ? (
                            <button
                              onClick={() => onEnterArena(t.id)}
                              className="flex-1 py-2.5 rounded-xl bg-[#B7F542] text-[#7548E8] font-display font-black text-xs shadow-[0_3px_0_#7EB81B] cursor-pointer"
                            >
                              Перейти к стройке
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={async () => {
                                if (submitting || isFull) return;
                                setErrorMsg('');
                                setSubmitting(true);
                                try {
                                  const msg = await onRequestJoin(t.id);
                                  if (typeof msg === 'string') showNotice(msg);
                                  else if (t.openJoin) {
                                    showNotice(`Вы вступили в команду «${t.name}»!`);
                                    setTab('manage');
                                  } else {
                                    showNotice('Заявка отправлена капитану команды!');
                                  }
                                } catch (err) {
                                  setErrorMsg(
                                    err instanceof Error && err.message
                                      ? err.message
                                      : 'Не удалось обработать запрос на вступление.',
                                  );
                                } finally {
                                  setSubmitting(false);
                                }
                              }}
                              disabled={requested || submitting || (isFull && t.openJoin)}
                              className={`flex-1 py-2.5 rounded-xl font-display font-extrabold text-xs cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                                requested || (isFull && t.openJoin)
                                  ? 'bg-slate-200 text-slate-500'
                                  : 'bg-[#7548E8] text-white shadow-[0_3px_0_#4C24B5]'
                              }`}
                            >
                              {requested
                                ? 'Заявка отправлена'
                                : isFull && t.openJoin
                                  ? 'Мест нет'
                                  : t.openJoin
                                    ? 'Вступить в команду'
                                    : 'Подать заявку'}
                            </button>
                          )}
                          <button
                            onClick={() => onEnterArena(t.id)}
                            className="px-3 py-2.5 rounded-xl bg-[#48C9D8] text-[#161038] font-display font-extrabold text-xs cursor-pointer"
                          >
                            Осмотреть
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {/* 2. CREATE TEAM */}
          {tab === 'create' && (
            <form onSubmit={handleCreateSubmit} className="max-w-xl mx-auto space-y-4">
              <div>
                <label className="block text-xs font-extrabold text-[#2E1065] mb-1">
                  Название команды
                </label>
                <input
                  type="text"
                  value={teamName}
                  onChange={(e) => setTeamName(e.target.value)}
                  minLength={2}
                  maxLength={32}
                  required
                  className="w-full px-4 py-3 rounded-2xl bg-white border-2 border-[#7548E8]/25 font-bold text-base sm:text-sm focus:outline-none focus:border-[#7548E8]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-extrabold text-[#2E1065] mb-1">
                    Чертёж дома
                  </label>
                  <select
                    value={blueprintId}
                    onChange={(e) => setBlueprintId(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl bg-white border border-[#7548E8]/25 font-bold text-xs"
                  >
                    {BLUEPRINT_TEMPLATES.map((bp) => (
                      <option key={bp.id} value={bp.id}>
                        {bp.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-extrabold text-[#2E1065] mb-1">
                    Режим строительства
                  </label>
                  <select
                    value={buildMode}
                    onChange={(e) => setBuildMode(e.target.value as BuildMode)}
                    className="w-full px-3 py-2.5 rounded-xl bg-white border border-[#7548E8]/25 font-bold text-xs"
                  >
                    <option value="free">Свободный (все одновременно)</option>
                    <option value="turn_based">По очереди</option>
                  </select>
                </div>
              </div>

              <div>
                <span className="block text-xs font-extrabold text-[#2E1065] mb-2">
                  Эмблема команды
                </span>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  {TEAM_EMBLEMS.map((em) => (
                    <button
                      type="button"
                      key={em.id}
                      onClick={() => setEmblem(em.id)}
                      className={`py-2 px-2 rounded-xl border-2 text-xs font-extrabold cursor-pointer ${
                        emblem === em.id
                          ? 'bg-[#B7F542] border-[#7548E8] text-[#7548E8]'
                          : 'bg-white border-white text-slate-700'
                      }`}
                    >
                      {em.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="block text-xs font-extrabold text-[#2E1065] mb-2">
                  Фирменный цвет участка
                </span>
                <div className="flex gap-2.5 flex-wrap">
                  {PLAYER_COLORS.map((clr) => (
                    <button
                      type="button"
                      key={clr}
                      onClick={() => setColor(clr)}
                      className={`w-9 h-9 rounded-full cursor-pointer ${
                        color === clr ? 'ring-3 ring-[#7548E8] ring-offset-2' : ''
                      }`}
                      style={{ backgroundColor: clr }}
                    />
                  ))}
                </div>
              </div>

              <label className="flex items-center gap-2.5 text-sm font-bold text-[#2E1065] cursor-pointer">
                <input
                  type="checkbox"
                  checked={openJoin}
                  onChange={(e) => setOpenJoin(e.target.checked)}
                  className="w-4 h-4 accent-[#7548E8]"
                />
                <span>Открытое вступление (игроки присоединяются сразу без заявки)</span>
              </label>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3.5 rounded-2xl bg-[#FFB83D] hover:bg-[#FFCA63] text-[#3B1805] font-display font-black text-base shadow-[0_5px_0_#C97C10] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-70 disabled:cursor-wait"
              >
                <Plus className="w-5 h-5" />
                <span>
                  {submitting ? 'Создаём команду и участок...' : 'Создать команду (4 рогатки по углам)'}
                </span>
              </button>
            </form>
          )}

          {/* 3. MANAGE MY TEAM, SLINGSHOT EXPANSION & INVITES */}
          {tab === 'manage' && myTeam && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 space-y-4">
                <div className="bg-white rounded-2xl p-4 border border-[#7548E8]/15 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-display font-black text-xl text-[#2E1065]">
                        {myTeam.name}
                      </h2>
                      {isCaptain ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#FFB83D]/25 border border-[#FFB83D] text-[#8A4F00] font-display font-black text-[11px]">
                          <Crown className="w-3 h-3 text-[#D97706]" />
                          <span>ВЫ КАПИТАН</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-700 font-display font-extrabold text-[11px]">
                          <span>Капитан: {myTeamCaptain?.name ?? '—'}</span>
                        </span>
                      )}
                    </div>
                    <p className="text-xs font-semibold text-slate-600 tabular-nums mt-0.5">
                      Участок #{myTeam.plotIndex + 1} · Очков команды: {myTeam.score} · Рогаток: {myTeam.slingshotSlots.length}
                    </p>
                    <p className="text-[10px] font-mono text-slate-400 mt-0.5">
                      Команда: {myTeam.id}
                      {myTeam.projectId ? ` · Проект: ${myTeam.projectId}` : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    {isCaptain && (
                      <button
                        onClick={() =>
                          onSetBuildMode(
                            myTeam.id,
                            myTeam.buildMode === 'free' ? 'turn_based' : 'free',
                          )
                        }
                        className="px-3 py-2 rounded-xl bg-[#7548E8] text-white font-display font-extrabold text-xs cursor-pointer"
                      >
                        {myTeam.buildMode === 'turn_based'
                          ? 'Режим: По очереди'
                          : 'Режим: Свободный'}
                      </button>
                    )}

                    <button
                      onClick={async () => {
                        await onLeaveTeam(myTeam.id);
                        setTab('teams');
                      }}
                      className="px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-[#D95B4D] font-display font-extrabold text-xs flex items-center gap-1.5 cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Покинуть</span>
                    </button>
                  </div>
                </div>

                {/* Team Blueprint Studio & Active Project Card */}
                {myTeamBp && (
                  <div className="bg-white/95 rounded-2xl p-4 border border-[#7548E8]/15 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-[11px] font-extrabold text-[#7548E8] uppercase flex items-center gap-1.5">
                          <Compass className="w-3.5 h-3.5" />
                          <span>Чертёж стройки</span>
                        </div>
                        <div className="font-display font-black text-base text-[#2E1065]">
                          {myTeamBp.name}
                          {myTeamBp.slots.length > 0 && myTeamBpProg && (
                            <span className="ml-2 text-xs font-mono font-extrabold text-[#059669]">
                              {myTeamBpProg.filled}/{myTeamBpProg.total} слотов · Этап {myTeamBpProg.activeStage}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {myTeamBp.slots.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setPreviewBlueprint(myTeamBp)}
                            className="px-3 py-1.5 rounded-xl bg-[#48C9D8]/20 hover:bg-[#48C9D8]/35 text-[#161038] font-display font-extrabold text-xs flex items-center gap-1.5 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5 text-[#0E7490]" />
                            <span>Посмотреть чертёж</span>
                          </button>
                        )}
                        {onSaveCustomBlueprint && (
                          <button
                            type="button"
                            onClick={() => setEditorInitialBlueprint(null)}
                            className="px-3 py-1.5 rounded-xl bg-[#B7F542] hover:bg-[#CAFA66] text-[#2E1065] font-display font-black text-xs flex items-center gap-1.5 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5 text-[#7548E8]" />
                            <span>Создать свой чертёж</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {isCaptain && onSetBlueprint ? (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <span className="text-[11px] font-bold text-slate-600">
                          Сменить активный чертёж:
                        </span>
                        <select
                          value={myTeam.blueprintId}
                          onChange={(e) => void onSetBlueprint(myTeam.id, e.target.value)}
                          className="px-3 py-1.5 rounded-xl bg-[#F5E8D0]/60 border border-[#7548E8]/25 font-bold text-xs text-[#2E1065]"
                        >
                          {BLUEPRINT_TEMPLATES.map((bp) => (
                            <option key={bp.id} value={bp.id}>
                              {bp.name} ({bp.slots.length} эл.)
                            </option>
                          ))}
                          {(myTeam.customBlueprints ?? []).map((cb) => (
                            <option key={cb.id} value={cb.id}>
                              ★ {cb.name} ({cb.slots.length} эл.)
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : (
                      <div className="text-[11px] font-semibold text-slate-500">
                        Активный чертёж стройки выбирает только капитан ({myTeamCaptain?.name ?? 'капитан'}). Вы можете осмотреть его в 3D или предложить свой вариант в редакторе.
                      </div>
                    )}

                    {(myTeam.customBlueprints?.length ?? 0) > 0 && (
                      <div className="pt-1 space-y-1.5">
                        <div className="text-[10px] font-extrabold text-slate-500 uppercase">
                          Командные чертежи ({myTeam.customBlueprints?.length})
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {(myTeam.customBlueprints ?? []).map((cb) => (
                            <div
                              key={cb.id}
                              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-xs font-bold ${
                                myTeam.blueprintId === cb.id
                                  ? 'bg-[#7548E8] text-white border-[#7548E8]'
                                  : 'bg-[#F5E8D0]/60 text-[#2E1065] border-[#7548E8]/15'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => setPreviewBlueprint(cb)}
                                className="hover:underline cursor-pointer"
                                title="Посмотреть в 3D"
                              >
                                {cb.name} ({cb.slots.length})
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditorInitialBlueprint(cb)}
                                className="opacity-80 hover:opacity-100 cursor-pointer"
                                title="Редактировать"
                              >
                                <Pencil className="w-3 h-3" />
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Members & Assigned Slingshots */}
                <div className="space-y-2.5">
                  <div className="text-xs font-extrabold text-[#7548E8] uppercase">
                    Участники и позиции рогаток ({myTeam.members.length})
                  </div>
                  {myTeam.members.map((m) => {
                    const slot = myTeam.slingshotSlots.find((s) => s.id === m.slingshotSlotId);
                    const memberIsCaptain = m.role === 'captain' || m.id === myTeam.captainId;
                    const memberIsHelper = !memberIsCaptain && m.role === 'helper';
                    const livePresence = myTeam.presence?.find((p) => p.uid === m.id);
                    const liveStatus =
                      livePresence?.status ?? (m.online ? 'in_game' : 'offline');
                    const statusLabel =
                      liveStatus === 'in_game'
                        ? 'В игре'
                        : liveStatus === 'connecting'
                          ? 'Подключается'
                          : 'Не в сети';
                    const statusClass =
                      liveStatus === 'in_game'
                        ? 'bg-[#B7F542]/45 text-[#14532D]'
                        : liveStatus === 'connecting'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-slate-100 text-slate-500';
                    const dotClass =
                      liveStatus === 'in_game'
                        ? 'bg-[#22C55E]'
                        : liveStatus === 'connecting'
                          ? 'bg-amber-400'
                          : 'bg-slate-400';
                    return (
                      <div
                        key={m.id}
                        className={`rounded-2xl p-3 flex flex-wrap items-center justify-between gap-3 border ${
                          memberIsCaptain
                            ? 'bg-amber-50/90 border-amber-300'
                            : 'bg-white/90 border-transparent'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <PlayerAvatar avatarId={m.avatarId} color={m.color} size={38} />
                          <div className="min-w-0">
                            <div className="font-display font-extrabold text-sm text-[#2E1065] flex flex-wrap items-center gap-1.5">
                              <span className="truncate">{m.name}</span>
                              {memberIsCaptain ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FFB83D] text-[#3B1805] font-display font-black text-[10px]">
                                  <Crown className="w-3 h-3 shrink-0" />
                                  <span>КАПИТАН</span>
                                </span>
                              ) : memberIsHelper ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#48C9D8]/25 text-[#0E7490] font-display font-black text-[10px]">
                                  <Shield className="w-3 h-3 shrink-0" />
                                  <span>ПОМОЩНИК</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-display font-extrabold text-[10px]">
                                  УЧАСТНИК
                                </span>
                              )}
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-display font-extrabold text-[10px] ${statusClass}`}
                              >
                                <span className={`w-1.5 h-1.5 rounded-full ${dotClass}`} />
                                <span>{statusLabel}</span>
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                              {slot?.label ?? 'Рогатка'} · {m.score} б. · {m.blocksLaunched} бросков · {m.accuracyHits} точных
                              {livePresence?.lastAction ? ` · ${livePresence.lastAction}` : ''}
                            </div>
                          </div>
                        </div>

                        {isCaptain && m.id !== player.id && (
                          <div className="flex items-center gap-1.5">
                            <button
                              onClick={() => onPromoteHelper(myTeam.id, m.id)}
                              title="Назначить/снять помощника"
                              className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#7548E8] cursor-pointer"
                            >
                              <Shield className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => onTransferCaptain(myTeam.id, m.id)}
                              title="Передать капитанство"
                              className="p-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-[#C97C10] cursor-pointer"
                            >
                              <Crown className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => setKickConfirm({ playerId: m.id, name: m.name })}
                              title="Исключить участника"
                              className="p-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-[#D95B4D] cursor-pointer"
                            >
                              <UserMinus className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Expand Slingshot Positions (Captain) */}
                {isCaptain && availableExtraSlots.length > 0 && (
                  <div className="bg-white/90 rounded-2xl p-4 space-y-2.5">
                    <div className="text-xs font-extrabold text-[#7548E8] uppercase">
                      Расширить команду: добавить доп. рогатку на сторону участка
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {availableExtraSlots.slice(0, 8).map((cand) => (
                        <button
                          key={cand.id}
                          type="button"
                          disabled={submitting}
                          onClick={async () => {
                            if (submitting) return;
                            setSubmitting(true);
                            setErrorMsg('');
                            try {
                              await onAddSlingshotSlot(myTeam.id, cand);
                              showNotice(`Добавлена рогатка: ${cand.label}`);
                            } catch {
                              setErrorMsg('Не удалось добавить дополнительную рогатку.');
                            } finally {
                              setSubmitting(false);
                            }
                          }}
                          className="px-3 py-1.5 rounded-xl bg-[#B7F542]/70 hover:bg-[#B7F542] text-[#2E1065] font-display font-extrabold text-xs flex items-center gap-1 cursor-pointer disabled:opacity-60"
                        >
                          <Plus className="w-3.5 h-3.5 text-[#7548E8]" />
                          <span>{cand.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Captain & Creator Danger Zone: Reset Project / Delete Team */}
                {isCaptain || isCreator ? (
                  <div className="bg-rose-50/90 border-2 border-rose-200 rounded-2xl p-4 space-y-2.5">
                    <div className="text-xs font-extrabold text-[#9E2F23] uppercase">
                      Управление строительным проектом
                    </div>
                    <p className="text-[11px] text-slate-700 leading-relaxed">
                      При очистке проекта обнуляются блоки, чертёж, прогресс и игровые баллы капитана. Удалить команду полностью может только её создатель. Личные аккаунты участников сохраняются.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {isCaptain && (
                        <button
                          type="button"
                          onClick={() => {
                            setResetBlueprintChoice('free');
                            setProjectModal('reset');
                          }}
                          className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#FFB83D] hover:bg-[#FFCA63] text-[#3B1805] font-display font-extrabold text-xs flex items-center gap-1.5 cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Удалить проект и начать с нуля</span>
                        </button>
                      )}
                      {isCreator && (
                        <button
                          type="button"
                          onClick={() => setProjectModal('delete')}
                          className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#D95B4D] hover:bg-[#C24538] text-white font-display font-extrabold text-xs flex items-center gap-1.5 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Удалить команду</span>
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="bg-white/75 border border-[#7548E8]/15 rounded-2xl p-3.5 text-xs text-slate-600">
                    <span className="font-bold text-[#2E1065]">Права участника:</span> вы можете строить, общаться в чате и создавать чертежи для команды. Управление составом, рогатками и сброс проекта доступны только капитану ({myTeamCaptain?.name ?? 'капитану'}).
                  </div>
                )}
              </div>

              {/* Join Requests & Invite Registered Players */}
              <div className="lg:col-span-5 space-y-4">
                <div className="bg-white/90 rounded-2xl p-4 space-y-3">
                  <div className="text-xs font-extrabold text-[#7548E8] uppercase">
                    Заявки на вступление ({myTeam.joinRequests.length})
                  </div>
                  {myTeam.joinRequests.length === 0 ? (
                    <p className="text-xs text-slate-500">Новых заявок пока нет.</p>
                  ) : (
                    myTeam.joinRequests.map((req) => (
                      <div
                        key={req.playerId}
                        className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#F5E8D0]/60"
                      >
                        <div className="flex items-center gap-2">
                          <PlayerAvatar avatarId={req.avatarId} color={req.color} size={30} />
                          <span className="font-display font-bold text-xs text-[#2E1065]">
                            {req.playerName}
                          </span>
                        </div>
                        {canAccept && (
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={async () => {
                                setSubmitting(true);
                                setErrorMsg('');
                                try {
                                  await onAcceptRequest(myTeam.id, req.playerId);
                                  showNotice(`Игрок ${req.playerName} принят в команду!`);
                                } catch {
                                  setErrorMsg('Не удалось принять заявку. Проверьте свободные рогатки.');
                                } finally {
                                  setSubmitting(false);
                                }
                              }}
                              className="p-1.5 rounded-lg bg-[#B7F542] text-[#7548E8] cursor-pointer disabled:opacity-60"
                            >
                              <Check className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={async () => {
                                setSubmitting(true);
                                setErrorMsg('');
                                try {
                                  await onRejectRequest(myTeam.id, req.playerId);
                                } catch {
                                  setErrorMsg('Не удалось отклонить заявку.');
                                } finally {
                                  setSubmitting(false);
                                }
                              }}
                              className="p-1.5 rounded-lg bg-rose-100 text-[#D95B4D] cursor-pointer disabled:opacity-60"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>

                <div className="bg-white/90 rounded-2xl p-4 space-y-2.5">
                  <div className="text-xs font-extrabold text-[#7548E8] uppercase">
                    Пригласить зарегистрированных игроков ({invitablePlayers.length})
                  </div>
                  {invitablePlayers.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      Нет других свободных игроков в списке — позовите друзей по ссылке!
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-60 overflow-y-auto thin-scroll">
                      {invitablePlayers.map((op) => {
                        const freeSlot = myTeam.slingshotSlots.find((s) => !s.playerId);
                        return (
                          <div
                            key={op.uid}
                            className="flex items-center justify-between gap-2 text-xs py-1.5 px-2 rounded-xl bg-[#F5E8D0]/50"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <PlayerAvatar avatarId={op.avatarId} color={op.color} size={26} />
                              <div className="truncate">
                                <span className="font-bold text-[#2E1065]">{op.displayName}</span>
                                <span className="text-[10px] text-slate-500 ml-1.5">
                                  {op.online ? 'В сети' : 'Офлайн'}
                                </span>
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={!freeSlot || submitting}
                              onClick={async () => {
                                if (!freeSlot) return;
                                setSubmitting(true);
                                setErrorMsg('');
                                try {
                                  await onInvitePlayer(myTeam.id, op, freeSlot.id);
                                  showNotice(`Приглашение отправлено: ${op.displayName}`);
                                } catch {
                                  setErrorMsg('Не удалось отправить приглашение.');
                                } finally {
                                  setSubmitting(false);
                                }
                              }}
                              className="px-2.5 py-1 rounded-lg bg-[#7548E8] disabled:bg-slate-300 text-white font-display font-extrabold text-[11px] flex items-center gap-1 cursor-pointer shrink-0"
                            >
                              <UserPlus className="w-3 h-3" />
                              <span>Позвать</span>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 4. LEADERBOARD */}
          {tab === 'leaderboard' && (
            <div className="space-y-3">
              {sortedTeams.length === 0 ? (
                <p className="text-xs text-slate-600 text-center py-8">
                  Рейтинг появится после создания команд.
                </p>
              ) : (
                sortedTeams.map((t, idx) => (
                  <div
                    key={t.id}
                    className="bg-white/90 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="font-mono font-black text-base text-[#7548E8] w-6 tabular-nums">
                        #{idx + 1}
                      </span>
                      <span
                        className="w-4 h-4 rounded-full shrink-0"
                        style={{ backgroundColor: t.color }}
                      />
                      <div className="min-w-0">
                        <div className="font-display font-black text-base text-[#2E1065] truncate">
                          {t.name}
                        </div>
                        <div className="text-xs text-slate-500 tabular-nums">
                          Ур. {t.level} · {t.blocks.filter((b) => b.onPlot).length} бл. ·{' '}
                          {t.completedHouse ? 'Дом сдан' : 'Идёт стройка'}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 tabular-nums">
                      <span className="text-xs font-bold text-[#D95B4D] flex items-center gap-1">
                        <Heart className="w-3.5 h-3.5" /> {t.likes.length}
                      </span>
                      <span className="text-xs font-bold text-[#7548E8] flex items-center gap-1">
                        <ThumbsUp className="w-3.5 h-3.5" /> {t.votes.length}
                      </span>
                      <span className="font-mono font-black text-sm text-[#2E1065]">
                        {t.score} очк.
                      </span>
                      <button
                        onClick={() => onEnterArena(t.id)}
                        className="px-3.5 py-2 rounded-xl bg-[#48C9D8] text-[#161038] font-display font-extrabold text-xs cursor-pointer"
                      >
                        Посетить
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </main>

      {kickConfirm && myTeam && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-[#F5E8D0] border-4 border-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <h3 className="font-display font-black text-lg text-[#2E1065]">
              Исключить игрока {kickConfirm.name}?
            </h3>
            <p className="text-sm text-slate-700 leading-relaxed">
              Игрок покинет команду, но все построенные им части дома останутся собственностью команды и сохранятся на участке.
            </p>
            <div className="flex justify-end gap-3">
              <button
                onClick={() => setKickConfirm(null)}
                className="px-4 py-2 rounded-xl bg-white font-display font-bold text-sm text-slate-700 cursor-pointer"
              >
                Отмена
              </button>
              <button
                onClick={() => {
                  onKickMember(myTeam.id, kickConfirm.playerId);
                  setKickConfirm(null);
                }}
                className="px-4 py-2 rounded-xl bg-[#D95B4D] text-white font-display font-extrabold text-sm cursor-pointer"
              >
                Подтвердить исключение
              </button>
            </div>
          </div>
        </div>
      )}

      {projectModal && myTeam && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-[#F5E8D0] border-4 border-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-2 text-[#D95B4D]">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h3 className="font-display font-black text-lg text-[#2E1065]">
                {projectModal === 'reset'
                  ? 'Очистить проект и начать заново?'
                  : `Удалить команду «${myTeam.name}»?`}
              </h3>
            </div>

            {projectModal === 'reset' ? (
              <div className="space-y-3">
                <ul className="list-disc pl-4 text-xs text-slate-700 space-y-1">
                  <li>Все установленные блоки, текущий чертёж и прогресс строительства будут удалены.</li>
                  <li>Площадка станет пустой.</li>
                  <li>
                    <strong>Накопленные игровые баллы капитана обнулятся до 0.</strong>
                  </li>
                  <li>Личные аккаунты и данные сокомандников сохраняются.</li>
                </ul>
                <div>
                  <label className="block text-xs font-extrabold text-[#2E1065] mb-1">
                    Режим новой пустой площадки
                  </label>
                  <select
                    value={resetBlueprintChoice}
                    onChange={(e) => setResetBlueprintChoice(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#7548E8]/25 font-bold text-xs"
                  >
                    {BLUEPRINT_TEMPLATES.map((bp) => (
                      <option key={bp.id} value={bp.id}>
                        {bp.name}
                      </option>
                    ))}
                    {(myTeam.customBlueprints ?? []).map((cb) => (
                      <option key={cb.id} value={cb.id}>
                        ★ {cb.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ) : (
              <p className="text-sm text-slate-700 leading-relaxed">
                Команда «{myTeam.name}», её стройплощадка и история постройки будут удалены безвозвратно. Личные аккаунты участников сохранятся.
              </p>
            )}

            <div className="flex justify-end gap-2.5">
              <button
                disabled={submitting}
                onClick={() => setProjectModal(null)}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-white font-display font-bold text-sm text-slate-700 cursor-pointer"
              >
                Отмена
              </button>
              <button
                disabled={submitting}
                onClick={async () => {
                  setSubmitting(true);
                  setErrorMsg('');
                  try {
                    if (projectModal === 'reset') {
                      await onResetProject(myTeam.id, resetBlueprintChoice);
                      setProjectModal(null);
                      showNotice('Проект очищен! Участок готов к новой стройке.');
                    } else {
                      await onDeleteTeam(myTeam.id);
                      setProjectModal(null);
                      setTab('teams');
                      showNotice('Команда удалена.');
                    }
                  } catch (err) {
                    setErrorMsg(
                      err instanceof Error && err.message
                        ? err.message
                        : 'Не удалось выполнить действие.',
                    );
                  } finally {
                    setSubmitting(false);
                  }
                }}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-[#D95B4D] text-white font-display font-black text-sm cursor-pointer disabled:opacity-60"
              >
                {submitting
                  ? 'Выполняем...'
                  : projectModal === 'reset'
                    ? 'Сбросить проект'
                    : 'Удалить команду'}
              </button>
            </div>
          </div>
        </div>
      )}

      {previewBlueprint && myTeam && myTeamBpProg && (
        <BlueprintPreview3DModal
          blueprint={previewBlueprint}
          team={myTeam}
          isCaptain={Boolean(isCaptain)}
          filledSlotIds={myTeamBpProg.filledSlotIds}
          onSelectForBuild={
            isCaptain && onSetBlueprint
              ? async (bpId) => {
                  await onSetBlueprint(myTeam.id, bpId);
                  setPreviewBlueprint(null);
                  showNotice('Активный чертёж обновлён!');
                }
              : undefined
          }
          onEditCustom={
            (myTeam.customBlueprints ?? []).some((c) => c.id === previewBlueprint.id)
              ? () => {
                  const found = (myTeam.customBlueprints ?? []).find(
                    (c) => c.id === previewBlueprint.id,
                  );
                  if (found) {
                    setPreviewBlueprint(null);
                    setEditorInitialBlueprint(found);
                  }
                }
              : undefined
          }
          onClose={() => setPreviewBlueprint(null)}
        />
      )}

      {editorInitialBlueprint !== undefined && myTeam && onSaveCustomBlueprint && onDeleteCustomBlueprint && onSetBlueprint && (
        <BlueprintEditor3D
          team={myTeam}
          player={player}
          isCaptain={Boolean(isCaptain)}
          teamChat={city.teamChats[myTeam.id] ?? []}
          initialBlueprint={editorInitialBlueprint}
          onSaveCustomBlueprint={onSaveCustomBlueprint}
          onDeleteCustomBlueprint={onDeleteCustomBlueprint}
          onActivateBlueprint={onSetBlueprint}
          onSendChat={onSendChat ?? (async () => {})}
          onClose={() => setEditorInitialBlueprint(undefined)}
        />
      )}

      {shopOpen && (
        <MaterialsShopModal
          team={myTeam}
          player={player}
          onBuyMaterial={onBuyMaterial}
          onClaimMilestoneReward={onClaimMilestoneReward}
          onClose={() => setShopOpen(false)}
        />
      )}
    </div>
  );
};
