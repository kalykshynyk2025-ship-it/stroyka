import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Crown,
  Eye,
  EyeOff,
  History,
  KeyRound,
  Layers,
  LogIn,
  LogOut,
  Mail,
  Music,
  RefreshCw,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  User,
  UserPlus,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  AVATARS,
  BUILDING_ELEMENTS,
  MATERIALS_3D,
  PLAYER_COLORS,
} from '../../shared/catalog.ts';
import type {
  CityState,
  HouseMilestone,
  MaterialStockKey,
  PlayerProfile,
  PublicPlayer,
  TeamData,
  TeamInvite,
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
import { MaterialsShopModal } from './MaterialsShopModal.tsx';
import { MenuScene3D } from './MenuScene3D.tsx';

interface HomeScreenProps {
  authReady: boolean;
  isAuthenticated: boolean;
  needsProfileSetup: boolean;
  authBusy: boolean;
  authError: string;
  onClearAuthError: () => void;
  profile: PlayerProfile | null;
  city: CityState;
  myTeam: TeamData | null;
  incomingInvites: TeamInvite[];
  onRegisterEmail: (params: {
    displayName: string;
    email: string;
    age: number;
    password: string;
    avatarId: string;
    color: string;
  }) => Promise<{ verificationSent: boolean }>;
  onLoginEmail: (email: string, password: string) => Promise<void>;
  onSendPasswordReset: (email: string) => Promise<void>;
  onResendVerification: () => Promise<void>;
  onRefreshVerification: () => Promise<boolean>;
  onLoginGoogle: () => Promise<void>;
  onCompleteGoogleProfile: (params: {
    displayName: string;
    email: string;
    age: number;
    avatarId: string;
    color: string;
  }) => Promise<void>;
  onLogout: () => Promise<void>;
  onDeleteAccount: (password?: string) => Promise<void>;
  isPasswordAccount: boolean;
  onUpdateProfile: (next: Partial<Pick<PlayerProfile, 'name' | 'age' | 'avatarId' | 'color'>>) => Promise<void>;
  onInvitePlayer: (teamId: string, target: PublicPlayer, slotId: string) => Promise<void>;
  onRespondInvite: (invite: TeamInvite, accept: boolean) => Promise<void>;
  onPlaySlingshot: () => void;
  onQuickSandbox: () => void;
  arenaBusy?: boolean;
  appError?: string;
  onClearAppError?: () => void;
  onOpenTeams: (tab: 'teams' | 'create' | 'manage' | 'leaderboard') => void;
  onOpenCityMap: () => void;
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
  authEmailHint?: string;
  authNameHint?: string;
}

type ModalKind =
  | null
  | 'auth'
  | 'settings'
  | 'profile'
  | 'collection'
  | 'results'
  | 'invites'
  | 'shop';

export const HomeScreen: React.FC<HomeScreenProps> = ({
  authReady,
  isAuthenticated,
  needsProfileSetup,
  authBusy,
  authError,
  onClearAuthError,
  profile,
  city,
  myTeam,
  incomingInvites,
  onRegisterEmail,
  onLoginEmail,
  onSendPasswordReset,
  onResendVerification,
  onRefreshVerification,
  onLoginGoogle,
  onCompleteGoogleProfile,
  onLogout,
  onDeleteAccount,
  isPasswordAccount,
  onUpdateProfile,
  onInvitePlayer,
  onRespondInvite,
  onPlaySlingshot,
  onQuickSandbox,
  arenaBusy = false,
  appError = '',
  onClearAppError,
  onOpenTeams,
  onOpenCityMap,
  onBuyMaterial,
  onClaimMilestoneReward,
  authEmailHint = '',
  authNameHint = '',
}) => {
  const [modal, setModal] = useState<ModalKind>(null);
  const [authTab, setAuthTab] = useState<'register' | 'login' | 'reset'>('register');
  const [toastMsg, setToastMsg] = useState('');
  const pendingActionRef = useRef<(() => void) | null>(null);

  // Auth form fields
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regAge, setRegAge] = useState('18');
  const [regPassword, setRegPassword] = useState('');
  const [showRegPass, setShowRegPass] = useState(false);
  const [regAvatar, setRegAvatar] = useState('architect');
  const [regColor, setRegColor] = useState(PLAYER_COLORS[0]);

  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPass, setShowLoginPass] = useState(false);

  const [resetEmail, setResetEmail] = useState('');
  const [resetSentMessage, setResetSentMessage] = useState('');
  const [verificationNotice, setVerificationNotice] = useState('');

  // Profile edit & account deletion state
  const [editName, setEditName] = useState('');
  const [editAge, setEditAge] = useState('18');
  const [deleteStepOpen, setDeleteStepOpen] = useState(false);
  const [deleteConfirmPhrase, setDeleteConfirmPhrase] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteError, setDeleteError] = useState('');

  const [soundMuted, setSoundMuted] = useState<boolean>(() => soundEngine.isMuted());
  const [soundVolume, setSoundVolume] = useState<number>(() => Math.round(soundEngine.getVolume() * 100));
  const [musicOn, setMusicOn] = useState<boolean>(false);
  const [graphicsQuality, setGraphicsQuality] = useState<'high' | 'balanced'>('high');
  const [invitedUids, setInvitedUids] = useState<string[]>([]);

  useEffect(() => {
    return soundEngine.subscribe(() => {
      setSoundMuted(soundEngine.isMuted());
      setSoundVolume(Math.round(soundEngine.getVolume() * 100));
    });
  }, []);

  useEffect(() => {
    if (needsProfileSetup) {
      setRegName(authNameHint || '');
      setRegEmail(authEmailHint || '');
    }
  }, [needsProfileSetup, authEmailHint, authNameHint]);

  useEffect(() => {
    if (profile) {
      setEditName(profile.name);
      setEditAge(String(profile.age));
    }
  }, [profile]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg(''), 2600);
  };

  useEffect(() => {
    return () => {
      soundEngine.setMusicEnabled(false);
    };
  }, []);

  useEffect(() => {
    if (isAuthenticated && profile && pendingActionRef.current) {
      const action = pendingActionRef.current;
      pendingActionRef.current = null;
      setModal(null);
      action();
    }
  }, [isAuthenticated, profile]);

  const requireAuthThen = (action: () => void) => {
    if (!isAuthenticated || !profile) {
      pendingActionRef.current = action;
      onClearAuthError();
      setModal('auth');
      return;
    }
    action();
  };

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

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await onRegisterEmail({
        displayName: regName,
        email: regEmail,
        age: Number(regAge),
        password: regPassword,
        avatarId: regAvatar,
        color: regColor,
      });
      setModal(null);
      soundEngine.playChime();
      showToast(
        res.verificationSent
          ? 'Аккаунт создан (+100 баллов)! Письмо для подтверждения отправлено на ваш Email.'
          : 'Аккаунт создан (+100 баллов)!',
      );
    } catch {
      // handled in authError
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await onLoginEmail(loginEmail, loginPassword);
      setModal(null);
      soundEngine.playPlace(true);
      showToast('С возвращением в стройку!');
    } catch {
      // handled in authError
    }
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetSentMessage('');
    try {
      await onSendPasswordReset(resetEmail);
      setResetSentMessage(
        `Письмо для сброса пароля отправлено на ${resetEmail.trim()}. Проверьте «Входящие» и «Спам».`,
      );
    } catch {
      // handled in authError
    }
  };

  const handleCompleteGoogleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await onCompleteGoogleProfile({
        displayName: regName || authNameHint || 'Строитель',
        email: regEmail || authEmailHint,
        age: Number(regAge),
        avatarId: regAvatar,
        color: regColor,
      });
      setModal(null);
      soundEngine.playChime();
      showToast('Профиль создан! Начислено 100 стартовых баллов.');
    } catch {
      // handled in authError
    }
  };

  const handleCopyInviteLink = async () => {
    const url = window.location.origin;
    try {
      await navigator.clipboard.writeText(url);
      showToast('Ссылка на игру скопирована! Отправьте её друзьям.');
    } catch {
      showToast('Скопируйте адрес из строки браузера');
    }
  };

  const handleInviteRegisteredPlayer = async (target: PublicPlayer) => {
    if (!myTeam) {
      showToast('Сначала создайте или выберите команду, чтобы позвать игрока.');
      return;
    }
    const freeSlot = myTeam.slingshotSlots.find((s) => !s.playerId);
    if (!freeSlot) {
      showToast('Нет свободных рогаток! Добавьте рогатку в разделе «Команда».');
      return;
    }
    await onInvitePlayer(myTeam.id, target, freeSlot.id);
    setInvitedUids((prev) => [...prev, target.uid]);
    soundEngine.playPlace(true);
    showToast(`Приглашение отправлено: ${target.displayName}`);
  };

  const otherPlayers = city.onlinePlayers.filter((op) => op.uid !== profile?.id);
  const onlineCount = otherPlayers.filter((op) => op.online).length;
  const playerLevel = profile?.level ?? 1;
  const playerXpPct = Math.min(100, ((profile?.xp ?? 0) % 250) / 2.5);

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden flex flex-col justify-between select-none">
      <MenuScene3D quality={graphicsQuality} />

      {toastMsg && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-50 px-5 py-2.5 rounded-2xl bg-[#7548E8] text-white font-display font-bold text-sm shadow-[0_4px_0_#4F25B8]">
          {toastMsg}
        </div>
      )}

      {/* TOP BAR */}
      <header className="relative z-10 w-full px-3 sm:px-6 pt-3 sm:pt-4">
        <div className="max-w-[1360px] mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 sm:gap-3.5">
            <div className="flex items-center gap-2.5 bg-[#F5E8D0]/[0.94] border-2 border-white/80 rounded-2xl px-3 py-1.5 shadow-[0_4px_0_rgba(117,72,232,0.22)]">
              <LogoTowerIcon size={36} />
              <span className="font-display text-xl sm:text-2xl font-black tracking-tight text-[#7548E8] whitespace-nowrap">
                СТРОЙКА
              </span>
            </div>

            {profile ? (
              <button
                onClick={() => setModal('profile')}
                className="flex items-center gap-2.5 bg-[#F5E8D0]/[0.94] hover:bg-[#FAF1E0] border-2 border-white/80 rounded-2xl px-3 py-1.5 shadow-[0_4px_0_rgba(117,72,232,0.2)] transition-transform hover:scale-[1.02] cursor-pointer"
              >
                <PlayerAvatar avatarId={profile.avatarId} color={profile.color} size={34} />
                <div className="text-left min-w-0">
                  <div className="font-display text-sm font-extrabold text-[#2E1065] leading-tight truncate max-w-[110px] sm:max-w-[160px]">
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
            ) : (
              <button
                onClick={() => {
                  onClearAuthError();
                  setModal('auth');
                }}
                className="flex items-center gap-2 bg-[#7548E8] hover:bg-[#6638DB] border-2 border-white/80 rounded-2xl px-4 py-2 text-white font-display font-black text-xs sm:text-sm shadow-[0_4px_0_#4A22B0] cursor-pointer"
              >
                <LogIn className="w-4 h-4 text-[#B7F542]" />
                <span>{authReady ? 'Войти / Регистрация' : 'Загрузка...'}</span>
              </button>
            )}

            {myTeam && (
              <button
                onClick={() => onOpenTeams('manage')}
                className="hidden md:flex items-center gap-2 bg-[#F5E8D0]/[0.94] hover:bg-[#FAF1E0] border-2 border-white/80 rounded-2xl px-3 py-1.5 shadow-[0_4px_0_rgba(117,72,232,0.2)] cursor-pointer"
              >
                <span
                  className="w-3.5 h-3.5 rounded-md border border-black/15"
                  style={{ backgroundColor: myTeam.color }}
                />
                <div className="text-left">
                  <div className="font-display text-xs font-black text-[#2E1065] leading-tight flex items-center gap-1.5">
                    <span>{myTeam.name}</span>
                    {profile && myTeam.captainId === profile.id ? (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-[#FFB83D] text-[#3B1805] text-[9px] font-black">
                        <Crown className="w-2.5 h-2.5" />
                        <span>КАПИТАН</span>
                      </span>
                    ) : (
                      <span className="px-1.5 py-0.5 rounded-full bg-white text-[#7548E8] text-[9px] font-extrabold">
                        УЧАСТНИК
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] font-bold text-[#7548E8]">
                    Участок #{myTeam.plotIndex + 1} · {myTeam.members.length} уч. · {myTeam.blocks.filter((b) => b.onPlot).length} бл.
                  </div>
                </div>
              </button>
            )}
          </div>

          {/* Top-Right */}
          <div className="flex items-center gap-2">
            {incomingInvites.length > 0 && (
              <button
                onClick={() => setModal('invites')}
                className="h-11 px-3 rounded-2xl bg-[#FFB83D] border-2 border-white text-[#3B1805] font-display font-black text-xs flex items-center gap-1.5 shadow-[0_4px_0_#C97C10] cursor-pointer animate-bounce"
              >
                <Mail className="w-4 h-4" />
                <span>Приглашения ({incomingInvites.length})</span>
              </button>
            )}

            <button
              onClick={() => requireAuthThen(() => setModal('shop'))}
              title="Магазин материалов"
              className="h-11 px-3.5 rounded-2xl bg-[#FFB83D] border-2 border-white text-[#3B1805] font-display font-black text-xs sm:text-sm flex items-center gap-1.5 shadow-[0_4px_0_#C97C10] cursor-pointer"
            >
              <ShoppingBag className="w-4 h-4" />
              <span>Магазин</span>
            </button>

            {profile && (
              <button
                onClick={() => setModal('profile')}
                title="Ваши баллы"
                className="flex items-center gap-2 bg-[#F5E8D0]/[0.94] border-2 border-white/80 rounded-2xl px-3.5 py-2 shadow-[0_4px_0_rgba(117,72,232,0.2)] cursor-pointer"
              >
                <Coin3DIcon size={24} />
                <span className="font-mono font-extrabold text-sm sm:text-base text-[#2E1065] tabular-nums">
                  {profile.points.toLocaleString('ru-RU')}
                </span>
              </button>
            )}

            <button
              onClick={handleToggleSound}
              title={soundMuted ? 'Включить звуки' : 'Выключить звуки'}
              className={`w-11 h-11 rounded-2xl border-2 border-white/80 flex items-center justify-center shadow-[0_4px_0_rgba(117,72,232,0.2)] cursor-pointer ${
                soundMuted ? 'bg-[#777B87] text-white' : 'bg-[#F5E8D0]/[0.94] text-[#7548E8]'
              }`}
            >
              {soundMuted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
            </button>

            <button
              onClick={handleToggleMusic}
              title={musicOn ? 'Выключить музыку' : 'Включить музыку'}
              className={`w-11 h-11 rounded-2xl border-2 border-white/80 flex items-center justify-center shadow-[0_4px_0_rgba(117,72,232,0.2)] cursor-pointer ${
                musicOn ? 'bg-[#B7F542] text-[#7548E8]' : 'bg-[#F5E8D0]/[0.94] text-[#7548E8]'
              }`}
            >
              <Music className="w-5 h-5" />
            </button>

            <button
              onClick={() => setModal('settings')}
              title="Настройки"
              className="w-11 h-11 rounded-2xl bg-[#F5E8D0]/[0.94] border-2 border-white/80 text-[#7548E8] flex items-center justify-center shadow-[0_4px_0_rgba(117,72,232,0.2)] cursor-pointer"
            >
              <Settings className="w-5 h-5" />
            </button>

            <button
              onClick={() => {
                if (profile) setModal('profile');
                else {
                  onClearAuthError();
                  setModal('auth');
                }
              }}
              title={profile ? 'Профиль игрока' : 'Войти'}
              className="w-11 h-11 rounded-2xl bg-[#7548E8] border-2 border-white/70 text-white flex items-center justify-center shadow-[0_4px_0_#4A22B0] cursor-pointer"
            >
              <User className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* CENTER HERO ACTION CLUSTER */}
      <main className="relative z-10 flex-1 flex flex-col justify-end items-center px-4 pb-3 pt-28 sm:pt-36 pointer-events-none">
        <div className="w-full max-w-[980px] flex flex-col items-center gap-3.5 pointer-events-auto">
          {appError && (
            <div className="w-full max-w-[540px] px-4 py-2.5 rounded-2xl bg-rose-100 border-2 border-rose-300 text-rose-900 text-xs sm:text-sm font-bold flex items-center justify-between gap-3 shadow-lg">
              <span>{appError}</span>
              {onClearAppError && (
                <button
                  type="button"
                  onClick={onClearAppError}
                  className="p-1 rounded-lg hover:bg-rose-200/70 cursor-pointer shrink-0"
                  aria-label="Закрыть сообщение"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          )}

          <button
            type="button"
            disabled={arenaBusy}
            onClick={() => {
              soundEngine.playPlace(false);
              requireAuthThen(onPlaySlingshot);
            }}
            className="animate-play-pulse w-full max-w-[340px] sm:max-w-[380px] py-4 sm:py-4.5 px-8 rounded-3xl bg-gradient-to-b from-[#CAFA66] to-[#B7F542] border-2 border-white/90 shadow-[0_7px_0_#7EB81B,0_14px_28px_rgba(30,16,66,0.28)] flex items-center justify-center gap-3.5 cursor-pointer transition-all disabled:opacity-80 disabled:cursor-wait"
          >
            <Icon3DPlay />
            <span className="font-display text-2xl sm:text-3xl font-black tracking-wide text-[#7548E8]">
              {arenaBusy ? 'ЗАГРУЗКА...' : 'ИГРАТЬ'}
            </span>
          </button>

          <div className="w-full grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3.5">
            <button
              type="button"
              onClick={() => {
                soundEngine.playPlace(false);
                requireAuthThen(() => onOpenTeams('create'));
              }}
              className="rounded-2xl bg-gradient-to-b from-[#FFCA63] to-[#FFB83D] border-2 border-white/85 px-3.5 py-3 shadow-[0_5px_0_#C97C10,0_10px_20px_rgba(30,16,66,0.18)] hover:scale-[1.03] active:translate-y-[3px] transition-all flex items-center gap-2.5 cursor-pointer"
            >
              <Icon3DCreateRoom />
              <span className="font-display text-xs sm:text-sm font-extrabold text-[#3B1805] text-left leading-tight">
                СОЗДАТЬ КОМАНДУ
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                soundEngine.playPlace(false);
                requireAuthThen(() => onOpenTeams('teams'));
              }}
              className="rounded-2xl bg-gradient-to-b from-[#8A61F0] to-[#7548E8] border-2 border-white/75 px-3.5 py-3 shadow-[0_5px_0_#4C24B5,0_10px_20px_rgba(30,16,66,0.22)] hover:scale-[1.03] active:translate-y-[3px] transition-all flex items-center gap-2.5 cursor-pointer"
            >
              <Icon3DJoinRoom />
              <span className="font-display text-xs sm:text-sm font-extrabold text-white text-left leading-tight">
                ВЫБРАТЬ КОМАНДУ
              </span>
            </button>

            <button
              type="button"
              disabled={arenaBusy}
              onClick={() => {
                soundEngine.playPlace(true);
                requireAuthThen(onQuickSandbox);
              }}
              className="rounded-2xl bg-gradient-to-b from-[#66D8E6] to-[#48C9D8] border-2 border-white/85 px-3.5 py-3 shadow-[0_5px_0_#208C9B,0_10px_20px_rgba(30,16,66,0.18)] hover:scale-[1.03] active:translate-y-[3px] transition-all flex items-center gap-2.5 cursor-pointer disabled:opacity-75 disabled:cursor-wait"
            >
              <Icon3DSandbox />
              <span className="font-display text-xs sm:text-sm font-extrabold text-[#161038] text-left leading-tight">
                СВОБОДНАЯ ИГРА
              </span>
            </button>

            <button
              onClick={() => {
                soundEngine.playPlace(false);
                requireAuthThen(onOpenCityMap);
              }}
              className="rounded-2xl bg-gradient-to-b from-[#FAF0DD] to-[#F5E8D0] border-2 border-white/90 px-3.5 py-3 shadow-[0_5px_0_#CBB389,0_10px_20px_rgba(30,16,66,0.18)] hover:scale-[1.03] active:translate-y-[3px] transition-all flex items-center gap-2.5 cursor-pointer"
            >
              <Icon3DFriends />
              <span className="font-display text-xs sm:text-sm font-extrabold text-[#7548E8] text-left leading-tight">
                ОБЩИЙ ГОРОД
              </span>
            </button>
          </div>
        </div>
      </main>

      {/* BOTTOM SECTION: Real Teams Stats & Registered Players Online (Zero Fake Players) */}
      <section className="relative z-10 w-full px-3 sm:px-6 pb-4">
        <div className="max-w-[1360px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
          <div className="lg:col-span-7 bg-[#F5E8D0]/[0.94] border-2 border-white/85 rounded-3xl p-2.5 sm:p-3 shadow-[0_6px_0_rgba(117,72,232,0.18)] grid grid-cols-2 sm:grid-cols-4 gap-2">
            <button
              onClick={() => requireAuthThen(() => onOpenTeams('teams'))}
              className="rounded-2xl bg-white/75 hover:bg-white p-2.5 text-left border border-[#7548E8]/15 cursor-pointer flex flex-col justify-between gap-1.5"
            >
              <div className="flex items-center justify-between">
                <Award className="w-5 h-5 text-[#7548E8]" />
                <span className="font-mono text-[11px] font-extrabold text-[#7548E8] tabular-nums">
                  {city.teams.length}
                </span>
              </div>
              <span className="font-display text-xs font-extrabold text-[#2E1065] leading-snug">
                Команды онлайн
              </span>
            </button>

            <button
              onClick={() => setModal('collection')}
              className="rounded-2xl bg-white/75 hover:bg-white p-2.5 text-left border border-[#7548E8]/15 cursor-pointer flex flex-col justify-between gap-1.5"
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
              className="rounded-2xl bg-white/75 hover:bg-white p-2.5 text-left border border-[#7548E8]/15 cursor-pointer flex flex-col justify-between gap-1.5"
            >
              <div className="flex items-center justify-between">
                <History className="w-5 h-5 text-[#48C9D8]" />
                <span className="font-mono text-[11px] font-extrabold text-[#7548E8] tabular-nums">
                  {city.teams.filter((t) => t.completedHouse).length} дом.
                </span>
              </div>
              <span className="font-display text-xs font-extrabold text-[#2E1065] leading-snug">
                Постройки города
              </span>
            </button>

            <button
              onClick={() => requireAuthThen(() => onOpenTeams('leaderboard'))}
              className="rounded-2xl bg-white/75 hover:bg-white p-2.5 text-left border border-[#7548E8]/15 cursor-pointer flex flex-col justify-between gap-1.5"
            >
              <div className="flex items-center justify-between">
                <ShieldCheck className="w-5 h-5 text-[#059669]" />
                <span className="font-mono text-[11px] font-extrabold text-[#059669] tabular-nums">
                  Топ
                </span>
              </div>
              <span className="font-display text-xs font-extrabold text-[#2E1065] leading-snug">
                Рейтинг команд
              </span>
            </button>
          </div>

          {/* Registered Real Players Panel */}
          <div className="lg:col-span-5 bg-[#F5E8D0]/[0.94] border-2 border-white/85 rounded-3xl px-4 py-3 shadow-[0_6px_0_rgba(117,72,232,0.18)] flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-display text-xs font-black tracking-wide text-[#7548E8] uppercase">
                Игроки ({isAuthenticated ? `${onlineCount} в сети` : 'Войдите для просмотра'})
              </span>
              <button
                onClick={handleCopyInviteLink}
                className="px-2.5 py-1 rounded-xl bg-[#B7F542] hover:bg-[#CAFA66] text-[#7548E8] font-display text-[11px] font-extrabold shadow-[0_2px_0_#7EB81B] flex items-center gap-1 cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Позвать по ссылке</span>
              </button>
            </div>

            {!isAuthenticated ? (
              <p className="text-xs text-slate-600">
                Войдите или зарегистрируйтесь, чтобы видеть других игроков и приглашать друзей в команду.
              </p>
            ) : otherPlayers.length === 0 ? (
              <p className="text-xs text-slate-600">
                Пока вы первый игрок в сети — отправьте ссылку друзьям, чтобы строить вместе!
              </p>
            ) : (
              <div className="flex items-center gap-2 overflow-x-auto thin-scroll pb-0.5">
                {otherPlayers.map((op) => {
                  const invited = invitedUids.includes(op.uid);
                  return (
                    <button
                      key={op.uid}
                      onClick={() => handleInviteRegisteredPlayer(op)}
                      title={`${op.displayName} — нажми, чтобы пригласить в свою команду`}
                      className="flex items-center gap-2 bg-white/85 hover:bg-white rounded-2xl px-2.5 py-1.5 border border-[#7548E8]/15 shrink-0 cursor-pointer"
                    >
                      <div className="relative">
                        <PlayerAvatar avatarId={op.avatarId} color={op.color} size={30} />
                        <span
                          className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-white ${
                            op.online ? 'bg-[#68D33B]' : 'bg-[#777B87]'
                          }`}
                        />
                      </div>
                      <div className="text-left">
                        <div className="font-display text-xs font-extrabold text-[#2E1065] leading-none">
                          {op.displayName}
                        </div>
                        <div className="text-[10px] font-semibold text-slate-500 mt-0.5">
                          {invited ? 'Приглашён' : op.online ? 'В сети' : 'Не в сети'}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* AUTH OR GOOGLE PROFILE SETUP MODAL */}
      {(modal === 'auth' || needsProfileSetup) && (
        <div className="fixed inset-0 z-50 bg-[#1B1038]/65 flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-[#F5E8D0] border-4 border-white rounded-3xl max-w-md w-full shadow-2xl overflow-hidden my-auto">
            <div className="bg-[#7548E8] px-5 sm:px-6 py-4 flex items-center justify-between text-white">
              <div>
                <h2 className="font-display text-lg sm:text-xl font-black">
                  {needsProfileSetup
                    ? 'Завершите профиль строителя'
                    : authTab === 'reset'
                      ? 'Восстановление пароля'
                      : 'Аккаунт игрока «Стройка»'}
                </h2>
                <p className="text-xs text-white/85">
                  Новые игроки получают 100 стартовых баллов один раз при создании аккаунта
                </p>
              </div>
              {!needsProfileSetup && (
                <button
                  type="button"
                  onClick={() => {
                    pendingActionRef.current = null;
                    setModal(null);
                  }}
                  className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="p-5 sm:p-6 space-y-4 max-h-[82dvh] overflow-y-auto thin-scroll">
              {authError && (
                <div className="p-3 rounded-2xl bg-rose-100 border border-rose-300 text-xs font-bold text-rose-800 leading-relaxed">
                  {authError}
                </div>
              )}

              {needsProfileSetup ? (
                <form onSubmit={handleCompleteGoogleSubmit} className="space-y-3">
                  {regEmail && (
                    <div className="px-3 py-2 rounded-xl bg-white/75 border border-[#7548E8]/15 text-xs font-bold text-[#7548E8] truncate">
                      Аккаунт: {regEmail}
                    </div>
                  )}
                  <div className="grid grid-cols-3 gap-2">
                    <div className="col-span-2">
                      <label className="block text-xs font-extrabold text-[#2E1065] mb-1">
                        Никнейм (от 2 симв.)
                      </label>
                      <input
                        type="text"
                        required
                        minLength={2}
                        maxLength={24}
                        autoComplete="nickname"
                        value={regName}
                        onChange={(e) => setRegName(e.target.value)}
                        placeholder="Например: Максим"
                        className="w-full px-3 py-2.5 rounded-xl bg-white border-2 border-[#7548E8]/20 font-bold text-base sm:text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-extrabold text-[#2E1065] mb-1">
                        Возраст
                      </label>
                      <input
                        type="number"
                        inputMode="numeric"
                        required
                        min={6}
                        max={120}
                        value={regAge}
                        onChange={(e) => setRegAge(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-xl bg-white border-2 border-[#7548E8]/20 font-bold text-base sm:text-sm"
                      />
                    </div>
                  </div>

                  <div>
                    <span className="block text-xs font-extrabold text-[#2E1065] mb-1.5">
                      Аватар и цвет блоков
                    </span>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap gap-1">
                        {AVATARS.map((av) => (
                          <button
                            type="button"
                            key={av.id}
                            onClick={() => setRegAvatar(av.id)}
                            className={`p-1 rounded-xl border-2 cursor-pointer ${
                              regAvatar === av.id ? 'border-[#7548E8] bg-white' : 'border-transparent'
                            }`}
                          >
                            <PlayerAvatar avatarId={av.id} color={regColor} size={28} />
                          </button>
                        ))}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {PLAYER_COLORS.map((c) => (
                          <button
                            type="button"
                            key={c}
                            onClick={() => setRegColor(c)}
                            className={`w-6 h-6 rounded-full cursor-pointer ${
                              regColor === c ? 'ring-2 ring-[#7548E8] ring-offset-1' : ''
                            }`}
                            style={{ backgroundColor: c }}
                          />
                        ))}
                      </div>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={authBusy}
                    className="w-full min-h-[44px] py-3 rounded-2xl bg-[#B7F542] text-[#7548E8] font-display font-black text-sm shadow-[0_4px_0_#7EB81B] cursor-pointer"
                  >
                    {authBusy ? 'Сохранение...' : 'Начать игру (+100 баллов)'}
                  </button>

                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={async () => {
                      await onLogout();
                      onClearAuthError();
                    }}
                    className="w-full py-2 rounded-xl text-xs font-extrabold text-slate-600 hover:text-[#7548E8] cursor-pointer"
                  >
                    Выйти и выбрать другой аккаунт
                  </button>
                </form>
              ) : authTab === 'reset' ? (
                <form onSubmit={handleResetPasswordSubmit} className="space-y-3">
                  <p className="text-xs text-slate-700 leading-relaxed">
                    Укажите Email, который вы использовали при регистрации. Мы отправим ссылку для установки нового пароля.
                  </p>
                  <div>
                    <label className="block text-xs font-extrabold text-[#2E1065] mb-1">
                      Email
                    </label>
                    <input
                      type="email"
                      required
                      autoComplete="email"
                      value={resetEmail}
                      onChange={(e) => setResetEmail(e.target.value)}
                      placeholder="name@example.com"
                      className="w-full px-3 py-2.5 rounded-xl bg-white border border-[#7548E8]/25 font-bold text-base sm:text-sm"
                    />
                  </div>
                  {resetSentMessage && (
                    <div className="p-3 rounded-2xl bg-emerald-100 border border-emerald-300 text-xs font-bold text-emerald-800">
                      {resetSentMessage}
                    </div>
                  )}
                  <button
                    type="submit"
                    disabled={authBusy}
                    className="w-full min-h-[44px] py-3 rounded-2xl bg-[#B7F542] text-[#7548E8] font-display font-black text-sm shadow-[0_4px_0_#7EB81B] flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <KeyRound className="w-4 h-4" />
                    <span>{authBusy ? 'Отправка...' : 'Отправить письмо для сброса'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClearAuthError();
                      setResetSentMessage('');
                      setAuthTab('login');
                    }}
                    className="w-full py-2 text-xs font-extrabold text-[#7548E8] hover:underline cursor-pointer"
                  >
                    ← Вернуться ко входу
                  </button>
                </form>
              ) : (
                <>
                  <div className="flex gap-1.5 bg-white/80 p-1 rounded-2xl">
                    <button
                      type="button"
                      onClick={() => {
                        onClearAuthError();
                        setAuthTab('register');
                      }}
                      className={`flex-1 min-h-[38px] py-2 rounded-xl font-display font-extrabold text-xs cursor-pointer ${
                        authTab === 'register' ? 'bg-[#7548E8] text-white' : 'text-[#2E1065]'
                      }`}
                    >
                      Регистрация
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onClearAuthError();
                        setAuthTab('login');
                      }}
                      className={`flex-1 min-h-[38px] py-2 rounded-xl font-display font-extrabold text-xs cursor-pointer ${
                        authTab === 'login' ? 'bg-[#7548E8] text-white' : 'text-[#2E1065]'
                      }`}
                    >
                      Вход
                    </button>
                  </div>

                  {authTab === 'register' ? (
                    <form onSubmit={handleRegisterSubmit} className="space-y-3">
                      <div className="grid grid-cols-3 gap-2">
                        <div className="col-span-2">
                          <label className="block text-xs font-extrabold text-[#2E1065] mb-1">
                            Имя / Никнейм
                          </label>
                          <input
                            type="text"
                            required
                            minLength={2}
                            maxLength={24}
                            autoComplete="nickname"
                            value={regName}
                            onChange={(e) => setRegName(e.target.value)}
                            placeholder="Иван"
                            className="w-full px-3 py-2 rounded-xl bg-white border border-[#7548E8]/25 font-bold text-base sm:text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-extrabold text-[#2E1065] mb-1">
                            Возраст
                          </label>
                          <input
                            type="number"
                            inputMode="numeric"
                            required
                            min={6}
                            max={120}
                            value={regAge}
                            onChange={(e) => setRegAge(e.target.value)}
                            className="w-full px-3 py-2 rounded-xl bg-white border border-[#7548E8]/25 font-bold text-base sm:text-sm"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-extrabold text-[#2E1065] mb-1">
                          Email
                        </label>
                        <input
                          type="email"
                          required
                          autoComplete="email"
                          value={regEmail}
                          onChange={(e) => setRegEmail(e.target.value)}
                          placeholder="name@example.com"
                          className="w-full px-3 py-2 rounded-xl bg-white border border-[#7548E8]/25 font-bold text-base sm:text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-extrabold text-[#2E1065] mb-1">
                          Пароль (мин. 6 символов)
                        </label>
                        <div className="relative">
                          <input
                            type={showRegPass ? 'text' : 'password'}
                            required
                            minLength={6}
                            autoComplete="new-password"
                            value={regPassword}
                            onChange={(e) => setRegPassword(e.target.value)}
                            className="w-full pl-3 pr-10 py-2 rounded-xl bg-white border border-[#7548E8]/25 font-bold text-base sm:text-sm"
                          />
                          <button
                            type="button"
                            onClick={() => setShowRegPass((v) => !v)}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-[#7548E8] cursor-pointer"
                            aria-label="Показать пароль"
                          >
                            {showRegPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>
                      <div>
                        <span className="block text-xs font-extrabold text-[#2E1065] mb-1.5">
                          Аватар и цвет блоков
                        </span>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap gap-1">
                            {AVATARS.map((av) => (
                              <button
                                type="button"
                                key={av.id}
                                onClick={() => setRegAvatar(av.id)}
                                className={`p-1 rounded-xl border-2 cursor-pointer ${
                                  regAvatar === av.id ? 'border-[#7548E8] bg-white' : 'border-transparent'
                                }`}
                              >
                                <PlayerAvatar avatarId={av.id} color={regColor} size={26} />
                              </button>
                            ))}
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {PLAYER_COLORS.map((c) => (
                              <button
                                type="button"
                                key={c}
                                onClick={() => setRegColor(c)}
                                className={`w-5 h-5 rounded-full cursor-pointer ${
                                  regColor === c ? 'ring-2 ring-[#7548E8] ring-offset-1' : ''
                                }`}
                                style={{ backgroundColor: c }}
                              />
                            ))}
                          </div>
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={authBusy}
                        className="w-full min-h-[44px] py-3 rounded-2xl bg-[#B7F542] text-[#7548E8] font-display font-black text-sm shadow-[0_4px_0_#7EB81B] cursor-pointer"
                      >
                        {authBusy ? 'Регистрация...' : 'Создать аккаунт (+100 баллов)'}
                      </button>
                    </form>
                  ) : (
                    <form onSubmit={handleLoginSubmit} className="space-y-3">
                      <div>
                        <label className="block text-xs font-extrabold text-[#2E1065] mb-1">
                          Email
                        </label>
                        <input
                          type="email"
                          required
                          autoComplete="email"
                          value={loginEmail}
                          onChange={(e) => setLoginEmail(e.target.value)}
                          placeholder="name@example.com"
                          className="w-full px-3 py-2.5 rounded-xl bg-white border border-[#7548E8]/25 font-bold text-base sm:text-sm"
                        />
                      </div>
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="block text-xs font-extrabold text-[#2E1065]">
                            Пароль
                          </label>
                          <button
                            type="button"
                            onClick={() => {
                              onClearAuthError();
                              setResetEmail(loginEmail);
                              setResetSentMessage('');
                              setAuthTab('reset');
                            }}
                            className="text-[11px] font-extrabold text-[#7548E8] hover:underline cursor-pointer"
                          >
                            Забыли пароль?
                          </button>
                        </div>
                        <div className="relative">
                          <input
                            type={showLoginPass ? 'text' : 'password'}
                            required
                            autoComplete="current-password"
                            value={loginPassword}
                            onChange={(e) => setLoginPassword(e.target.value)}
                            className="w-full pl-3 pr-10 py-2.5 rounded-xl bg-white border border-[#7548E8]/25 font-bold text-base sm:text-sm"
                          />
                          <button
                            type="button"
                            onClick={() => setShowLoginPass((v) => !v)}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-[#7548E8] cursor-pointer"
                            aria-label="Показать пароль"
                          >
                            {showLoginPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>
                      <button
                        type="submit"
                        disabled={authBusy}
                        className="w-full min-h-[44px] py-3 rounded-2xl bg-[#B7F542] text-[#7548E8] font-display font-black text-sm shadow-[0_4px_0_#7EB81B] cursor-pointer"
                      >
                        {authBusy ? 'Вход...' : 'Войти'}
                      </button>
                    </form>
                  )}

                  <div className="relative flex items-center py-1">
                    <div className="flex-grow border-t border-[#7548E8]/20" />
                    <span className="px-3 text-[11px] font-bold text-slate-500">или</span>
                    <div className="flex-grow border-t border-[#7548E8]/20" />
                  </div>

                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={async () => {
                      try {
                        await onLoginGoogle();
                        setModal(null);
                      } catch {
                        // handled
                      }
                    }}
                    className="w-full min-h-[44px] py-2.5 rounded-2xl bg-white hover:bg-slate-50 border-2 border-[#7548E8]/25 text-[#2E1065] font-display font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                      />
                    </svg>
                    <span>Войти через Google</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* OTHER MODALS (Settings, Profile, Collection, Results, Invites) */}
      {modal && modal !== 'auth' && modal !== 'shop' && (
        <div className="fixed inset-0 z-50 bg-[#1B1038]/55 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-[#F5E8D0] border-4 border-white rounded-3xl max-w-xl w-full shadow-2xl overflow-hidden my-auto">
            <div className="bg-[#7548E8] px-6 py-4 flex items-center justify-between gap-4 text-white">
              <h2 className="font-display text-xl font-black">
                {modal === 'settings' && 'Настройки игры'}
                {modal === 'profile' && 'Профиль игрока'}
                {modal === 'collection' && 'Коллекция элементов'}
                {modal === 'results' && 'Постройки города'}
                {modal === 'invites' && 'Приглашения в команды'}
              </h2>
              <button
                onClick={() => setModal(null)}
                className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 max-h-[75vh] overflow-y-auto thin-scroll">
              {modal === 'settings' && (
                <div className="space-y-3">
                  <div className="bg-white/85 rounded-2xl p-4 space-y-2.5">
                    <div className="flex items-center justify-between">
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
                    <label className="flex items-center justify-between gap-3 text-xs font-bold text-[#7548E8]">
                      <span className="shrink-0">Громкость: {soundMuted ? '0%' : `${soundVolume}%`}</span>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={soundMuted ? 0 : soundVolume}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (v > 0 && soundMuted) soundEngine.setMuted(false);
                          soundEngine.setVolume(v / 100);
                        }}
                        className="w-40 sm:w-52 accent-[#7548E8] cursor-pointer"
                      />
                    </label>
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
                      onClick={() => setGraphicsQuality((q) => (q === 'high' ? 'balanced' : 'high'))}
                      className="px-4 py-1.5 rounded-xl bg-[#7548E8] text-white font-display font-extrabold text-xs cursor-pointer"
                    >
                      {graphicsQuality === 'high' ? 'Высокое' : 'Сбалансированное'}
                    </button>
                  </div>
                </div>
              )}

              {modal === 'profile' && profile && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-4 bg-white/85 rounded-2xl p-4">
                    <div className="flex items-center gap-3">
                      <PlayerAvatar avatarId={profile.avatarId} color={profile.color} size={52} />
                      <div>
                        <div className="font-display font-black text-lg text-[#2E1065]">
                          {profile.name} ({profile.age} л.)
                        </div>
                        <div className="text-xs font-bold text-[#7548E8]">
                          {profile.email} · {profile.points} баллов
                        </div>
                        <div className="mt-1 flex items-center gap-1.5">
                          {profile.emailVerified ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-emerald-700">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Email подтверждён
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-amber-700">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              Email не подтверждён
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <button
                      onClick={async () => {
                        await onLogout();
                        setModal(null);
                      }}
                      className="px-3 py-2 rounded-xl bg-rose-100 text-[#D95B4D] font-display font-extrabold text-xs flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Выйти</span>
                    </button>
                  </div>

                  {!profile.emailVerified && (
                    <div className="bg-amber-50 border border-amber-300 rounded-2xl p-3 space-y-2">
                      <p className="text-xs font-bold text-amber-900">
                        Подтвердите ваш Email, перейдя по ссылке из письма (проверьте папку «Спам»).
                      </p>
                      {verificationNotice && (
                        <p className="text-[11px] font-extrabold text-[#7548E8]">{verificationNotice}</p>
                      )}
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={authBusy}
                          onClick={async () => {
                            try {
                              await onResendVerification();
                              setVerificationNotice('Письмо отправлено повторно!');
                            } catch {
                              setVerificationNotice('Не удалось отправить сейчас — попробуйте чуть позже.');
                            }
                          }}
                          className="px-3 py-1.5 rounded-xl bg-[#7548E8] text-white font-display font-extrabold text-xs cursor-pointer"
                        >
                          Отправить письмо повторно
                        </button>
                        <button
                          type="button"
                          disabled={authBusy}
                          onClick={async () => {
                            const ok = await onRefreshVerification();
                            setVerificationNotice(
                              ok ? 'Email успешно подтверждён!' : 'Пока не подтверждён — проверьте почту.',
                            );
                          }}
                          className="px-3 py-1.5 rounded-xl bg-white border border-amber-400 text-[#2E1065] font-display font-extrabold text-xs inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Я подтвердил(а)</span>
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-3 gap-2">
                    <div className="col-span-2">
                      <label className="block text-xs font-extrabold text-[#2E1065] mb-1">
                        Имя игрока
                      </label>
                      <input
                        type="text"
                        value={editName}
                        maxLength={24}
                        onChange={(e) => setEditName(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-white border border-[#7548E8]/25 font-bold text-base sm:text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-extrabold text-[#2E1065] mb-1">
                        Возраст
                      </label>
                      <input
                        type="number"
                        inputMode="numeric"
                        min={6}
                        max={120}
                        value={editAge}
                        onChange={(e) => setEditAge(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-white border border-[#7548E8]/25 font-bold text-base sm:text-sm"
                      />
                    </div>
                  </div>

                  <div>
                    <span className="block text-xs font-extrabold text-[#2E1065] mb-1.5">
                      Аватар
                    </span>
                    <div className="grid grid-cols-6 gap-2">
                      {AVATARS.map((av) => (
                        <button
                          key={av.id}
                          onClick={() => onUpdateProfile({ avatarId: av.id })}
                          className={`p-1.5 rounded-xl border-2 flex items-center justify-center cursor-pointer ${
                            profile.avatarId === av.id ? 'bg-white border-[#7548E8]' : 'bg-white/60 border-transparent'
                          }`}
                        >
                          <PlayerAvatar avatarId={av.id} color={profile.color} size={32} />
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <span className="block text-xs font-extrabold text-[#2E1065] mb-1.5">
                      Фирменный цвет блоков
                    </span>
                    <div className="flex items-center gap-2.5 flex-wrap">
                      {PLAYER_COLORS.map((clr) => (
                        <button
                          key={clr}
                          onClick={() => onUpdateProfile({ color: clr })}
                          className={`w-8 h-8 rounded-full cursor-pointer ${
                            profile.color === clr ? 'ring-3 ring-[#7548E8] ring-offset-2' : ''
                          }`}
                          style={{ backgroundColor: clr }}
                        />
                      ))}
                    </div>
                  </div>

                  <button
                    onClick={async () => {
                      await onUpdateProfile({ name: editName, age: Number(editAge) });
                      showToast('Профиль обновлён!');
                      setModal(null);
                    }}
                    className="w-full py-3 rounded-2xl bg-[#B7F542] text-[#7548E8] font-display font-black text-sm shadow-[0_4px_0_#7EB81B] cursor-pointer"
                  >
                    Сохранить изменения
                  </button>

                  {/* Self-Service Account & Personal Data Deletion */}
                  <div className="pt-3 border-t border-[#7548E8]/20">
                    {!deleteStepOpen ? (
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteStepOpen(true);
                          setDeleteConfirmPhrase('');
                          setDeletePassword('');
                          setDeleteError('');
                        }}
                        className="w-full py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-[#D95B4D] font-display font-extrabold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Удалить аккаунт и данные</span>
                      </button>
                    ) : (
                      <div className="bg-rose-50 border-2 border-rose-300 rounded-2xl p-3.5 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="font-display font-black text-xs text-[#9E2F23] flex items-center gap-1.5">
                            <AlertTriangle className="w-4 h-4 shrink-0" />
                            <span>Безвозвратное удаление аккаунта</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => setDeleteStepOpen(false)}
                            className="text-[11px] font-bold text-slate-600 hover:underline cursor-pointer"
                          >
                            Отмена
                          </button>
                        </div>
                        <p className="text-[11px] text-rose-950 leading-relaxed">
                          Будут удалены ваш профиль, учётная запись авторизации, заявки, приглашения, сообщения в чатах и личные данные.
                        </p>

                        <div>
                          <label className="block text-[11px] font-extrabold text-rose-950 mb-1">
                            Введите слово <strong>УДАЛИТЬ</strong> для подтверждения:
                          </label>
                          <input
                            type="text"
                            value={deleteConfirmPhrase}
                            onChange={(e) => setDeleteConfirmPhrase(e.target.value)}
                            placeholder="УДАЛИТЬ"
                            className="w-full px-3 py-2 rounded-xl bg-white border border-rose-300 font-bold text-base sm:text-xs"
                          />
                        </div>

                        {isPasswordAccount && (
                          <div>
                            <label className="block text-[11px] font-extrabold text-rose-950 mb-1">
                              Текущий пароль для повторной проверки:
                            </label>
                            <input
                              type="password"
                              autoComplete="current-password"
                              value={deletePassword}
                              onChange={(e) => setDeletePassword(e.target.value)}
                              placeholder="Введите пароль"
                              className="w-full px-3 py-2 rounded-xl bg-white border border-rose-300 font-bold text-base sm:text-xs"
                            />
                          </div>
                        )}

                        {deleteError && (
                          <div className="p-2 rounded-xl bg-white border border-rose-300 text-[11px] font-bold text-rose-800">
                            {deleteError}
                          </div>
                        )}

                        <button
                          type="button"
                          disabled={
                            authBusy ||
                            deleteConfirmPhrase.trim().toUpperCase() !== 'УДАЛИТЬ' ||
                            (isPasswordAccount && !deletePassword.trim())
                          }
                          onClick={async () => {
                            setDeleteError('');
                            try {
                              await onDeleteAccount(isPasswordAccount ? deletePassword : undefined);
                              setDeleteStepOpen(false);
                              setModal(null);
                              showToast('Ваш аккаунт и личные данные полностью удалены.');
                            } catch (err) {
                              setDeleteError(
                                err instanceof Error && err.message
                                  ? err.message
                                  : 'Не удалось удалить аккаунт. Проверьте пароль или повторный вход через Google.',
                              );
                            }
                          }}
                          className="w-full min-h-[42px] py-2.5 rounded-xl bg-[#D95B4D] hover:bg-[#C24538] disabled:opacity-50 text-white font-display font-black text-xs cursor-pointer"
                        >
                          {authBusy
                            ? 'Удаление...'
                            : isPasswordAccount
                              ? 'Удалить аккаунт навсегда'
                              : 'Подтвердить через Google и удалить аккаунт'}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {modal === 'invites' && (
                <div className="space-y-3">
                  {incomingInvites.length === 0 ? (
                    <p className="text-xs text-slate-600">Активных приглашений нет.</p>
                  ) : (
                    incomingInvites.map((inv) => (
                      <div
                        key={inv.id}
                        className="bg-white/90 rounded-2xl p-4 flex items-center justify-between gap-3"
                      >
                        <div>
                          <div className="font-display font-black text-sm text-[#2E1065]">
                            Команда «{inv.teamName}»
                          </div>
                          <div className="text-xs text-slate-600">
                            От игрока {inv.fromName} · Позиция: {inv.slingshotSlotId}
                          </div>
                        </div>
                        <div className="flex gap-1.5">
                          <button
                            onClick={async () => {
                              await onRespondInvite(inv, true);
                              setModal(null);
                              showToast(`Вы вступили в команду «${inv.teamName}»!`);
                            }}
                            className="px-3 py-1.5 rounded-xl bg-[#B7F542] text-[#7548E8] font-display font-black text-xs cursor-pointer"
                          >
                            Принять
                          </button>
                          <button
                            onClick={() => onRespondInvite(inv, false)}
                            className="px-3 py-1.5 rounded-xl bg-rose-100 text-[#D95B4D] font-display font-bold text-xs cursor-pointer"
                          >
                            Отклонить
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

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
              )}

              {modal === 'results' && (
                <div className="space-y-2.5">
                  {city.teams.length === 0 ? (
                    <p className="text-xs text-slate-600 text-center py-4">
                      Команды ещё не созданы — создайте первую команду и начните стройку!
                    </p>
                  ) : (
                    city.teams.map((t) => (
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
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {modal === 'shop' && profile && (
        <MaterialsShopModal
          team={myTeam}
          player={profile}
          onBuyMaterial={onBuyMaterial}
          onClaimMilestoneReward={onClaimMilestoneReward}
          onOpenTeams={() => onOpenTeams('teams')}
          onClose={() => setModal(null)}
        />
      )}
    </div>
  );
};
