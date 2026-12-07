import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Box,
  CheckCircle2,
  Coins,
  Crown,
  Eye,
  EyeOff,
  History,
  Home,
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
  Star,
  Target,
  Trash2,
  User,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  AVATARS,
  BUILDING_ELEMENTS,
  computePlayerStatsAndAchievements,
  MATERIALS_3D,
  PLAYER_ACHIEVEMENTS,
  PLAYER_COLORS,
  toNicknameKey,
  validateNickname,
} from '../../shared/catalog.ts';
import type {
  CityState,
  HouseMilestone,
  MaterialStockKey,
  PlayerAchievementDef,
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
  onCheckNickname: (name: string) => Promise<{ available: boolean; reason?: string }>;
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

type NickCheckState = {
  state: 'idle' | 'checking' | 'available' | 'taken';
  reason?: string;
};

function renderAchievementIcon(icon: PlayerAchievementDef['icon'], unlocked: boolean) {
  const cls = `w-4 h-4 shrink-0 ${unlocked ? 'text-[#7548E8]' : 'text-slate-400'}`;
  switch (icon) {
    case 'star':
      return <Star className={cls} />;
    case 'mail':
      return <Mail className={cls} />;
    case 'users':
      return <Users className={cls} />;
    case 'crown':
      return <Crown className={cls} />;
    case 'box':
      return <Box className={cls} />;
    case 'layers':
      return <Layers className={cls} />;
    case 'target':
      return <Target className={cls} />;
    case 'home':
      return <Home className={cls} />;
    case 'coins':
      return <Coins className={cls} />;
    default:
      return <Award className={cls} />;
  }
}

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
  onCheckNickname,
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
  const [regPasswordConfirm, setRegPasswordConfirm] = useState('');
  const [localRegError, setLocalRegError] = useState('');
  const [showRegPass, setShowRegPass] = useState(false);
  const [regAvatar, setRegAvatar] = useState('architect');
  const [regColor, setRegColor] = useState(PLAYER_COLORS[0]);
  const [regNickStatus, setRegNickStatus] = useState<NickCheckState>({ state: 'idle' });

  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPass, setShowLoginPass] = useState(false);

  const [resetEmail, setResetEmail] = useState('');
  const [resetSentMessage, setResetSentMessage] = useState('');
  const [verificationNotice, setVerificationNotice] = useState('');
  const [verifyBannerDismissed, setVerifyBannerDismissed] = useState(false);
  const [resendCooldownSec, setResendCooldownSec] = useState(0);

  // Profile edit & account deletion state
  const [editName, setEditName] = useState('');
  const [editAge, setEditAge] = useState('18');
  const [editNickStatus, setEditNickStatus] = useState<NickCheckState>({ state: 'idle' });
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileError, setProfileError] = useState('');
  const [profileResetMsg, setProfileResetMsg] = useState('');
  const [deleteStepOpen, setDeleteStepOpen] = useState(false);
  const [deleteConfirmPhrase, setDeleteConfirmPhrase] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [showDeletePass, setShowDeletePass] = useState(false);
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
      setProfileError('');
      setEditNickStatus({ state: 'idle' });
      if (profile.emailVerified) {
        setVerificationNotice('');
      }
    } else {
      setVerificationNotice('');
      setVerifyBannerDismissed(false);
      setProfileResetMsg('');
      setProfileError('');
      setDeleteStepOpen(false);
    }
  }, [profile?.id, profile?.name, profile?.age, profile?.emailVerified]);

  useEffect(() => {
    if (resendCooldownSec <= 0) return;
    const t = window.setTimeout(() => setResendCooldownSec((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [resendCooldownSec]);

  // Debounced live nickname check for registration & Google profile setup
  useEffect(() => {
    const active = needsProfileSetup || (modal === 'auth' && authTab === 'register');
    if (!active) return;
    const trimmed = regName.trim();
    if (!trimmed) {
      setRegNickStatus({ state: 'idle' });
      return;
    }
    const local = validateNickname(trimmed);
    if (!local.ok) {
      setRegNickStatus({ state: 'taken', reason: local.error });
      return;
    }
    let cancelled = false;
    setRegNickStatus({ state: 'checking' });
    const timer = window.setTimeout(() => {
      void onCheckNickname(trimmed).then((res) => {
        if (cancelled) return;
        setRegNickStatus(
          res.available
            ? { state: 'available' }
            : { state: 'taken', reason: res.reason || 'Этот никнейм уже занят.' },
        );
      });
    }, 320);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [regName, modal, authTab, needsProfileSetup, onCheckNickname]);

  // Debounced live nickname check for profile edit modal
  useEffect(() => {
    if (modal !== 'profile' || !profile) return;
    const trimmed = editName.trim();
    if (!trimmed) {
      setEditNickStatus({ state: 'taken', reason: 'Никнейм не может быть пустым.' });
      return;
    }
    if (toNicknameKey(trimmed) === toNicknameKey(profile.name)) {
      const local = validateNickname(trimmed);
      setEditNickStatus(local.ok ? { state: 'idle' } : { state: 'taken', reason: local.error });
      return;
    }
    const local = validateNickname(trimmed);
    if (!local.ok) {
      setEditNickStatus({ state: 'taken', reason: local.error });
      return;
    }
    let cancelled = false;
    setEditNickStatus({ state: 'checking' });
    const timer = window.setTimeout(() => {
      void onCheckNickname(trimmed).then((res) => {
        if (cancelled) return;
        setEditNickStatus(
          res.available
            ? { state: 'available' }
            : { state: 'taken', reason: res.reason || 'Этот никнейм уже занят.' },
        );
      });
    }, 320);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [editName, modal, profile, onCheckNickname]);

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
    setLocalRegError('');
    if (regPassword !== regPasswordConfirm) {
      setLocalRegError('Пароли не совпадают. Проверьте ввод.');
      return;
    }
    if (regNickStatus.state === 'taken') {
      setLocalRegError(regNickStatus.reason || 'Этот никнейм уже занят.');
      return;
    }
    try {
      const res = await onRegisterEmail({
        displayName: regName,
        email: regEmail,
        age: Number(regAge),
        password: regPassword,
        avatarId: regAvatar,
        color: regColor,
      });
      setRegPassword('');
      setRegPasswordConfirm('');
      setVerifyBannerDismissed(false);
      setModal(null);
      soundEngine.playChime();
      showToast(
        res.verificationSent
          ? 'Аккаунт создан (+100 баллов)! Письмо для подтверждения отправлено на ваш Email.'
          : 'Аккаунт создан (+100 баллов)! Подтвердите Email в профиле.',
      );
    } catch {
      // handled in authError
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await onLoginEmail(loginEmail, loginPassword);
      setLoginPassword('');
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
        `Если аккаунт с адресом ${resetEmail.trim()} зарегистрирован, письмо для сброса пароля отправлено. Проверьте «Входящие» и «Спам».`,
      );
    } catch {
      // handled in authError
    }
  };

  const handleResendVerificationClick = async () => {
    if (resendCooldownSec > 0 || authBusy) return;
    setVerificationNotice('');
    try {
      await onResendVerification();
      setResendCooldownSec(30);
      setVerificationNotice('Письмо для подтверждения отправлено! Проверьте «Входящие» и «Спам».');
      showToast('Письмо для подтверждения отправлено на Email.');
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Не удалось отправить письмо сейчас — попробуйте чуть позже.';
      setVerificationNotice(msg);
    }
  };

  const handleRefreshVerificationClick = async () => {
    if (authBusy) return;
    const ok = await onRefreshVerification();
    if (ok) {
      setVerificationNotice('Email успешно подтверждён!');
      showToast('Email подтверждён! Открыто достижение.');
    } else {
      setVerificationNotice('Пока не подтверждён — перейдите по ссылке из письма и нажмите ещё раз.');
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
  const playerXpInLevel = (profile?.xp ?? 0) % 250;
  const playerXpPct = Math.min(100, playerXpInLevel / 2.5);
  const playerStats = useMemo(
    () => (profile ? computePlayerStatsAndAchievements(profile, city.teams) : null),
    [profile, city.teams],
  );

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
                onClick={() => {
                  setProfileError('');
                  setProfileResetMsg('');
                  setModal('profile');
                }}
                title={profile.emailVerified ? 'Открыть профиль игрока' : 'Профиль (подтвердите Email)'}
                className="flex items-center gap-2.5 bg-[#F5E8D0]/[0.94] hover:bg-[#FAF1E0] border-2 border-white/80 rounded-2xl px-3 py-1.5 shadow-[0_4px_0_rgba(117,72,232,0.2)] transition-transform hover:scale-[1.02] cursor-pointer"
              >
                <div className="relative shrink-0">
                  <PlayerAvatar avatarId={profile.avatarId} color={profile.color} size={34} />
                  {!profile.emailVerified && (
                    <span
                      title="Email не подтверждён"
                      className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-amber-400 border-2 border-white"
                    />
                  )}
                </div>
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

        {/* Non-blocking Email Verification Banner */}
        {profile && !profile.emailVerified && !verifyBannerDismissed && (
          <div className="max-w-[1360px] mx-auto mt-2.5">
            <div className="bg-amber-50/[0.96] border-2 border-amber-300 rounded-2xl px-3.5 py-2 shadow-sm flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-amber-950 font-bold min-w-0">
                <Mail className="w-4 h-4 text-amber-600 shrink-0" />
                <span className="truncate">
                  Подтвердите Email <strong>{profile.email}</strong> (проверьте «Входящие» и «Спам»).
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={authBusy || resendCooldownSec > 0}
                  onClick={() => void handleResendVerificationClick()}
                  className="px-2.5 py-1 rounded-xl bg-[#7548E8] text-white font-display font-extrabold text-[11px] disabled:opacity-55 cursor-pointer"
                >
                  {resendCooldownSec > 0 ? `Повтор через ${resendCooldownSec}с` : 'Отправить письмо'}
                </button>
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => void handleRefreshVerificationClick()}
                  className="px-2.5 py-1 rounded-xl bg-white border border-amber-400 text-[#2E1065] font-display font-extrabold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Я подтвердил(а)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setVerifyBannerDismissed(true)}
                  aria-label="Скрыть напоминание"
                  className="p-1 rounded-lg text-amber-800 hover:bg-amber-200/60 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}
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
              {(authError || localRegError) && (
                <div className="p-3 rounded-2xl bg-rose-100 border border-rose-300 text-xs font-bold text-rose-800 leading-relaxed">
                  {localRegError || authError}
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
                        Уникальный никнейм (2–24)
                      </label>
                      <input
                        type="text"
                        required
                        minLength={2}
                        maxLength={24}
                        autoComplete="nickname"
                        value={regName}
                        onChange={(e) => {
                          setLocalRegError('');
                          onClearAuthError();
                          setRegName(e.target.value);
                        }}
                        placeholder="Например: Максим"
                        className={`w-full px-3 py-2.5 rounded-xl bg-white border-2 font-bold text-base sm:text-sm ${
                          regNickStatus.state === 'taken'
                            ? 'border-rose-400'
                            : regNickStatus.state === 'available'
                              ? 'border-emerald-400'
                              : 'border-[#7548E8]/20'
                        }`}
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
                  {regNickStatus.state !== 'idle' && (
                    <div
                      className={`text-[11px] font-bold flex items-center gap-1 -mt-1 ${
                        regNickStatus.state === 'available'
                          ? 'text-emerald-700'
                          : regNickStatus.state === 'taken'
                            ? 'text-rose-700'
                            : 'text-slate-500'
                      }`}
                    >
                      {regNickStatus.state === 'checking' && <span>Проверяем доступность никнейма...</span>}
                      {regNickStatus.state === 'available' && (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>Никнейм свободен</span>
                        </>
                      )}
                      {regNickStatus.state === 'taken' && (
                        <>
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>{regNickStatus.reason}</span>
                        </>
                      )}
                    </div>
                  )}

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
                    disabled={authBusy || regNickStatus.state === 'taken' || regNickStatus.state === 'checking'}
                    className="w-full min-h-[44px] py-3 rounded-2xl bg-[#B7F542] text-[#7548E8] font-display font-black text-sm shadow-[0_4px_0_#7EB81B] cursor-pointer disabled:opacity-55"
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
                      onChange={(e) => {
                        onClearAuthError();
                        setResetEmail(e.target.value);
                      }}
                      placeholder="name@yandex.ru, mail.ru, gmail.com..."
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
                      setLocalRegError('');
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
                        setLocalRegError('');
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
                        setLocalRegError('');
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
                            Уникальный никнейм
                          </label>
                          <input
                            type="text"
                            required
                            minLength={2}
                            maxLength={24}
                            autoComplete="nickname"
                            value={regName}
                            onChange={(e) => {
                              setLocalRegError('');
                              onClearAuthError();
                              setRegName(e.target.value);
                            }}
                            placeholder="Архитектор_01"
                            className={`w-full px-3 py-2 rounded-xl bg-white border font-bold text-base sm:text-sm ${
                              regNickStatus.state === 'taken'
                                ? 'border-rose-400'
                                : regNickStatus.state === 'available'
                                  ? 'border-emerald-400'
                                  : 'border-[#7548E8]/25'
                            }`}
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
                      {regNickStatus.state !== 'idle' && (
                        <div
                          className={`text-[11px] font-bold flex items-center gap-1 -mt-1.5 ${
                            regNickStatus.state === 'available'
                              ? 'text-emerald-700'
                              : regNickStatus.state === 'taken'
                                ? 'text-rose-700'
                                : 'text-slate-500'
                          }`}
                        >
                          {regNickStatus.state === 'checking' && <span>Проверяем никнейм...</span>}
                          {regNickStatus.state === 'available' && (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              <span>Никнейм свободен</span>
                            </>
                          )}
                          {regNickStatus.state === 'taken' && (
                            <>
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                              <span>{regNickStatus.reason}</span>
                            </>
                          )}
                        </div>
                      )}
                      <div>
                        <label className="block text-xs font-extrabold text-[#2E1065] mb-1">
                          Email (любой почтовый сервис)
                        </label>
                        <input
                          type="email"
                          required
                          autoComplete="email"
                          value={regEmail}
                          onChange={(e) => {
                            setLocalRegError('');
                            onClearAuthError();
                            setRegEmail(e.target.value);
                          }}
                          placeholder="name@yandex.ru, mail.ru, gmail.com..."
                          className="w-full px-3 py-2 rounded-xl bg-white border border-[#7548E8]/25 font-bold text-base sm:text-sm"
                        />
                        <p className="text-[10px] text-slate-600 mt-0.5">
                          Подходит любая почта — после регистрации придёт письмо подтверждения.
                        </p>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label className="block text-xs font-extrabold text-[#2E1065] mb-1">
                            Пароль (мин. 6 симв.)
                          </label>
                          <div className="relative">
                            <input
                              type={showRegPass ? 'text' : 'password'}
                              required
                              minLength={6}
                              autoComplete="new-password"
                              value={regPassword}
                              onChange={(e) => {
                                setLocalRegError('');
                                setRegPassword(e.target.value);
                              }}
                              className="w-full pl-3 pr-9 py-2 rounded-xl bg-white border border-[#7548E8]/25 font-bold text-base sm:text-sm"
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
                          <label className="block text-xs font-extrabold text-[#2E1065] mb-1">
                            Повторите пароль
                          </label>
                          <input
                            type={showRegPass ? 'text' : 'password'}
                            required
                            minLength={6}
                            autoComplete="new-password"
                            value={regPasswordConfirm}
                            onChange={(e) => {
                              setLocalRegError('');
                              setRegPasswordConfirm(e.target.value);
                            }}
                            className={`w-full px-3 py-2 rounded-xl bg-white border font-bold text-base sm:text-sm ${
                              regPasswordConfirm && regPassword !== regPasswordConfirm
                                ? 'border-rose-400'
                                : 'border-[#7548E8]/25'
                            }`}
                          />
                        </div>
                      </div>
                      {regPasswordConfirm && regPassword !== regPasswordConfirm && (
                        <p className="text-[11px] font-bold text-rose-700 -mt-1.5">
                          Пароли не совпадают
                        </p>
                      )}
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
                        disabled={
                          authBusy ||
                          regNickStatus.state === 'taken' ||
                          regNickStatus.state === 'checking' ||
                          (Boolean(regPasswordConfirm) && regPassword !== regPasswordConfirm)
                        }
                        className="w-full min-h-[44px] py-3 rounded-2xl bg-[#B7F542] text-[#7548E8] font-display font-black text-sm shadow-[0_4px_0_#7EB81B] cursor-pointer disabled:opacity-55"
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

              {modal === 'profile' && profile && playerStats && (
                <div className="space-y-4">
                  {/* Profile Header Card */}
                  <div className="flex items-center justify-between gap-3 bg-white/90 rounded-2xl p-4 border border-[#7548E8]/15">
                    <div className="flex items-center gap-3 min-w-0">
                      <PlayerAvatar avatarId={profile.avatarId} color={profile.color} size={56} />
                      <div className="min-w-0">
                        <div className="font-display font-black text-lg text-[#2E1065] truncate">
                          {profile.name}{' '}
                          <span className="text-xs font-bold text-slate-500">({profile.age} л.)</span>
                        </div>
                        <div className="text-xs font-bold text-[#7548E8] truncate">
                          {profile.email}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2">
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
                          {myTeam && (
                            <span className="text-[11px] font-bold text-slate-600 truncate">
                              · Команда «{myTeam.name}»
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        setDeleteStepOpen(false);
                        setProfileError('');
                        setProfileResetMsg('');
                        await onLogout();
                        setModal(null);
                        showToast('Вы вышли из аккаунта.');
                      }}
                      className="px-3 py-2 rounded-xl bg-rose-100 hover:bg-rose-200 text-[#D95B4D] font-display font-extrabold text-xs flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Выйти</span>
                    </button>
                  </div>

                  {/* Level, XP & Core Stats */}
                  <div className="bg-white/85 rounded-2xl p-3.5 border border-[#7548E8]/15 space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-display font-black text-[#2E1065]">
                        Уровень {playerLevel}
                      </span>
                      <span className="font-mono font-bold text-[#7548E8] tabular-nums">
                        {playerXpInLevel} / 250 XP
                      </span>
                    </div>
                    <div className="w-full h-2.5 bg-[#F5E8D0] rounded-full overflow-hidden border border-[#7548E8]/20">
                      <div
                        className="h-full bg-[#B7F542] rounded-full transition-all"
                        style={{ width: `${Math.max(4, playerXpPct)}%` }}
                      />
                    </div>
                    <div className="grid grid-cols-3 gap-2 pt-1">
                      <div className="rounded-xl bg-[#FAF3E6] px-2.5 py-2 text-center">
                        <div className="font-mono font-black text-sm text-[#2E1065] tabular-nums">
                          {profile.points.toLocaleString('ru-RU')}
                        </div>
                        <div className="text-[10px] font-bold text-slate-600">Очки</div>
                      </div>
                      <div className="rounded-xl bg-[#FAF3E6] px-2.5 py-2 text-center">
                        <div className="font-mono font-black text-sm text-[#2E1065] tabular-nums">
                          {playerStats.blocksPlaced}
                        </div>
                        <div className="text-[10px] font-bold text-slate-600">Блоков</div>
                      </div>
                      <div className="rounded-xl bg-[#FAF3E6] px-2.5 py-2 text-center">
                        <div className="font-mono font-black text-sm text-[#2E1065] tabular-nums">
                          {playerStats.unlockedIds.length}/{PLAYER_ACHIEVEMENTS.length}
                        </div>
                        <div className="text-[10px] font-bold text-slate-600">Достижения</div>
                      </div>
                    </div>
                  </div>

                  {/* Email Verification Panel */}
                  {!profile.emailVerified && (
                    <div className="bg-amber-50 border border-amber-300 rounded-2xl p-3 space-y-2">
                      <p className="text-xs font-bold text-amber-900">
                        Подтвердите ваш Email, перейдя по ссылке из письма (проверьте «Входящие» и «Спам»).
                      </p>
                      {verificationNotice && (
                        <p className="text-[11px] font-extrabold text-[#7548E8]">{verificationNotice}</p>
                      )}
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={authBusy || resendCooldownSec > 0}
                          onClick={() => void handleResendVerificationClick()}
                          className="px-3 py-1.5 rounded-xl bg-[#7548E8] text-white font-display font-extrabold text-xs disabled:opacity-55 cursor-pointer"
                        >
                          {resendCooldownSec > 0
                            ? `Повтор через ${resendCooldownSec} с`
                            : 'Отправить письмо повторно'}
                        </button>
                        <button
                          type="button"
                          disabled={authBusy}
                          onClick={() => void handleRefreshVerificationClick()}
                          className="px-3 py-1.5 rounded-xl bg-white border border-amber-400 text-[#2E1065] font-display font-extrabold text-xs inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Я подтвердил(а)</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Player Achievements */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold text-[#2E1065]">
                        Достижения игрока
                      </span>
                      <span className="text-[11px] font-mono font-bold text-[#7548E8] tabular-nums">
                        {playerStats.unlockedIds.length} из {PLAYER_ACHIEVEMENTS.length}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-[168px] overflow-y-auto thin-scroll pr-0.5">
                      {PLAYER_ACHIEVEMENTS.map((ach) => {
                        const unlocked = playerStats.unlockedIds.includes(ach.id);
                        return (
                          <div
                            key={ach.id}
                            className={`rounded-xl px-2.5 py-2 border flex items-center gap-2 ${
                              unlocked
                                ? 'bg-white border-emerald-300 shadow-[0_1px_0_rgba(16,185,129,0.2)]'
                                : 'bg-white/45 border-[#7548E8]/10 opacity-65'
                            }`}
                          >
                            <div
                              className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                                unlocked ? 'bg-[#B7F542]/65' : 'bg-slate-200/70'
                              }`}
                            >
                              {renderAchievementIcon(ach.icon, unlocked)}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="font-display font-extrabold text-[11px] text-[#2E1065] leading-tight truncate">
                                {ach.title}
                              </div>
                              <div className="text-[10px] text-slate-600 leading-tight truncate">
                                {ach.description}
                              </div>
                            </div>
                            {unlocked && (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Edit Nickname, Age, Avatar & Color */}
                  <div className="pt-2 border-t border-[#7548E8]/15 space-y-3">
                    {profileError && (
                      <div className="p-2.5 rounded-xl bg-rose-100 border border-rose-300 text-xs font-bold text-rose-800">
                        {profileError}
                      </div>
                    )}

                    <div className="grid grid-cols-3 gap-2">
                      <div className="col-span-2">
                        <label className="block text-xs font-extrabold text-[#2E1065] mb-1">
                          Уникальный никнейм
                        </label>
                        <input
                          type="text"
                          value={editName}
                          minLength={2}
                          maxLength={24}
                          onChange={(e) => {
                            setProfileError('');
                            setEditName(e.target.value);
                          }}
                          className={`w-full px-3 py-2 rounded-xl bg-white border font-bold text-base sm:text-sm ${
                            editNickStatus.state === 'taken'
                              ? 'border-rose-400'
                              : editNickStatus.state === 'available'
                                ? 'border-emerald-400'
                                : 'border-[#7548E8]/25'
                          }`}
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
                          onChange={(e) => {
                            setProfileError('');
                            setEditAge(e.target.value);
                          }}
                          className="w-full px-3 py-2 rounded-xl bg-white border border-[#7548E8]/25 font-bold text-base sm:text-sm"
                        />
                      </div>
                    </div>

                    {editNickStatus.state !== 'idle' && (
                      <div
                        className={`text-[11px] font-bold flex items-center gap-1 -mt-1.5 ${
                          editNickStatus.state === 'available'
                            ? 'text-emerald-700'
                            : editNickStatus.state === 'taken'
                              ? 'text-rose-700'
                              : 'text-slate-500'
                        }`}
                      >
                        {editNickStatus.state === 'checking' && <span>Проверяем никнейм...</span>}
                        {editNickStatus.state === 'available' && (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            <span>Никнейм свободен</span>
                          </>
                        )}
                        {editNickStatus.state === 'taken' && (
                          <>
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            <span>{editNickStatus.reason}</span>
                          </>
                        )}
                      </div>
                    )}

                    <div>
                      <span className="block text-xs font-extrabold text-[#2E1065] mb-1.5">
                        Аватар
                      </span>
                      <div className="grid grid-cols-6 gap-2">
                        {AVATARS.map((av) => (
                          <button
                            type="button"
                            key={av.id}
                            disabled={profileSaving}
                            onClick={async () => {
                              setProfileError('');
                              try {
                                await onUpdateProfile({ avatarId: av.id });
                                showToast('Аватар сохранён!');
                              } catch (err) {
                                setProfileError(
                                  err instanceof Error ? err.message : 'Не удалось обновить аватар.',
                                );
                              }
                            }}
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
                            type="button"
                            key={clr}
                            disabled={profileSaving}
                            onClick={async () => {
                              setProfileError('');
                              try {
                                await onUpdateProfile({ color: clr });
                                showToast('Цвет обновлён!');
                              } catch (err) {
                                setProfileError(
                                  err instanceof Error ? err.message : 'Не удалось обновить цвет.',
                                );
                              }
                            }}
                            className={`w-8 h-8 rounded-full cursor-pointer ${
                              profile.color === clr ? 'ring-3 ring-[#7548E8] ring-offset-2' : ''
                            }`}
                            style={{ backgroundColor: clr }}
                          />
                        ))}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={
                        profileSaving ||
                        editNickStatus.state === 'taken' ||
                        editNickStatus.state === 'checking'
                      }
                      onClick={async () => {
                        setProfileError('');
                        setProfileSaving(true);
                        try {
                          await onUpdateProfile({ name: editName, age: Number(editAge) });
                          showToast('Профиль обновлён!');
                          setModal(null);
                        } catch (err) {
                          setProfileError(
                            err instanceof Error && err.message
                              ? err.message
                              : 'Не удалось сохранить изменения профиля.',
                          );
                        } finally {
                          setProfileSaving(false);
                        }
                      }}
                      className="w-full py-3 rounded-2xl bg-[#B7F542] text-[#7548E8] font-display font-black text-sm shadow-[0_4px_0_#7EB81B] cursor-pointer disabled:opacity-55"
                    >
                      {profileSaving ? 'Сохранение...' : 'Сохранить изменения'}
                    </button>
                  </div>

                  {/* Password reset link for Email/Password accounts */}
                  {isPasswordAccount && profile.email && (
                    <div className="pt-2 border-t border-[#7548E8]/15 space-y-2">
                      {profileResetMsg && (
                        <div className="p-2.5 rounded-xl bg-emerald-100 border border-emerald-300 text-[11px] font-bold text-emerald-800">
                          {profileResetMsg}
                        </div>
                      )}
                      <button
                        type="button"
                        disabled={authBusy}
                        onClick={async () => {
                          setProfileError('');
                          setProfileResetMsg('');
                          try {
                            await onSendPasswordReset(profile.email);
                            setProfileResetMsg(
                              `Письмо для смены пароля отправлено на ${profile.email}. Проверьте «Входящие» и «Спам».`,
                            );
                          } catch (err) {
                            setProfileError(
                              err instanceof Error ? err.message : 'Не удалось отправить письмо для сброса пароля.',
                            );
                          }
                        }}
                        className="w-full py-2.5 rounded-xl bg-white/85 hover:bg-white border border-[#7548E8]/20 text-[#2E1065] font-display font-extrabold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <KeyRound className="w-3.5 h-3.5 text-[#7548E8]" />
                        <span>Восстановить / сменить пароль по Email</span>
                      </button>
                    </div>
                  )}

                  {/* Self-Service Account & Personal Data Deletion */}
                  <div className="pt-2 border-t border-[#7548E8]/20">
                    {!deleteStepOpen ? (
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteStepOpen(true);
                          setDeleteConfirmPhrase('');
                          setDeletePassword('');
                          setShowDeletePass(false);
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
                          Будут безвозвратно удалены ваш профиль, учётная запись, уникальный никнейм, заявки, входящие и исходящие приглашения, сообщения в чатах и персональные данные.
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
                            <div className="relative">
                              <input
                                type={showDeletePass ? 'text' : 'password'}
                                autoComplete="current-password"
                                value={deletePassword}
                                onChange={(e) => setDeletePassword(e.target.value)}
                                placeholder="Введите пароль"
                                className="w-full pl-3 pr-9 py-2 rounded-xl bg-white border border-rose-300 font-bold text-base sm:text-xs"
                              />
                              <button
                                type="button"
                                onClick={() => setShowDeletePass((v) => !v)}
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-rose-700 cursor-pointer"
                                aria-label="Показать пароль"
                              >
                                {showDeletePass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                              </button>
                            </div>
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
