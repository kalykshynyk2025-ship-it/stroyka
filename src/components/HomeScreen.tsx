import React, { useEffect, useState } from 'react';
import {
  Award,
  Check,
  Gift,
  History,
  Layers,
  Music,
  Settings,
  Target,
  User,
  UserPlus,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  AVATARS,
  MATERIALS_3D,
  PLAYER_COLORS,
  BUILDING_ELEMENTS,
} from '../../shared/catalog.ts';
import type {
  CityState,
  PlayerProfile,
  TeamData,
} from '../../shared/types.ts';
import { soundEngine } from '../utils/audio.ts';
import {
  Coin3DIcon,
  Icon3DCreateRoom,
  Icon3DFriends,
  Icon3DJoinRoom,
  Icon3DPlay,
  Icon3DSandbox,
  LogoTowerIcon,
} from './ArcadeUI.tsx';
import { PlayerAvatar } from './GameIcons.tsx';
import { MenuScene3D } from './MenuScene3D.tsx';

interface HomeScreenProps {
  profile: PlayerProfile;
  city: CityState | null;
  myTeam: TeamData | null;
  onUpdateProfile: (profile: PlayerProfile) => void;
  onPlaySlingshot: () => void;
  onQuickSandbox: () => void;
  onOpenTeams: (tab: 'teams' | 'create' | 'manage' | 'leaderboard') => void;
  onOpenCityMap: () => void;
}

type ModalKind =
  | null
  | 'settings'
  | 'profile'
  | 'daily'
  | 'rewards'
  | 'achievements'
  | 'collection'
  | 'results';

interface FriendEntry {
  id: string;
  name: string;
  avatarId: string;
  color: string;
  status: string;
  online: boolean;
  invited?: boolean;
}

const INITIAL_FRIENDS: FriendEntry[] = [
  {
    id: 'f1',
    name: 'Алина',
    avatarId: 'artist',
    color: '#7548E8',
    status: 'В сети',
    online: true,
  },
  {
    id: 'f2',
    name: 'Максим',
    avatarId: 'engineer',
    color: '#D95B4D',
    status: 'В лобби',
    online: true,
  },
  {
    id: 'f3',
    name: 'Даня',
    avatarId: 'pilot',
    color: '#48C9D8',
    status: 'Строит башню',
    online: true,
  },
  {
    id: 'f4',
    name: 'Соня',
    avatarId: 'captain',
    color: '#A96D43',
    status: 'Недавно была',
    online: false,
  },
];

const DAILY_TASKS = [
  {
    id: 'dt1',
    title: 'Архитектор дня',
    desc: 'Построй башню выше 6 метров',
    reward: 120,
    progress: '100%',
    ready: true,
  },
  {
    id: 'dt2',
    title: 'Командный дух',
    desc: 'Сыграй 1 матч в режиме «Строим вместе»',
    reward: 150,
    progress: '100%',
    ready: true,
  },
  {
    id: 'dt3',
    title: 'Точный запуск',
    desc: 'Отправь 5 элементов из рогатки на участок',
    reward: 90,
    progress: '3 / 5',
    ready: false,
  },
];

const ACHIEVEMENTS_LIST = [
  { id: 'a1', title: 'Небоскрёб', desc: 'Дом выше 7.5 метров', unlocked: true },
  { id: 'a2', title: 'Мастер сруба', desc: 'Здание только из дерева', unlocked: true },
  { id: 'a3', title: 'Крепкий фундамент', desc: 'Уложить 10 элементов без падений', unlocked: false },
  { id: 'a4', title: 'Градостроитель', desc: 'Завершить дом на общем участке', unlocked: false },
];

const RECENT_MATCHES = [
  { id: 'm1', mode: 'Командная стройка', height: '8.4 м', score: 420, result: 'Дом готов' },
  { id: 'm2', mode: 'Совместный район', height: '5.6 м', score: 310, result: 'Уложено 14 блоков' },
  { id: 'm3', mode: 'Свободная стройка', height: '6.2 м', score: 385, result: 'Крыша установлена' },
];

export const HomeScreen: React.FC<HomeScreenProps> = ({
  profile,
  city,
  myTeam,
  onUpdateProfile,
  onPlaySlingshot,
  onQuickSandbox,
  onOpenTeams,
  onOpenCityMap,
}) => {
  const [modal, setModal] = useState<ModalKind>(null);
  const [toastMsg, setToastMsg] = useState('');

  // Top Bar State
  const [coins, setCoins] = useState<number>(profile.coins || 1250);
  const [claimedIds, setClaimedIds] = useState<string[]>([]);
  const [soundMuted, setSoundMuted] = useState<boolean>(false);
  const [musicOn, setMusicOn] = useState<boolean>(false);
  const [graphicsQuality, setGraphicsQuality] = useState<'high' | 'balanced'>('high');
  const [friends, setFriends] = useState<FriendEntry[]>(INITIAL_FRIENDS);

  const playerLevel = profile.level || 7;
  const playerXpPct = 68;

  const showToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg(''), 2500);
  };

  useEffect(() => {
    return () => {
      soundEngine.setMusicEnabled(false);
    };
  }, []);

  const handleToggleSound = () => {
    const next = !soundMuted;
    setSoundMuted(next);
    soundEngine.setMuted(next);
    if (!next) soundEngine.playPlace(false);
  };

  const handleToggleMusic = () => {
    const next = !musicOn;
    setMusicOn(next);
    soundEngine.setMusicEnabled(next);
  };

  const handleClaimReward = (id: string, amount: number) => {
    if (claimedIds.includes(id)) return;
    setClaimedIds((prev) => [...prev, id]);
    setCoins((c) => c + amount);
    soundEngine.playChime();
    showToast(`Получено +${amount} монет!`);
  };

  const handleInviteFriend = (friendId: string, friendName: string) => {
    setFriends((prev) =>
      prev.map((f) => (f.id === friendId ? { ...f, invited: true } : f)),
    );
    soundEngine.playPlace(true);
    showToast(`Приглашение отправлено: ${friendName}`);
  };

  const handleCopyInviteLink = async () => {
    const url = window.location.origin;
    try {
      await navigator.clipboard.writeText(url);
      showToast('Ссылка на игру скопирована!');
    } catch {
      showToast('Скопируйте адрес из строки браузера');
    }
  };

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden flex flex-col justify-between select-none">
      {/* Living 3D Physics Arcade Background */}
      <MenuScene3D quality={graphicsQuality} />

      {/* Toast Notification */}
      {toastMsg && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-50 px-5 py-2.5 rounded-2xl bg-[#7548E8] text-white font-display font-bold text-sm shadow-[0_4px_0_#4F25B8]">
          {toastMsg}
        </div>
      )}

      {/* TOP BAR */}
      <header className="relative z-10 w-full px-3 sm:px-6 pt-3 sm:pt-4">
        <div className="max-w-[1360px] mx-auto flex flex-wrap items-center justify-between gap-3">
          {/* Top-Left: Logo + Player Avatar, Name & Level */}
          <div className="flex items-center gap-2.5 sm:gap-3.5">
            <div className="flex items-center gap-2.5 bg-[#F5E8D0]/[0.94] border-2 border-white/80 rounded-2xl px-3 py-1.5 shadow-[0_4px_0_rgba(117,72,232,0.22)]">
              <LogoTowerIcon size={36} />
              <span className="font-display text-xl sm:text-2xl font-black tracking-tight text-[#7548E8] whitespace-nowrap">
                БАШНЯ
              </span>
            </div>

            <button
              onClick={() => setModal('profile')}
              className="flex items-center gap-2.5 bg-[#F5E8D0]/[0.94] hover:bg-[#FAF1E0] border-2 border-white/80 rounded-2xl px-3 py-1.5 shadow-[0_4px_0_rgba(117,72,232,0.2)] transition-transform hover:scale-[1.02] active:translate-y-0.5 cursor-pointer"
            >
              <PlayerAvatar avatarId={profile.avatarId} color={profile.color} size={34} />
              <div className="text-left min-w-0">
                <div className="font-display text-sm font-extrabold text-[#2E1065] leading-tight truncate max-w-[110px] sm:max-w-[150px]">
                  {profile.name}
                </div>
                <div className="flex items-center gap-2 mt-0.5">
                  <span className="text-[11px] font-extrabold text-[#7548E8] tabular-nums">
                    Ур. {playerLevel}
                  </span>
                  <div className="w-14 h-2 bg-white/80 rounded-full overflow-hidden border border-[#7548E8]/25">
                    <div
                      className="h-full bg-[#B7F542] rounded-full"
                      style={{ width: `${playerXpPct}%` }}
                    />
                  </div>
                </div>
              </div>
            </button>

            {myTeam && (
              <button
                onClick={() => onOpenTeams('manage')}
                className="hidden md:flex items-center gap-2 bg-[#F5E8D0]/[0.94] hover:bg-[#FAF1E0] border-2 border-white/80 rounded-2xl px-3 py-1.5 shadow-[0_4px_0_rgba(117,72,232,0.2)] transition-transform hover:scale-[1.02] cursor-pointer"
              >
                <span
                  className="w-3.5 h-3.5 rounded-md border border-black/15"
                  style={{ backgroundColor: myTeam.color }}
                />
                <div className="text-left">
                  <div className="font-display text-xs font-black text-[#2E1065] leading-tight">
                    {myTeam.name}
                  </div>
                  <div className="text-[10px] font-bold text-[#7548E8]">
                    Участок #{myTeam.plotIndex + 1} · {myTeam.members.length} уч.
                  </div>
                </div>
              </button>
            )}
          </div>

          {/* Top-Right: Coins + Music + Sound + Settings + Profile */}
          <div className="flex items-center gap-2">
            {/* Coins Counter */}
            <button
              onClick={() => setModal('rewards')}
              title="Награды и монеты"
              className="flex items-center gap-2 bg-[#F5E8D0]/[0.94] hover:bg-[#FAF1E0] border-2 border-white/80 rounded-2xl px-3.5 py-2 shadow-[0_4px_0_rgba(117,72,232,0.2)] transition-transform hover:scale-[1.03] active:translate-y-0.5 cursor-pointer"
            >
              <Coin3DIcon size={24} />
              <span className="font-mono font-extrabold text-sm sm:text-base text-[#2E1065] tabular-nums">
                {coins.toLocaleString('ru-RU')}
              </span>
            </button>

            {/* Sound */}
            <button
              onClick={handleToggleSound}
              title={soundMuted ? 'Включить звуки' : 'Выключить звуки'}
              className={`w-11 h-11 rounded-2xl border-2 border-white/80 flex items-center justify-center shadow-[0_4px_0_rgba(117,72,232,0.2)] transition-transform hover:scale-105 active:translate-y-0.5 cursor-pointer ${
                soundMuted
                  ? 'bg-[#777B87] text-white'
                  : 'bg-[#F5E8D0]/[0.94] text-[#7548E8]'
              }`}
            >
              {soundMuted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
            </button>

            {/* Music */}
            <button
              onClick={handleToggleMusic}
              title={musicOn ? 'Выключить музыку' : 'Включить музыку'}
              className={`w-11 h-11 rounded-2xl border-2 border-white/80 flex items-center justify-center shadow-[0_4px_0_rgba(117,72,232,0.2)] transition-transform hover:scale-105 active:translate-y-0.5 cursor-pointer ${
                musicOn
                  ? 'bg-[#B7F542] text-[#7548E8]'
                  : 'bg-[#F5E8D0]/[0.94] text-[#7548E8]'
              }`}
            >
              <Music className="w-5 h-5" />
            </button>

            {/* Settings */}
            <button
              onClick={() => setModal('settings')}
              title="Настройки"
              className="w-11 h-11 rounded-2xl bg-[#F5E8D0]/[0.94] hover:bg-[#FAF1E0] border-2 border-white/80 text-[#7548E8] flex items-center justify-center shadow-[0_4px_0_rgba(117,72,232,0.2)] transition-transform hover:scale-105 active:translate-y-0.5 cursor-pointer"
            >
              <Settings className="w-5 h-5" />
            </button>

            {/* Profile */}
            <button
              onClick={() => setModal('profile')}
              title="Профиль игрока"
              className="w-11 h-11 rounded-2xl bg-[#7548E8] hover:bg-[#6638DB] border-2 border-white/70 text-white flex items-center justify-center shadow-[0_4px_0_#4A22B0] transition-transform hover:scale-105 active:translate-y-0.5 cursor-pointer"
            >
              <User className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* CENTER HERO VIEWPORT (Unobstructed view of the 3D Tower + Action Cluster anchored cleanly below) */}
      <main className="relative z-10 flex-1 flex flex-col justify-end items-center px-4 pb-3 pt-28 sm:pt-36 pointer-events-none">
        <div className="w-full max-w-[980px] flex flex-col items-center gap-3.5 pointer-events-auto">
          {/* Primary Main CTA: Large Lime 3D Button with Purple Text */}
          <button
            onClick={() => {
              soundEngine.playPlace(false);
              onPlaySlingshot();
            }}
            className="animate-play-pulse w-full max-w-[340px] sm:max-w-[380px] py-4 sm:py-4.5 px-8 rounded-3xl bg-gradient-to-b from-[#CAFA66] to-[#B7F542] border-2 border-white/90 shadow-[0_7px_0_#7EB81B,0_14px_28px_rgba(30,16,66,0.28)] flex items-center justify-center gap-3.5 cursor-pointer transition-all"
          >
            <Icon3DPlay />
            <span className="font-display text-2xl sm:text-3xl font-black tracking-wide text-[#7548E8]">
              ИГРАТЬ
            </span>
          </button>

          {/* 4 Secondary 3D Arcade Buttons */}
          <div className="w-full grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3.5">
            <button
              onClick={() => {
                soundEngine.playPlace(false);
                onOpenTeams('create');
              }}
              className="group rounded-2xl bg-gradient-to-b from-[#FFCA63] to-[#FFB83D] border-2 border-white/85 px-3.5 py-3 shadow-[0_5px_0_#C97C10,0_10px_20px_rgba(30,16,66,0.18)] hover:scale-[1.03] active:translate-y-[3px] active:shadow-[0_2px_0_#C97C10] transition-all flex items-center gap-2.5 cursor-pointer"
            >
              <Icon3DCreateRoom />
              <span className="font-display text-xs sm:text-sm font-extrabold text-[#3B1805] text-left leading-tight">
                СОЗДАТЬ КОМАНДУ
              </span>
            </button>

            <button
              onClick={() => {
                soundEngine.playPlace(false);
                onOpenTeams('teams');
              }}
              className="group rounded-2xl bg-gradient-to-b from-[#8A61F0] to-[#7548E8] border-2 border-white/75 px-3.5 py-3 shadow-[0_5px_0_#4C24B5,0_10px_20px_rgba(30,16,66,0.22)] hover:scale-[1.03] active:translate-y-[3px] active:shadow-[0_2px_0_#4C24B5] transition-all flex items-center gap-2.5 cursor-pointer"
            >
              <Icon3DJoinRoom />
              <span className="font-display text-xs sm:text-sm font-extrabold text-white text-left leading-tight">
                ВЫБРАТЬ КОМАНДУ
              </span>
            </button>

            <button
              onClick={() => {
                soundEngine.playPlace(true);
                onQuickSandbox();
              }}
              className="group rounded-2xl bg-gradient-to-b from-[#66D8E6] to-[#48C9D8] border-2 border-white/85 px-3.5 py-3 shadow-[0_5px_0_#208C9B,0_10px_20px_rgba(30,16,66,0.18)] hover:scale-[1.03] active:translate-y-[3px] active:shadow-[0_2px_0_#208C9B] transition-all flex items-center gap-2.5 cursor-pointer"
            >
              <Icon3DSandbox />
              <span className="font-display text-xs sm:text-sm font-extrabold text-[#161038] text-left leading-tight">
                СВОБОДНАЯ ИГРА
              </span>
            </button>

            <button
              onClick={() => {
                soundEngine.playPlace(false);
                onOpenCityMap();
              }}
              className="group rounded-2xl bg-gradient-to-b from-[#FAF0DD] to-[#F5E8D0] border-2 border-white/90 px-3.5 py-3 shadow-[0_5px_0_#CBB389,0_10px_20px_rgba(30,16,66,0.18)] hover:scale-[1.03] active:translate-y-[3px] active:shadow-[0_2px_0_#CBB389] transition-all flex items-center gap-2.5 cursor-pointer"
            >
              <Icon3DFriends />
              <span className="font-display text-xs sm:text-sm font-extrabold text-[#7548E8] text-left leading-tight">
                ОБЩИЙ ГОРОД
              </span>
            </button>
          </div>
        </div>
      </main>

      {/* BOTTOM SECTION: Milky Panels (Daily Quests, Rewards, Achievements, Collection, Recent Results + Friends Online) */}
      <section className="relative z-10 w-full px-3 sm:px-6 pb-4">
        <div className="max-w-[1360px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
          {/* 5 Interactive Bottom Feature Cards */}
          <div className="lg:col-span-8 bg-[#F5E8D0]/[0.94] border-2 border-white/85 rounded-3xl p-2.5 sm:p-3 shadow-[0_6px_0_rgba(117,72,232,0.18)] grid grid-cols-2 sm:grid-cols-5 gap-2">
            <button
              onClick={() => setModal('daily')}
              className="rounded-2xl bg-white/75 hover:bg-white p-2.5 text-left border border-[#7548E8]/15 shadow-[0_3px_0_rgba(117,72,232,0.12)] hover:scale-[1.02] active:translate-y-0.5 transition-all cursor-pointer flex flex-col justify-between gap-1.5"
            >
              <div className="flex items-center justify-between">
                <Target className="w-5 h-5 text-[#D95B4D]" />
                <span className="font-mono text-[11px] font-extrabold text-[#7548E8] tabular-nums">
                  2/3
                </span>
              </div>
              <span className="font-display text-xs font-extrabold text-[#2E1065] leading-snug">
                Ежедневные задания
              </span>
            </button>

            <button
              onClick={() => setModal('rewards')}
              className="rounded-2xl bg-white/75 hover:bg-white p-2.5 text-left border border-[#7548E8]/15 shadow-[0_3px_0_rgba(117,72,232,0.12)] hover:scale-[1.02] active:translate-y-0.5 transition-all cursor-pointer flex flex-col justify-between gap-1.5"
            >
              <div className="flex items-center justify-between">
                <Gift className="w-5 h-5 text-[#FFB83D]" />
                <span className="font-mono text-[11px] font-extrabold text-[#059669] tabular-nums">
                  +200
                </span>
              </div>
              <span className="font-display text-xs font-extrabold text-[#2E1065] leading-snug">
                Награды дня
              </span>
            </button>

            <button
              onClick={() => setModal('achievements')}
              className="rounded-2xl bg-white/75 hover:bg-white p-2.5 text-left border border-[#7548E8]/15 shadow-[0_3px_0_rgba(117,72,232,0.12)] hover:scale-[1.02] active:translate-y-0.5 transition-all cursor-pointer flex flex-col justify-between gap-1.5"
            >
              <div className="flex items-center justify-between">
                <Award className="w-5 h-5 text-[#7548E8]" />
                <span className="font-mono text-[11px] font-extrabold text-[#7548E8] tabular-nums">
                  2/4
                </span>
              </div>
              <span className="font-display text-xs font-extrabold text-[#2E1065] leading-snug">
                Достижения
              </span>
            </button>

            <button
              onClick={() => setModal('collection')}
              className="rounded-2xl bg-white/75 hover:bg-white p-2.5 text-left border border-[#7548E8]/15 shadow-[0_3px_0_rgba(117,72,232,0.12)] hover:scale-[1.02] active:translate-y-0.5 transition-all cursor-pointer flex flex-col justify-between gap-1.5"
            >
              <div className="flex items-center justify-between">
                <Layers className="w-5 h-5 text-[#A96D43]" />
                <span className="font-mono text-[11px] font-extrabold text-[#7548E8] tabular-nums">
                  {BUILDING_ELEMENTS.length} эл.
                </span>
              </div>
              <span className="font-display text-xs font-extrabold text-[#2E1065] leading-snug">
                Коллекция блоков
              </span>
            </button>

            <button
              onClick={() => setModal('results')}
              className="col-span-2 sm:col-span-1 rounded-2xl bg-white/75 hover:bg-white p-2.5 text-left border border-[#7548E8]/15 shadow-[0_3px_0_rgba(117,72,232,0.12)] hover:scale-[1.02] active:translate-y-0.5 transition-all cursor-pointer flex flex-col justify-between gap-1.5"
            >
              <div className="flex items-center justify-between">
                <History className="w-5 h-5 text-[#48C9D8]" />
                <span className="font-mono text-[11px] font-extrabold text-[#7548E8] tabular-nums">
                  8.4 м
                </span>
              </div>
              <span className="font-display text-xs font-extrabold text-[#2E1065] leading-snug">
                Последние игры
              </span>
            </button>
          </div>

          {/* Friends Online Panel */}
          <div className="lg:col-span-4 bg-[#F5E8D0]/[0.94] border-2 border-white/85 rounded-3xl px-4 py-3 shadow-[0_6px_0_rgba(117,72,232,0.18)] flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-display text-xs font-black tracking-wide text-[#7548E8] uppercase">
                Друзья онлайн · {friends.filter((f) => f.online).length}
              </span>
              <button
                onClick={handleCopyInviteLink}
                className="px-2.5 py-1 rounded-xl bg-[#B7F542] hover:bg-[#CAFA66] text-[#7548E8] font-display text-[11px] font-extrabold shadow-[0_2px_0_#7EB81B] flex items-center gap-1 cursor-pointer active:translate-y-0.5"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Пригласить</span>
              </button>
            </div>

            <div className="flex items-center gap-2 overflow-x-auto thin-scroll pb-0.5">
              {friends.map((fr) => (
                <button
                  key={fr.id}
                  onClick={() => handleInviteFriend(fr.id, fr.name)}
                  title={`${fr.name} (${fr.status}) — нажми, чтобы позвать`}
                  className="flex items-center gap-2 bg-white/80 hover:bg-white rounded-2xl px-2.5 py-1.5 border border-[#7548E8]/15 shrink-0 cursor-pointer transition-transform hover:scale-[1.03]"
                >
                  <div className="relative">
                    <PlayerAvatar avatarId={fr.avatarId} color={fr.color} size={30} />
                    <span
                      className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-white ${
                        fr.online ? 'bg-[#68D33B]' : 'bg-[#777B87]'
                      }`}
                    />
                  </div>
                  <div className="text-left">
                    <div className="font-display text-xs font-extrabold text-[#2E1065] leading-none">
                      {fr.name}
                    </div>
                    <div className="text-[10px] font-semibold text-slate-500 mt-0.5">
                      {fr.invited ? 'Приглашён' : fr.status}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* INTERACTIVE MODALS */}
      {modal && (
        <div className="fixed inset-0 z-50 bg-[#1B1038]/55 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-[#F5E8D0] border-4 border-white rounded-3xl max-w-xl w-full shadow-[0_14px_0_#542DC2,0_24px_48px_rgba(0,0,0,0.35)] overflow-hidden my-auto">
            {/* Modal Header */}
            <div className="bg-[#7548E8] px-6 py-4 flex items-center justify-between gap-4 border-b-2 border-white/40">
              <h2 className="font-display text-xl font-black text-white tracking-wide">
                {modal === 'settings' && 'Настройки игры'}
                {modal === 'profile' && 'Профиль строителя'}
                {modal === 'daily' && 'Ежедневные задания'}
                {modal === 'rewards' && 'Награды дня'}
                {modal === 'achievements' && 'Достижения'}
                {modal === 'collection' && 'Коллекция элементов'}
                {modal === 'results' && 'Статистика команд'}
              </h2>
              <button
                onClick={() => setModal(null)}
                className="w-9 h-9 rounded-xl bg-white/20 hover:bg-white/30 text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 max-h-[75vh] overflow-y-auto thin-scroll">

              {/* SETTINGS */}
              {modal === 'settings' && (
                <div className="space-y-3">
                  <div className="bg-white/85 rounded-2xl p-4 flex items-center justify-between">
                    <span className="font-display font-bold text-sm text-[#2E1065]">
                      Звуковые эффекты физики
                    </span>
                    <button
                      onClick={handleToggleSound}
                      className={`px-4 py-1.5 rounded-xl font-display font-extrabold text-xs cursor-pointer ${
                        !soundMuted ? 'bg-[#B7F542] text-[#7548E8]' : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {!soundMuted ? 'Вкл' : 'Выкл'}
                    </button>
                  </div>
                  <div className="bg-white/85 rounded-2xl p-4 flex items-center justify-between">
                    <span className="font-display font-bold text-sm text-[#2E1065]">
                      Фоновая музыка меню
                    </span>
                    <button
                      onClick={handleToggleMusic}
                      className={`px-4 py-1.5 rounded-xl font-display font-extrabold text-xs cursor-pointer ${
                        musicOn ? 'bg-[#B7F542] text-[#7548E8]' : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {musicOn ? 'Вкл' : 'Выкл'}
                    </button>
                  </div>
                  <div className="bg-white/85 rounded-2xl p-4 flex items-center justify-between">
                    <span className="font-display font-bold text-sm text-[#2E1065]">
                      Качество 3D-сцены
                    </span>
                    <button
                      onClick={() =>
                        setGraphicsQuality((q) => (q === 'high' ? 'balanced' : 'high'))
                      }
                      className="px-4 py-1.5 rounded-xl bg-[#7548E8] text-white font-display font-extrabold text-xs cursor-pointer"
                    >
                      {graphicsQuality === 'high' ? 'Высокое' : 'Сбалансированное'}
                    </button>
                  </div>
                </div>
              )}

              {/* PROFILE */}
              {modal === 'profile' && (
                <div className="space-y-4">
                  <div className="flex items-center gap-4 bg-white/80 rounded-2xl p-4">
                    <PlayerAvatar avatarId={profile.avatarId} color={profile.color} size={56} />
                    <div>
                      <div className="font-display font-black text-lg text-[#2E1065]">
                        {profile.name}
                      </div>
                      <div className="text-xs font-bold text-[#7548E8]">
                        Уровень {playerLevel} · {coins} монет
                      </div>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-extrabold text-[#2E1065] mb-1">
                      Имя игрока
                    </label>
                    <input
                      type="text"
                      value={profile.name}
                      onChange={(e) =>
                        onUpdateProfile({ ...profile, name: e.target.value.slice(0, 20) })
                      }
                      className="w-full px-4 py-2.5 rounded-xl bg-white border-2 border-[#7548E8]/25 font-bold text-sm focus:outline-none focus:border-[#7548E8]"
                    />
                  </div>
                  <div>
                    <span className="block text-xs font-extrabold text-[#2E1065] mb-2">
                      Выбор аватара
                    </span>
                    <div className="grid grid-cols-6 gap-2">
                      {AVATARS.map((av) => (
                        <button
                          key={av.id}
                          onClick={() => onUpdateProfile({ ...profile, avatarId: av.id })}
                          className={`p-1.5 rounded-xl border-2 flex items-center justify-center cursor-pointer ${
                            profile.avatarId === av.id
                              ? 'bg-white border-[#7548E8]'
                              : 'bg-white/60 border-transparent'
                          }`}
                        >
                          <PlayerAvatar avatarId={av.id} color={profile.color} size={34} />
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <span className="block text-xs font-extrabold text-[#2E1065] mb-2">
                      Фирменный цвет блоков
                    </span>
                    <div className="flex items-center gap-2.5 flex-wrap">
                      {PLAYER_COLORS.map((clr) => (
                        <button
                          key={clr}
                          onClick={() => onUpdateProfile({ ...profile, color: clr })}
                          className={`w-8 h-8 rounded-full cursor-pointer ${
                            profile.color === clr ? 'ring-3 ring-[#7548E8] ring-offset-2' : ''
                          }`}
                          style={{ backgroundColor: clr }}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* DAILY TASKS */}
              {modal === 'daily' && (
                <div className="space-y-2.5">
                  {DAILY_TASKS.map((dt) => {
                    const claimed = claimedIds.includes(dt.id);
                    return (
                      <div
                        key={dt.id}
                        className="bg-white/85 rounded-2xl p-3.5 flex items-center justify-between gap-3"
                      >
                        <div>
                          <div className="font-display font-extrabold text-sm text-[#2E1065]">
                            {dt.title}
                          </div>
                          <div className="text-xs text-slate-600">{dt.desc}</div>
                        </div>
                        {dt.ready ? (
                          <button
                            onClick={() => handleClaimReward(dt.id, dt.reward)}
                            disabled={claimed}
                            className={`px-3.5 py-2 rounded-xl font-display font-extrabold text-xs flex items-center gap-1 cursor-pointer shrink-0 ${
                              claimed
                                ? 'bg-slate-200 text-slate-500'
                                : 'bg-[#B7F542] text-[#7548E8] shadow-[0_3px_0_#7EB81B]'
                            }`}
                          >
                            {claimed ? <Check className="w-3.5 h-3.5" /> : <Coin3DIcon size={16} />}
                            <span>{claimed ? 'Получено' : `+${dt.reward}`}</span>
                          </button>
                        ) : (
                          <span className="font-mono text-xs font-bold text-[#7548E8] tabular-nums">
                            {dt.progress}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* REWARDS */}
              {modal === 'rewards' && (
                <div className="space-y-3">
                  <div className="bg-white/85 rounded-2xl p-4 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <Coin3DIcon size={34} />
                      <div>
                        <div className="font-display font-extrabold text-sm text-[#2E1065]">
                          Бонус за вход сегодня
                        </div>
                        <div className="text-xs text-slate-600">Заходите каждый день за новыми блоками</div>
                      </div>
                    </div>
                    <button
                      onClick={() => handleClaimReward('daily_login', 200)}
                      disabled={claimedIds.includes('daily_login')}
                      className={`px-4 py-2 rounded-xl font-display font-extrabold text-xs cursor-pointer ${
                        claimedIds.includes('daily_login')
                          ? 'bg-slate-200 text-slate-500'
                          : 'bg-[#FFB83D] text-[#3B1805] shadow-[0_3px_0_#C97C10]'
                      }`}
                    >
                      {claimedIds.includes('daily_login') ? 'Забрано' : 'Забрать +200'}
                    </button>
                  </div>
                </div>
              )}

              {/* ACHIEVEMENTS */}
              {modal === 'achievements' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {ACHIEVEMENTS_LIST.map((ach) => (
                    <div
                      key={ach.id}
                      className={`rounded-2xl p-3.5 border-2 ${
                        ach.unlocked
                          ? 'bg-white border-[#B7F542]'
                          : 'bg-white/55 border-white/70 opacity-75'
                      }`}
                    >
                      <div className="flex items-center gap-2 mb-1">
                        <Award
                          className={`w-4 h-4 ${
                            ach.unlocked ? 'text-[#7548E8]' : 'text-slate-400'
                          }`}
                        />
                        <span className="font-display font-extrabold text-sm text-[#2E1065]">
                          {ach.title}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600">{ach.desc}</p>
                    </div>
                  ))}
                </div>
              )}

              {/* COLLECTION */}
              {modal === 'collection' && (
                <div className="space-y-4">
                  <div>
                    <div className="text-xs font-extrabold text-[#7548E8] mb-2">
                      Физические материалы ({MATERIALS_3D.length})
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {MATERIALS_3D.map((m) => (
                        <div
                          key={m.id}
                          className="bg-white/85 rounded-xl px-3 py-1.5 flex items-center gap-2 text-xs font-bold text-[#2E1065]"
                        >
                          <span
                            className="w-3.5 h-3.5 rounded-sm border border-black/15"
                            style={{ backgroundColor: m.colorPrimary }}
                          />
                          <span>{m.name}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs font-extrabold text-[#7548E8] mb-2">
                      Строительные элементы для рогатки ({BUILDING_ELEMENTS.length})
                    </div>
                    <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                      {BUILDING_ELEMENTS.map((s) => (
                        <div
                          key={s.id}
                          className="bg-white/85 rounded-xl p-2.5 flex flex-col items-center gap-1 text-center"
                        >
                          <span className="text-xs font-extrabold text-[#2E1065] leading-tight">
                            {s.name}
                          </span>
                          <span className="text-[10px] font-mono text-[#7548E8]">
                            {s.initialStock} шт.
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* RECENT RESULTS */}
              {modal === 'results' && (
                <div className="space-y-2.5">
                  {(city?.teams ?? []).slice(0, 4).map((t) => (
                    <div
                      key={t.id}
                      className="bg-white/85 rounded-2xl p-3.5 flex items-center justify-between gap-3"
                    >
                      <div>
                        <div className="font-display font-extrabold text-sm text-[#2E1065]">
                          {t.name}
                        </div>
                        <div className="text-xs text-slate-600">
                          Участок #{t.plotIndex + 1} · {t.blocks.filter((b) => b.onPlot).length} бл.
                        </div>
                      </div>
                      <span className="font-mono font-extrabold text-sm text-[#7548E8] tabular-nums">
                        {t.score} очк.
                      </span>
                    </div>
                  ))}
                  {(!city || city.teams.length === 0) &&
                    RECENT_MATCHES.map((rm) => (
                      <div
                        key={rm.id}
                        className="bg-white/85 rounded-2xl p-3.5 flex items-center justify-between gap-3"
                      >
                        <div>
                          <div className="font-display font-extrabold text-sm text-[#2E1065]">
                            {rm.mode}
                          </div>
                          <div className="text-xs text-slate-600">
                            {rm.result} · Высота {rm.height}
                          </div>
                        </div>
                        <span className="font-mono font-extrabold text-sm text-[#7548E8] tabular-nums">
                          +{rm.score} очк.
                        </span>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
