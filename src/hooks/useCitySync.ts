import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  deleteUser,
  EmailAuthProvider,
  getRedirectResult,
  onAuthStateChanged,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile as updateAuthProfile,
  type User,
} from 'firebase/auth';
import {
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  enableNetwork,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  ACHIEVEMENT_MATERIAL_REWARDS,
  AVATARS,
  computePlayerStatsAndAchievements,
  createDefaultSlingshotSlots,
  createInitialTeamMaterials,
  evaluateHouseMilestones,
  isValidEmailAddress,
  PLAYER_ACHIEVEMENTS,
  PLAYER_COLORS,
  SHOP_ITEMS,
  toNicknameKey,
  validateNickname,
} from '../../shared/catalog.ts';
import type {
  BlockSyncStatus,
  BlueprintSlot,
  BuildMode,
  BuildTimer,
  CaptainElection,
  ChatMessage,
  CityState,
  ConnectionState,
  CustomBlueprint,
  DynamiteLockState,
  DynamiteMode,
  HouseMilestone,
  JoinRequest,
  MaterialId,
  MaterialStockKey,
  PlacedBlock3D,
  PlayerAchievementId,
  PlayerProfile,
  PresenceStatus,
  PublicPlayer,
  ScoreLogEntry,
  SlingshotSlot,
  TeamData,
  TeamInvite,
  TeamMember,
  TeamPlayerPresence,
  TeamPurchase,
} from '../../shared/types.ts';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../firebase.ts';

const VALID_ACHIEVEMENT_IDS = new Set<string>(PLAYER_ACHIEVEMENTS.map((a) => a.id));

function sanitizeText(input: unknown, maxLen: number): string {
  if (typeof input !== 'string') return '';
  return input.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

function logSnapshotError(err: unknown, op: OperationType, path: string): void {
  const code = (err as { code?: string })?.code ?? '';
  const msg = err instanceof Error ? err.message : String(err);
  console.error(`[Firestore ${op}] ${path}${code ? ` (${code})` : ''}:`, msg);
}

function tsToMs(val: unknown): number {
  if (typeof val === 'number') return val;
  if (val instanceof Timestamp) return val.toMillis();
  if (val && typeof (val as { toMillis?: () => number }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  return Date.now();
}

type RawTeamData = Omit<
  TeamData,
  'members' | 'joinRequests' | 'blocks' | 'scoreLogs' | 'customBlueprints' | 'presence' | 'purchases'
>;

function parseTeamDoc(id: string, v: Record<string, unknown>): RawTeamData {
  const rawMaterials = (v.materials ?? {}) as Record<string, number>;
  const materials = {
    ...createInitialTeamMaterials(),
    ...rawMaterials,
  } as Record<MaterialStockKey, number>;
  const teamId = String(v.id || id);
  return {
    id: teamId,
    projectId: v.projectId ? String(v.projectId) : `proj-${teamId}`,
    name: String(v.name || 'Команда'),
    emblem: String(v.emblem || 'home'),
    color: String(v.color || '#7548E8'),
    captainId: String(v.captainId || ''),
    creatorUid: v.creatorUid ? String(v.creatorUid) : (v.captainId ? String(v.captainId) : undefined),
    creatorName: v.creatorName ? String(v.creatorName) : undefined,
    openJoin: Boolean(v.openJoin),
    plotIndex: Number(v.plotIndex ?? 0),
    score: Number(v.score ?? 0),
    level: Number(v.level ?? 1),
    completedHouse: Boolean(v.completedHouse),
    buildMode: (v.buildMode === 'turn_based' ? 'turn_based' : 'free') as BuildMode,
    currentTurnPlayerId: v.currentTurnPlayerId ? String(v.currentTurnPlayerId) : null,
    blueprintId: String(v.blueprintId || 'cottage'),
    materials,
    claimedMilestones: Array.isArray(v.claimedMilestones) ? v.claimedMilestones.map(String) : [],
    slingshotSlots: Array.isArray(v.slingshotSlots)
      ? (v.slingshotSlots as SlingshotSlot[])
      : createDefaultSlingshotSlots(),
    timer: (v.timer as BuildTimer | null) ?? null,
    election: (v.election as CaptainElection | null) ?? null,
    dynamiteLock: (v.dynamiteLock as DynamiteLockState | null) ?? null,
    likes: Array.isArray(v.likes) ? v.likes.map(String) : [],
    votes: Array.isArray(v.votes) ? v.votes.map(String) : [],
    createdAt: v.createdAt ? tsToMs(v.createdAt) : 0,
  };
}

export function mapAuthErrorMessage(err: unknown): string {
  const code = (err as { code?: string })?.code ?? '';
  switch (code) {
    case 'auth/email-already-in-use':
      return 'Этот Email уже зарегистрирован. Переключитесь на вкладку «Вход» или восстановите пароль.';
    case 'auth/account-exists-with-different-credential':
      return 'Аккаунт с этим Email уже существует с другим способом входа. Войдите по Email и паролю или восстановите пароль.';
    case 'auth/invalid-email':
    case 'auth/missing-email':
      return 'Некорректный формат Email. Подойдёт любой почтовый сервис.';
    case 'auth/weak-password':
      return 'Пароль слишком короткий (минимум 6 символов).';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Неверный Email или пароль.';
    case 'auth/user-disabled':
      return 'Этот аккаунт отключён администратором.';
    case 'auth/too-many-requests':
      return 'Слишком много попыток. Подождите пару минут и попробуйте снова.';
    case 'auth/network-request-failed':
      return 'Нет соединения с сервером Firebase. Проверьте интернет и повторите.';
    case 'auth/operation-not-allowed':
      return 'Вход по Email/паролю сейчас отключён в Firebase Console (Authentication → Sign-in method → Email/Password). Включите его в консоли Firebase.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Окно входа Google было закрыто.';
    case 'auth/popup-blocked':
      return 'Браузер заблокировал всплывающее окно Google. Разрешите всплывающие окна и повторите.';
    case 'auth/operation-not-supported-in-this-environment':
      return 'Вход через всплывающее окно не поддерживается в текущем браузере.';
    case 'auth/unauthorized-domain':
    case 'auth/unauthorized-continue-uri':
      return 'Домен сайта не добавлен в Firebase Auth (Authentication → Settings → Authorized domains).';
    case 'auth/requires-recent-login':
      return 'Для этого действия требуется повторно подтвердить вход в аккаунт.';
    case 'auth/user-mismatch':
      return 'Выбран другой Google-аккаунт. Войдите под тем же аккаунтом, который удаляете.';
    default:
      return err instanceof Error ? err.message : 'Ошибка авторизации';
  }
}

interface UseCitySyncOptions {
  activeTeamId: string | null;
  onBlockLaunched?: (teamId: string, block: PlacedBlock3D) => void;
  onTeamBlocksSynced?: (teamId: string, blocks: PlacedBlock3D[]) => void;
  onBlockReclaimed?: (teamId: string, blockId: string) => void;
}

export function useCitySync({
  activeTeamId,
  onBlockLaunched,
  onTeamBlocksSynced,
  onBlockReclaimed,
}: UseCitySyncOptions) {
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<PlayerProfile | null>(null);
  const [needsProfileSetup, setNeedsProfileSetup] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');

  const [publicPlayers, setPublicPlayers] = useState<PublicPlayer[]>([]);
  const [playerLastSeenMs, setPlayerLastSeenMs] = useState<Record<string, number>>({});
  const [queryTeams, setQueryTeams] = useState<RawTeamData[]>([]);
  const [captainTeamsById, setCaptainTeamsById] = useState<Record<string, RawTeamData>>({});
  const [extraTeamsById, setExtraTeamsById] = useState<Record<string, RawTeamData>>({});
  const [myMemberTeamIds, setMyMemberTeamIds] = useState<string[]>([]);
  const [rawTeamsLoaded, setRawTeamsLoaded] = useState(false);
  const [membersByTeam, setMembersByTeam] = useState<Record<string, TeamMember[]>>({});
  const [presenceByTeam, setPresenceByTeam] = useState<Record<string, TeamPlayerPresence[]>>({});
  const [requestsByTeam, setRequestsByTeam] = useState<Record<string, JoinRequest[]>>({});
  const [blocksByTeam, setBlocksByTeam] = useState<Record<string, PlacedBlock3D[]>>({});
  const [blocksHydratedByTeam, setBlocksHydratedByTeam] = useState<Record<string, boolean>>({});
  const [customBlueprintsByTeam, setCustomBlueprintsByTeam] = useState<Record<string, CustomBlueprint[]>>({});
  const [scoreLogsByTeam, setScoreLogsByTeam] = useState<Record<string, ScoreLogEntry[]>>({});
  const [purchasesByTeam, setPurchasesByTeam] = useState<Record<string, TeamPurchase[]>>({});
  const [teamChats, setTeamChats] = useState<Record<string, ChatMessage[]>>({});
  const [cityChat, setCityChat] = useState<ChatMessage[]>([]);
  const [targetHouses, setTargetHouses] = useState<number>(10);
  const [incomingInvites, setIncomingInvites] = useState<TeamInvite[]>([]);
  const [browserOnline, setBrowserOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [firestoreFromCache, setFirestoreFromCache] = useState<boolean>(false);
  const [blocksFromCacheByTeam, setBlocksFromCacheByTeam] = useState<Record<string, boolean>>({});
  const [syncErrorActive, setSyncErrorActive] = useState<boolean>(false);
  const [isReconnecting, setIsReconnecting] = useState<boolean>(false);
  const [lastSyncedAtMs, setLastSyncedAtMs] = useState<number>(0);
  const [presenceTickMs, setPresenceTickMs] = useState<number>(() => Date.now());

  const cbRef = useRef({ onBlockLaunched, onTeamBlocksSynced, onBlockReclaimed });
  cbRef.current = { onBlockLaunched, onTeamBlocksSynced, onBlockReclaimed };

  const profileRef = useRef(profile);
  profileRef.current = profile;

  const cityRef = useRef<CityState | null>(null);
  const deleteTeamRef = useRef<((teamId: string) => Promise<void>) | null>(null);
  const creatingProfileUidRef = useRef<string | null>(null);
  const createTeamInFlightRef = useRef<Promise<string> | null>(null);
  const buyInFlightRef = useRef<boolean>(false);
  const prevBlockIdsRef = useRef<Record<string, Set<string>>>({});
  const localLaunchedBlocksRef = useRef<Record<string, PlacedBlock3D>>({});
  const presenceRecvRef = useRef<Record<string, { sig: string; recvAt: number }>>({});
  const wasOfflineRef = useRef<boolean>(false);
  const launchSeqRef = useRef<number>(0);
  const presenceSeqRef = useRef<number>(0);
  const lastPresenceSentAtRef = useRef<number>(0);
  const lastVerifyPollAtRef = useRef<number>(0);
  const lastSyncedAchievementsKeyRef = useRef<string>('');
  const claimedLegacyNickForUidRef = useRef<string>('');

  // Track browser network state + periodic freshness clock for online/connecting/offline checks
  useEffect(() => {
    const onOnline = () => setBrowserOnline(true);
    const onOffline = () => {
      wasOfflineRef.current = true;
      setBrowserOnline(false);
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    const iv = window.setInterval(() => setPresenceTickMs(Date.now()), 5000);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.clearInterval(iv);
    };
  }, []);

  const activeBlocksFromCache = activeTeamId ? Boolean(blocksFromCacheByTeam[activeTeamId]) : false;

  const connectionState: ConnectionState = useMemo(() => {
    if (!browserOnline) return 'offline';
    if (!authReady || !authUser || !profile) return 'connecting';
    if (isReconnecting || syncErrorActive || firestoreFromCache || activeBlocksFromCache) return 'connecting';
    return 'connected';
  }, [browserOnline, authReady, authUser, profile, isReconnecting, syncErrorActive, firestoreFromCache, activeBlocksFromCache]);

  // 1. Firebase Auth Listener + Persistence + Mobile Redirect Result
  useEffect(() => {
    void setPersistence(auth, browserLocalPersistence).catch(() => {});
    void getRedirectResult(auth).catch((err) => {
      const code = (err as { code?: string })?.code ?? '';
      if (code && code !== 'auth/no-auth-event') {
        setAuthError(mapAuthErrorMessage(err));
      }
    });

    const unsub = onAuthStateChanged(auth, (user) => {
      setAuthUser(user);
      setAuthReady(true);
      if (!user) {
        setProfile(null);
        setNeedsProfileSetup(false);
        setPublicPlayers([]);
        setPlayerLastSeenMs({});
        setQueryTeams([]);
        setCaptainTeamsById({});
        setExtraTeamsById({});
        setMyMemberTeamIds([]);
        setRawTeamsLoaded(false);
        setMembersByTeam({});
        setPresenceByTeam({});
        setRequestsByTeam({});
        setBlocksByTeam({});
        setBlocksHydratedByTeam({});
        setCustomBlueprintsByTeam({});
        setScoreLogsByTeam({});
        setPurchasesByTeam({});
        setTeamChats({});
        setCityChat([]);
        setIncomingInvites([]);
        localLaunchedBlocksRef.current = {};
        prevBlockIdsRef.current = {};
        lastSyncedAchievementsKeyRef.current = '';
        claimedLegacyNickForUidRef.current = '';
      }
    });
    return () => unsub();
  }, []);

  // 2. Private User Profile Listener (/users/{uid})
  useEffect(() => {
    if (!authReady || !authUser) return;
    const userPath = `users/${authUser.uid}`;
    const unsub = onSnapshot(
      doc(db, 'users', authUser.uid),
      { includeMetadataChanges: true },
      (snap) => {
        setFirestoreFromCache(snap.metadata.fromCache);
        if (!snap.exists()) {
          setProfile(null);
          // Avoid flashing profile-setup modal while registerWithEmail is writing the initial profile batch
          if (
            creatingProfileUidRef.current !== 'pending' &&
            creatingProfileUidRef.current !== authUser.uid
          ) {
            setNeedsProfileSetup(true);
          }
          return;
        }
        const d = snap.data();
        const parsedAchievements = Array.isArray(d.achievements)
          ? (d.achievements.filter(
              (a: unknown): a is PlayerAchievementId =>
                typeof a === 'string' && VALID_ACHIEVEMENT_IDS.has(a),
            ) as PlayerAchievementId[])
          : ['first_steps' as PlayerAchievementId];
        const liveVerified = Boolean(
          auth.currentUser && auth.currentUser.uid === authUser.uid
            ? auth.currentUser.emailVerified
            : authUser.emailVerified,
        );
        setProfile({
          id: authUser.uid,
          name: String(d.displayName || authUser.displayName || 'Строитель'),
          nicknameKey: typeof d.nicknameKey === 'string' ? d.nicknameKey : undefined,
          email: String(d.email || authUser.email || ''),
          age: Number(d.age) || 18,
          avatarId: String(d.avatarId || 'architect'),
          color: String(d.color || '#7548E8'),
          points: Number(d.points ?? 100),
          level: Number(d.level ?? 1),
          xp: Number(d.xp ?? 0),
          role: d.role === 'admin' ? 'admin' : 'player',
          emailVerified: liveVerified,
          achievements: parsedAchievements,
        });
        setNeedsProfileSetup(false);
      },
      (err) => logSnapshotError(err, OperationType.GET, userPath),
    );
    return () => unsub();
  }, [authReady, authUser]);

  // 2b. Auto-refresh emailVerified when returning to the tab after clicking the verification link
  useEffect(() => {
    if (!authReady || !authUser || !profile || profile.emailVerified) return;
    const pollVerify = async () => {
      const cur = auth.currentUser;
      if (!cur || cur.emailVerified) return;
      const now = Date.now();
      if (now - lastVerifyPollAtRef.current < 8000) return;
      lastVerifyPollAtRef.current = now;
      try {
        await cur.reload();
        if (cur.emailVerified) {
          setProfile((prev) => (prev ? { ...prev, emailVerified: true } : prev));
        }
      } catch {
        // ignore transient network errors
      }
    };
    const onVis = () => {
      if (document.visibilityState === 'visible') void pollVerify();
    };
    const onFocus = () => void pollVerify();
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', onFocus);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('focus', onFocus);
    };
  }, [authReady, authUser, Boolean(profile), Boolean(profile?.emailVerified)]);

  // 2c. Non-destructive legacy nickname reservation backfill for existing accounts on sign-in
  useEffect(() => {
    if (!authReady || !authUser || !profile) return;
    const check = validateNickname(profile.name);
    if (!check.ok) return;
    const stamp = `${authUser.uid}:${check.key}`;
    if (claimedLegacyNickForUidRef.current === stamp) return;
    claimedLegacyNickForUidRef.current = stamp;
    void (async () => {
      try {
        const claimRef = doc(db, 'usernames', check.key);
        const claimSnap = await getDoc(claimRef);
        if (!claimSnap.exists()) {
          await setDoc(claimRef, {
            key: check.key,
            uid: authUser.uid,
            createdAt: serverTimestamp(),
          });
        }
        if (!profile.nicknameKey && (!claimSnap.exists() || claimSnap.data().uid === authUser.uid)) {
          await updateDoc(doc(db, 'users', authUser.uid), {
            nicknameKey: check.key,
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }
      } catch {
        // ignore if already owned or offline
      }
    })();
  }, [authReady, authUser, profile?.id, profile?.name, profile?.nicknameKey]);

  // 3. Online Presence Heartbeat (every 5s + lifecycle events)
  useEffect(() => {
    if (!authReady || !authUser || !profile) return;
    const pubRef = doc(db, 'publicPlayers', authUser.uid);
    const pushOnline = (online: boolean) => {
      updateDoc(pubRef, {
        online,
        lastSeenAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    };
    pushOnline(true);
    const heartbeat = window.setInterval(() => {
      if (typeof navigator === 'undefined' || navigator.onLine) {
        pushOnline(true);
      }
    }, 5000);
    const onVisChange = () => {
      if (document.visibilityState === 'visible') {
        pushOnline(true);
      }
    };
    const onUnload = () => pushOnline(false);
    document.addEventListener('visibilitychange', onVisChange);
    window.addEventListener('beforeunload', onUnload);
    window.addEventListener('pagehide', onUnload);
    return () => {
      window.clearInterval(heartbeat);
      document.removeEventListener('visibilitychange', onVisChange);
      window.removeEventListener('beforeunload', onUnload);
      window.removeEventListener('pagehide', onUnload);
      pushOnline(false);
    };
  }, [authReady, authUser, Boolean(profile)]);

  // 4. Core Global Collections (publicPlayers, teams, captainTeams, myMemberships, cityChat, cityMeta, incomingInvites)
  useEffect(() => {
    if (!authReady || !authUser || !profile) return;

    const unsubPlayers = onSnapshot(
      collection(db, 'publicPlayers'),
      (snap) => {
        const seenMap: Record<string, number> = {};
        const list: PublicPlayer[] = snap.docs.map((d) => {
          const v = d.data();
          const uid = String(v.uid || d.id);
          const seenMs = v.lastSeenAt
            ? tsToMs(v.lastSeenAt)
            : v.updatedAt
              ? tsToMs(v.updatedAt)
              : 0;
          seenMap[uid] = seenMs;
          return {
            uid,
            displayName: String(v.displayName || 'Игрок'),
            avatarId: String(v.avatarId || 'architect'),
            color: String(v.color || '#7548E8'),
            points: Number(v.points ?? 100),
            level: typeof v.level === 'number' ? v.level : undefined,
            teamId: v.teamId ? String(v.teamId) : null,
            online: Boolean(v.online),
          };
        });
        setPlayerLastSeenMs(seenMap);
        setPublicPlayers(list);
      },
      (err) => logSnapshotError(err, OperationType.LIST, 'publicPlayers'),
    );

    const unsubTeams = onSnapshot(
      query(collection(db, 'teams'), orderBy('createdAt', 'desc'), limit(60)),
      (snap) => {
        const list = snap.docs.map((d) => parseTeamDoc(d.id, d.data() as Record<string, unknown>));
        setQueryTeams(list);
        setRawTeamsLoaded(true);
      },
      (err) => logSnapshotError(err, OperationType.LIST, 'teams'),
    );

    const unsubCaptainTeams = onSnapshot(
      query(collection(db, 'teams'), where('captainId', '==', authUser.uid)),
      (snap) => {
        const map: Record<string, RawTeamData> = {};
        for (const d of snap.docs) {
          const parsed = parseTeamDoc(d.id, d.data() as Record<string, unknown>);
          map[parsed.id] = parsed;
        }
        setCaptainTeamsById(map);
      },
      (err) => logSnapshotError(err, OperationType.LIST, 'teams'),
    );

    const unsubMyMemberships = onSnapshot(
      query(collectionGroup(db, 'members'), where('uid', '==', authUser.uid)),
      (snap) => {
        const ids = Array.from(
          new Set(
            snap.docs
              .map((d) => String(d.data().teamId || d.ref.parent.parent?.id || ''))
              .filter(Boolean),
          ),
        );
        setMyMemberTeamIds(ids);
      },
      (err) => {
        const code = (err as { code?: string })?.code ?? '';
        // Fallback if collectionGroup single-field index is not provisioned yet
        if (code === 'failed-precondition' || code === 'permission-denied') {
          return;
        }
        logSnapshotError(err, OperationType.LIST, 'members');
      },
    );

    const unsubCityChat = onSnapshot(
      query(collection(db, 'cityChat'), orderBy('createdAt', 'asc'), limit(80)),
      (snap) => {
        const msgs: ChatMessage[] = snap.docs.map((d) => {
          const v = d.data();
          return {
            id: String(v.id || d.id),
            channel: 'city',
            playerId: String(v.playerId || ''),
            playerName: String(v.playerName || 'Игрок'),
            playerColor: String(v.playerColor || '#7548E8'),
            avatarId: String(v.avatarId || 'architect'),
            text: String(v.text || ''),
            timestamp: tsToMs(v.createdAt),
            kind: v.kind ?? 'chat',
          };
        });
        setCityChat(msgs);
      },
      (err) => logSnapshotError(err, OperationType.LIST, 'cityChat'),
    );

    const unsubMeta = onSnapshot(
      doc(db, 'cityMeta', 'global'),
      (snap) => {
        if (snap.exists()) {
          const val = Number(snap.data().targetHouses);
          if ([10, 30, 60, 100].includes(val)) setTargetHouses(val);
        }
      },
      (err) => logSnapshotError(err, OperationType.GET, 'cityMeta/global'),
    );

    const unsubInvites = onSnapshot(
      query(
        collectionGroup(db, 'invites'),
        where('toUid', '==', authUser.uid),
        where('status', '==', 'pending'),
      ),
      (snap) => {
        const list: TeamInvite[] = snap.docs.map((d) => {
          const v = d.data();
          return {
            id: String(v.id || d.id),
            fromUid: String(v.fromUid || ''),
            fromName: String(v.fromName || ''),
            toUid: String(v.toUid || ''),
            toName: String(v.toName || ''),
            teamId: String(v.teamId || ''),
            teamName: String(v.teamName || ''),
            slingshotSlotId: String(v.slingshotSlotId || 'slot-north'),
            status: v.status ?? 'pending',
            createdAt: tsToMs(v.createdAt),
          };
        });
        setIncomingInvites(list);
      },
      (err) => {
        const code = (err as { code?: string })?.code ?? '';
        if (code === 'failed-precondition') return;
        logSnapshotError(err, OperationType.LIST, 'invites');
      },
    );

    return () => {
      unsubPlayers();
      unsubTeams();
      unsubCaptainTeams();
      unsubMyMemberships();
      unsubCityChat();
      unsubMeta();
      unsubInvites();
    };
  }, [authReady, authUser, Boolean(profile)]);

  const myPubTeamId = useMemo(
    () => (authUser ? publicPlayers.find((p) => p.uid === authUser.uid)?.teamId ?? null : null),
    [publicPlayers, authUser],
  );

  // 4b. Direct doc listeners for any user/active teams outside the recent 60 window
  const queryTeamIdsKey = useMemo(() => queryTeams.map((t) => t.id).join('|'), [queryTeams]);
  const extraTargetsKey = useMemo(() => {
    const known = new Set<string>([
      ...queryTeams.map((t) => t.id),
      ...Object.keys(captainTeamsById),
    ]);
    const candidates = Array.from(
      new Set([activeTeamId, myPubTeamId, ...myMemberTeamIds].filter((id): id is string => Boolean(id))),
    );
    return candidates.filter((id) => !known.has(id)).sort().join('|');
  }, [queryTeamIdsKey, captainTeamsById, activeTeamId, myPubTeamId, myMemberTeamIds]);

  useEffect(() => {
    if (!authReady || !authUser || !profile) return;
    const ids = extraTargetsKey ? extraTargetsKey.split('|').filter(Boolean) : [];
    if (ids.length === 0) return;

    const unsubs: (() => void)[] = [];
    for (const tid of ids) {
      unsubs.push(
        onSnapshot(
          doc(db, 'teams', tid),
          (snap) => {
            if (!snap.exists()) {
              setExtraTeamsById((prev) => {
                if (!(tid in prev)) return prev;
                const next = { ...prev };
                delete next[tid];
                return next;
              });
              return;
            }
            const parsed = parseTeamDoc(snap.id, snap.data() as Record<string, unknown>);
            setExtraTeamsById((prev) => ({ ...prev, [tid]: parsed }));
          },
          () => {
            // Ignore missing/deleted team listener errors cleanly
          },
        ),
      );
    }
    return () => unsubs.forEach((fn) => fn());
  }, [authReady, authUser, Boolean(profile), extraTargetsKey]);

  const rawTeams = useMemo(() => {
    const merged = new Map<string, RawTeamData>();
    for (const t of queryTeams) merged.set(t.id, t);
    for (const t of Object.values(captainTeamsById)) merged.set(t.id, t);
    for (const t of Object.values(extraTeamsById)) merged.set(t.id, t);
    return Array.from(merged.values()).sort((a, b) => a.createdAt - b.createdAt);
  }, [queryTeams, captainTeamsById, extraTeamsById]);

  const prioritizedTeamIds = useMemo(() => {
    const priorityIds = new Set<string>();
    if (activeTeamId) priorityIds.add(activeTeamId);
    if (myPubTeamId) priorityIds.add(myPubTeamId);
    for (const tid of myMemberTeamIds) priorityIds.add(tid);
    const ordered = [
      ...rawTeams.filter((t) => priorityIds.has(t.id)),
      ...rawTeams.filter((t) => !priorityIds.has(t.id)),
    ].slice(0, 60);
    return ordered.map((t) => t.id);
  }, [rawTeams, activeTeamId, myPubTeamId, myMemberTeamIds]);

  // 5. Subscribe to members, blocks, customBlueprints & joinRequests for visible teams
  const teamIdsKey = rawTeams.map((t) => `${t.id}:${t.captainId}`).join('|');
  useEffect(() => {
    if (!authReady || !authUser || !profile || rawTeams.length === 0) return;
    const unsubs: (() => void)[] = [];

    const prioritySet = new Set(prioritizedTeamIds);
    const prioritizedTeams = rawTeams.filter((t) => prioritySet.has(t.id));

    for (const t of prioritizedTeams) {
      const mPath = `teams/${t.id}/members`;
      unsubs.push(
        onSnapshot(
          collection(db, 'teams', t.id, 'members'),
          (snap) => {
            const list: TeamMember[] = snap.docs.map((d) => {
              const v = d.data();
              return {
                id: String(v.uid || d.id),
                name: String(v.name || 'Участник'),
                avatarId: String(v.avatarId || 'architect'),
                color: String(v.color || '#7548E8'),
                role: v.role ?? 'member',
                slingshotSlotId: String(v.slingshotSlotId || 'slot-south'),
                score: Number(v.score ?? 0),
                blocksLaunched: Number(v.blocksLaunched ?? 0),
                blocksOnPlot: Number(v.blocksOnPlot ?? 0),
                accuracyHits: Number(v.accuracyHits ?? 0),
                online: v.uid === authUser.uid,
              };
            });
            setMembersByTeam((prev) => ({ ...prev, [t.id]: list }));
          },
          (err) => logSnapshotError(err, OperationType.LIST, mPath),
        ),
      );

      const bPath = `teams/${t.id}/blocks`;
      unsubs.push(
        onSnapshot(
          collection(db, 'teams', t.id, 'blocks'),
          { includeMetadataChanges: true },
          (snap) => {
            const fromCache = snap.metadata.fromCache;
            setBlocksFromCacheByTeam((prev) =>
              prev[t.id] === fromCache ? prev : { ...prev, [t.id]: fromCache },
            );
            if (!fromCache) {
              setSyncErrorActive(false);
              setLastSyncedAtMs(Date.now());
            }

            const serverList: PlacedBlock3D[] = snap.docs
              .map((d) => {
                const v = d.data();
                const rawScale = Array.isArray(v.scale) && v.scale.length === 3
                  ? ([Number(v.scale[0]) || 1, Number(v.scale[1]) || 1, Number(v.scale[2]) || 1] as [number, number, number])
                  : undefined;
                const rawVel = Array.isArray(v.velocity) && v.velocity.length === 3
                  ? ([Number(v.velocity[0]) || 0, Number(v.velocity[1]) || 0, Number(v.velocity[2]) || 0] as [number, number, number])
                  : undefined;
                const settled = Boolean(v.settled);
                const onPlot = Boolean(v.onPlot);
                const rawStatus = v.status;
                const status: BlockSyncStatus =
                  rawStatus === 'flying' ||
                  rawStatus === 'settling' ||
                  rawStatus === 'locked' ||
                  rawStatus === 'deleted'
                    ? rawStatus
                    : settled && onPlot
                      ? 'locked'
                      : settled
                        ? 'settling'
                        : 'flying';
                return {
                  id: String(v.id || d.id),
                  teamId: t.id,
                  projectId: v.projectId ? String(v.projectId) : null,
                  actionId: v.actionId ? String(v.actionId) : undefined,
                  launchSeq: typeof v.launchSeq === 'number' ? v.launchSeq : undefined,
                  shapeId: v.shapeId,
                  materialId: v.materialId,
                  position: v.position as [number, number, number],
                  quaternion: v.quaternion as [number, number, number, number],
                  ...(rawScale ? { scale: rawScale } : {}),
                  ...(rawVel ? { velocity: rawVel } : {}),
                  ownerId: String(v.ownerId || ''),
                  ownerName: String(v.ownerName || 'Игрок'),
                  ownerColor: String(v.ownerColor || '#7548E8'),
                  settled,
                  onPlot,
                  status,
                  isFoundation: Boolean(v.isFoundation),
                  magnetLinks: Array.isArray(v.magnetLinks) ? v.magnetLinks.map(String) : [],
                  blueprintSlotId: v.blueprintSlotId ? String(v.blueprintSlotId) : null,
                  accuracyBonus: Number(v.accuracyBonus ?? 0),
                  createdAt: tsToMs(v.createdAt),
                };
              })
              .filter((b) => b.status !== 'deleted');

            // Reconcile pending optimistic local launches once server echoes them or if expired (>15s unconfirmed)
            const nowMs = Date.now();
            const serverIds = new Set(serverList.map((b) => b.id));
            for (const id of Object.keys(localLaunchedBlocksRef.current)) {
              const pending = localLaunchedBlocksRef.current[id];
              if (pending && pending.teamId === t.id) {
                if (serverIds.has(id) || (!fromCache && nowMs - pending.createdAt > 15000)) {
                  delete localLaunchedBlocksRef.current[id];
                }
              }
            }
            const pendingLocal = Object.values(localLaunchedBlocksRef.current).filter(
              (b) => b.teamId === t.id && !serverIds.has(b.id),
            );
            const list = pendingLocal.length > 0 ? [...serverList, ...pendingLocal] : serverList;

            // Detect fresh remote launches & removals ONLY after initial hydration (never replay old launches on re-entry!)
            const prevIds = prevBlockIdsRef.current[t.id];
            const nextIds = new Set(list.map((b) => b.id));
            if (prevIds) {
              for (const blk of list) {
                const withinSkewWindow = blk.createdAt === 0 || nowMs - blk.createdAt < 30000;
                if (
                  !prevIds.has(blk.id) &&
                  blk.ownerId !== authUser.uid &&
                  !blk.settled &&
                  blk.status === 'flying' &&
                  withinSkewWindow
                ) {
                  cbRef.current.onBlockLaunched?.(t.id, blk);
                }
              }
              for (const oldId of prevIds) {
                if (!nextIds.has(oldId)) {
                  cbRef.current.onBlockReclaimed?.(t.id, oldId);
                }
              }
            }
            prevBlockIdsRef.current[t.id] = nextIds;

            setBlocksByTeam((prev) => ({ ...prev, [t.id]: list }));
            setBlocksHydratedByTeam((prev) => (prev[t.id] ? prev : { ...prev, [t.id]: true }));
            cbRef.current.onTeamBlocksSynced?.(t.id, list);
          },
          (err) => {
            setSyncErrorActive(true);
            logSnapshotError(err, OperationType.LIST, bPath);
            setBlocksHydratedByTeam((prev) => (prev[t.id] ? prev : { ...prev, [t.id]: true }));
          },
        ),
      );

      // Custom blueprints subcollection
      const cbPath = `teams/${t.id}/customBlueprints`;
      unsubs.push(
        onSnapshot(
          query(collection(db, 'teams', t.id, 'customBlueprints'), orderBy('updatedAt', 'desc')),
          (snap) => {
            const list: CustomBlueprint[] = snap.docs.map((d) => {
              const v = d.data();
              const slots = Array.isArray(v.slots)
                ? (v.slots as Array<Partial<BlueprintSlot> & { rotationY?: number }>).map(
                    (s, idx) => ({
                      id: String(s.id || `slot-${idx + 1}`),
                      stage: Math.max(1, Math.min(4, Math.round(Number(s.stage ?? 1)))),
                      label: String(s.label || `Элемент ${idx + 1}`),
                      shapeId: (s.shapeId ?? 'cube') as BlueprintSlot['shapeId'],
                      materialId: (s.materialId ?? 'brick') as BlueprintSlot['materialId'],
                      position: (Array.isArray(s.position) && s.position.length === 3
                        ? [Number(s.position[0]), Number(s.position[1]), Number(s.position[2])]
                        : [0, 0.5, 0]) as [number, number, number],
                      yawDeg: Number(s.yawDeg ?? s.rotationY ?? 0),
                      ...(Array.isArray(s.scale) && s.scale.length === 3
                        ? {
                            scale: [
                              Number(s.scale[0]),
                              Number(s.scale[1]),
                              Number(s.scale[2]),
                            ] as [number, number, number],
                          }
                        : {}),
                      isFoundation: Boolean(s.isFoundation ?? Number(s.stage ?? 1) === 1),
                      points: Number(s.points ?? 20),
                    }),
                  )
                : [];
              const floorsNum = Math.max(1, Math.min(5, Number(v.floors ?? 1)));
              return {
                id: String(v.id || d.id),
                teamId: t.id,
                name: String(v.name || 'Свой проект'),
                description: String(
                  v.description || v.subtitle || `Авторский чертёж команды (${v.footprint || '4×4 м'})`,
                ),
                difficulty: String(v.difficulty || `${floorsNum} эт. · ${slots.length} эл.`),
                floors: floorsNum,
                footprint: String(v.footprint || '4×4 м'),
                createdBy: String(v.createdBy || ''),
                createdByName: String(v.createdByName || 'Строитель'),
                updatedAt: tsToMs(v.updatedAt),
                slots,
              };
            });
            setCustomBlueprintsByTeam((prev) => ({ ...prev, [t.id]: list }));
          },
          (err) => logSnapshotError(err, OperationType.LIST, cbPath),
        ),
      );

      // JoinRequests query strictly complies with firestore.rules (captain sees all for their team; others see only their own)
      const jrPath = `teams/${t.id}/joinRequests`;
      const jrQuery =
        t.captainId === authUser.uid
          ? query(collection(db, 'teams', t.id, 'joinRequests'), where('captainId', '==', authUser.uid))
          : query(collection(db, 'teams', t.id, 'joinRequests'), where('playerId', '==', authUser.uid));

      unsubs.push(
        onSnapshot(
          jrQuery,
          (snap) => {
            const reqs: JoinRequest[] = snap.docs.map((d) => {
              const v = d.data();
              return {
                playerId: String(v.playerId || d.id),
                teamId: t.id,
                captainId: String(v.captainId || t.captainId),
                playerName: String(v.playerName || 'Игрок'),
                avatarId: String(v.avatarId || 'architect'),
                color: String(v.color || '#7548E8'),
                timestamp: tsToMs(v.createdAt),
              };
            });
            setRequestsByTeam((prev) => ({ ...prev, [t.id]: reqs }));
          },
          (err) => logSnapshotError(err, OperationType.LIST, jrPath),
        ),
      );
    }

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [authReady, authUser, Boolean(profile), teamIdsKey, activeTeamId, myPubTeamId, myMemberTeamIds.join('|')]);

  // 6. Active Team ScoreLogs, Live 3D Presence & TeamChat
  const myTeamIdFromMembers = useMemo(() => {
    if (!authUser) return null;
    for (const [tid, mems] of Object.entries(membersByTeam)) {
      if (mems.some((m) => m.id === authUser.uid)) return tid;
    }
    return myMemberTeamIds[0] ?? null;
  }, [membersByTeam, authUser, myMemberTeamIds]);

  const subscribedTeamId = activeTeamId ?? myTeamIdFromMembers;
  const isMemberOfSubscribedTeam = useMemo(() => {
    if (!authUser || !subscribedTeamId) return false;
    return (membersByTeam[subscribedTeamId] ?? []).some((m) => m.id === authUser.uid);
  }, [authUser, subscribedTeamId, membersByTeam]);

  useEffect(() => {
    if (!authReady || !authUser || !profile || !subscribedTeamId) return;

    const logsPath = `teams/${subscribedTeamId}/scoreLogs`;
    const unsubLogs = onSnapshot(
      query(collection(db, 'teams', subscribedTeamId, 'scoreLogs'), orderBy('createdAt', 'desc'), limit(50)),
      (snap) => {
        const list: ScoreLogEntry[] = snap.docs.map((d) => {
          const v = d.data();
          return {
            id: String(v.id || d.id),
            teamId: subscribedTeamId,
            playerId: String(v.playerId || ''),
            playerName: String(v.playerName || 'Игрок'),
            delta: Number(v.delta ?? 0),
            reason: String(v.reason || ''),
            category: v.category ?? 'launch',
            createdAt: tsToMs(v.createdAt),
          };
        });
        setScoreLogsByTeam((prev) => ({ ...prev, [subscribedTeamId]: list }));
      },
      (err) => logSnapshotError(err, OperationType.LIST, logsPath),
    );

    const presencePath = `teams/${subscribedTeamId}/presence`;
    const unsubPresence = onSnapshot(
      collection(db, 'teams', subscribedTeamId, 'presence'),
      (snap) => {
        const recvNow = Date.now();
        const isInitialSnap = !Object.prototype.hasOwnProperty.call(
          presenceRecvRef.current,
          `__init:${subscribedTeamId}`,
        );
        presenceRecvRef.current[`__init:${subscribedTeamId}`] = { sig: '1', recvAt: recvNow };
        if (!snap.metadata.fromCache) {
          setSyncErrorActive(false);
          setLastSyncedAtMs(recvNow);
        }
        const list: TeamPlayerPresence[] = snap.docs.map((d) => {
          const v = d.data();
          const uid = String(v.uid || d.id);
          const posArr = Array.isArray(v.position) && v.position.length === 3
            ? ([Number(v.position[0]) || 0, Number(v.position[1]) || 0, Number(v.position[2]) || 0] as [number, number, number])
            : ([0, 0, 0] as [number, number, number]);
          const seq = Number(v.seq ?? 0);
          const lastSeenAt = v.lastSeenAt ? tsToMs(v.lastSeenAt) : (v.updatedAt ? tsToMs(v.updatedAt) : 0);
          const statusVal = (v.status === 'in_game' || v.status === 'connecting' || v.status === 'offline'
            ? v.status
            : 'connecting') as PresenceStatus;
          // Track local arrival time whenever a teammate's presence advances (immune to device clock skew)
          const rKey = `${subscribedTeamId}:${uid}`;
          const sig = `${seq}:${lastSeenAt}:${statusVal}:${posArr[0].toFixed(2)},${posArr[2].toFixed(2)}:${v.aiming ? 1 : 0}`;
          const prevRec = presenceRecvRef.current[rKey];
          if (!isInitialSnap && (!prevRec || prevRec.sig !== sig) && statusVal !== 'offline') {
            presenceRecvRef.current[rKey] = { sig, recvAt: recvNow };
          } else if (isInitialSnap && !prevRec) {
            presenceRecvRef.current[rKey] = { sig, recvAt: 0 };
          }
          return {
            uid,
            teamId: subscribedTeamId,
            displayName: String(v.displayName || 'Участник'),
            avatarId: String(v.avatarId || 'architect'),
            color: String(v.color || '#7548E8'),
            role: v.role === 'captain' || v.role === 'helper' ? v.role : 'member',
            slingshotSlotId: String(v.slingshotSlotId || 'slot-south'),
            status: statusVal,
            position: posArr,
            lookYaw: Number(v.lookYaw ?? 0),
            aiming: Boolean(v.aiming),
            pullRatio: Number(v.pullRatio ?? 0),
            aimYawDeg: Number(v.aimYawDeg ?? 0),
            aimPitchDeg: Number(v.aimPitchDeg ?? 0),
            heldShapeId: v.heldShapeId ? (String(v.heldShapeId) as MaterialStockKey) : null,
            heldMaterialId: v.heldMaterialId ? (String(v.heldMaterialId) as MaterialId) : null,
            lastAction: v.lastAction ? String(v.lastAction) : null,
            seq,
            lastSeenAt,
          };
        });
        setPresenceByTeam((prev) => ({ ...prev, [subscribedTeamId]: list }));
      },
      (err) => {
        setSyncErrorActive(true);
        logSnapshotError(err, OperationType.LIST, presencePath);
      },
    );

    let unsubChat: (() => void) | null = null;
    let unsubPurchases: (() => void) | null = null;
    if (isMemberOfSubscribedTeam) {
      const chatPath = `teams/${subscribedTeamId}/chat`;
      unsubChat = onSnapshot(
        query(
          collection(db, 'teams', subscribedTeamId, 'chat'),
          orderBy('createdAt', 'asc'),
          limit(80),
        ),
        (snap) => {
          const msgs: ChatMessage[] = snap.docs.map((d) => {
            const v = d.data();
            return {
              id: String(v.id || d.id),
              channel: 'team',
              teamId: subscribedTeamId,
              playerId: String(v.playerId || ''),
              playerName: String(v.playerName || 'Игрок'),
              playerColor: String(v.playerColor || '#7548E8'),
              avatarId: String(v.avatarId || 'architect'),
              text: String(v.text || ''),
              timestamp: tsToMs(v.createdAt),
              kind: v.kind ?? 'chat',
            };
          });
          setTeamChats((prev) => ({ ...prev, [subscribedTeamId]: msgs }));
        },
        (err) => logSnapshotError(err, OperationType.LIST, chatPath),
      );

      const purchasesPath = `teams/${subscribedTeamId}/purchases`;
      unsubPurchases = onSnapshot(
        query(collection(db, 'teams', subscribedTeamId, 'purchases'), orderBy('createdAt', 'desc'), limit(60)),
        (snap) => {
          const list: TeamPurchase[] = snap.docs.map((d) => {
            const v = d.data();
            return {
              id: String(v.id || d.id),
              teamId: subscribedTeamId,
              buyerUid: String(v.buyerUid || ''),
              buyerName: String(v.buyerName || 'Игрок'),
              itemKey: String(v.itemKey || 'brick_block') as MaterialStockKey,
              itemName: String(v.itemName || 'Материал'),
              quantity: Number(v.quantity ?? 1),
              packSize: Number(v.packSize ?? 1),
              totalUnits: Number(v.totalUnits ?? 1),
              unitPrice: Number(v.unitPrice ?? 0),
              totalCost: Number(v.totalCost ?? 0),
              balanceType: v.balanceType === 'personal' ? 'personal' : 'team',
              createdAt: tsToMs(v.createdAt),
            };
          });
          setPurchasesByTeam((prev) => ({ ...prev, [subscribedTeamId]: list }));
        },
        (err) => logSnapshotError(err, OperationType.LIST, purchasesPath),
      );
    }

    return () => {
      unsubLogs();
      unsubPresence();
      unsubChat?.();
      unsubPurchases?.();
    };
  }, [authReady, authUser, Boolean(profile), subscribedTeamId, isMemberOfSubscribedTeam]);

  const teamsHydrated = useMemo(() => {
    if (!authReady || !authUser || !profile) return false;
    if (!rawTeamsLoaded) return false;
    if (prioritizedTeamIds.length === 0) return true;
    return prioritizedTeamIds.every((id) => Array.isArray(membersByTeam[id]));
  }, [authReady, authUser, Boolean(profile), rawTeamsLoaded, prioritizedTeamIds, membersByTeam]);

  // Keep publicPlayers/{uid}.teamId in sync with authoritative members subcollection
  useEffect(() => {
    if (!authUser || !profile || !teamsHydrated) return;
    if (myTeamIdFromMembers !== myPubTeamId) {
      updateDoc(doc(db, 'publicPlayers', authUser.uid), {
        teamId: myTeamIdFromMembers,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
  }, [authUser, Boolean(profile), teamsHydrated, myTeamIdFromMembers, myPubTeamId]);

  // Verify existing team membership from live state + Firestore directly before ever creating a new plot
  const resolveExistingTeamId = useCallback(async (): Promise<string | null> => {
    if (myTeamIdFromMembers) return myTeamIdFromMembers;
    const uid = authUser?.uid;
    if (!uid) return null;

    if (myMemberTeamIds.length > 0) return myMemberTeamIds[0];

    // Check publicPlayers cache
    const cachedPubTeamId = publicPlayers.find((p) => p.uid === uid)?.teamId ?? null;
    if (cachedPubTeamId) {
      const mSnap = await getDoc(doc(db, 'teams', cachedPubTeamId, 'members', uid)).catch(() => null);
      if (mSnap?.exists()) return cachedPubTeamId;
    }

    try {
      // 1. Direct query where user is captain
      const capSnap = await getDocs(query(collection(db, 'teams'), where('captainId', '==', uid))).catch(() => null);
      if (capSnap && capSnap.docs.length > 0) {
        const tid = capSnap.docs[0].id;
        updateDoc(doc(db, 'publicPlayers', uid), { teamId: tid, updatedAt: serverTimestamp() }).catch(() => {});
        return tid;
      }

      // 2. CollectionGroup lookup across all teams/{tid}/members
      const cgSnap = await getDocs(
        query(collectionGroup(db, 'members'), where('uid', '==', uid), limit(1)),
      ).catch(() => null);
      if (cgSnap && cgSnap.docs.length > 0) {
        const d = cgSnap.docs[0];
        const tid = String(d.data()?.teamId || d.ref.parent.parent?.id || '');
        if (tid) {
          updateDoc(doc(db, 'publicPlayers', uid), { teamId: tid, updatedAt: serverTimestamp() }).catch(() => {});
          return tid;
        }
      }

      // 3. Check publicPlayers Firestore doc directly
      const pubSnap = await getDoc(doc(db, 'publicPlayers', uid));
      const pubTeamId = pubSnap.exists() ? (pubSnap.data()?.teamId as string | null) : null;
      if (pubTeamId) {
        const mSnap = await getDoc(doc(db, 'teams', pubTeamId, 'members', uid)).catch(() => null);
        if (mSnap?.exists()) return pubTeamId;
      }

      // 4. Fallback bounded scan of recent teams
      const teamsSnap = await getDocs(query(collection(db, 'teams'), orderBy('createdAt', 'desc'), limit(60)));
      const candidates = teamsSnap.docs;
      const captainMatch = candidates.find((d) => d.data()?.captainId === uid);
      if (captainMatch) return captainMatch.id;

      const checks = await Promise.all(
        candidates.map(async (d) => {
          const mSnap = await getDoc(doc(db, 'teams', d.id, 'members', uid)).catch(() => null);
          return mSnap?.exists() ? d.id : null;
        }),
      );
      const foundId = checks.find((id): id is string => Boolean(id)) ?? null;
      if (foundId) {
        updateDoc(doc(db, 'publicPlayers', uid), { teamId: foundId, updatedAt: serverTimestamp() }).catch(() => {});
      }
      return foundId;
    } catch {
      return myTeamIdFromMembers ?? null;
    }
  }, [myTeamIdFromMembers, myMemberTeamIds, authUser, publicPlayers]);

  // Combine CityState seamlessly with presence freshness & server-derived online indicators
  const city: CityState = useMemo(() => {
    const pubOnlineMap = new Map(publicPlayers.map((p) => [p.uid, p.online]));
    const now = presenceTickMs;
    const adjustedPlayers = publicPlayers.map((p) => {
      const seen = playerLastSeenMs[p.uid] ?? 0;
      const freshOnline =
        p.uid === authUser?.uid
          ? connectionState === 'connected'
          : Boolean(p.online) && (seen === 0 || now - seen < 35000);
      return { ...p, online: freshOnline };
    });

    const teams: TeamData[] = rawTeams
      .filter((t) => {
        if (t.id.startsWith('team-verify-')) return false;
        const membersHydrated = Object.prototype.hasOwnProperty.call(membersByTeam, t.id);
        const rawMembers = membersByTeam[t.id] ?? [];
        const blocks = blocksByTeam[t.id] ?? [];
        const hasRealHouse = t.completedHouse || blocks.some((b) => b.onPlot);
        if (
          membersHydrated &&
          rawMembers.length === 0 &&
          !hasRealHouse &&
          t.id !== activeTeamId
        ) {
          return false;
        }
        return true;
      })
      .map((t) => {
      const teamPresenceRaw = presenceByTeam[t.id] ?? [];
      const teamPresence: TeamPlayerPresence[] = teamPresenceRaw.map((pr) => {
        const ageByServerTs = pr.lastSeenAt > 0 ? Math.max(0, now - pr.lastSeenAt) : 0;
        const recvRec = presenceRecvRef.current[`${t.id}:${pr.uid}`];
        const ageByLocalRecv = recvRec && recvRec.recvAt > 0 ? Math.max(0, now - recvRec.recvAt) : Infinity;
        const ageMs = ageByLocalRecv < Infinity ? Math.min(ageByServerTs, ageByLocalRecv) : ageByServerTs;
        let status: PresenceStatus = pr.status;
        if (pr.uid === authUser?.uid) {
          status = connectionState === 'connected' ? 'in_game' : connectionState;
        } else if (status !== 'offline') {
          if (ageMs > 55000) status = 'offline';
          else if (ageMs > 22000) status = 'connecting';
        }
        return { ...pr, status };
      });
      const presenceMap = new Map(teamPresence.map((pr) => [pr.uid, pr]));

      const members = (membersByTeam[t.id] ?? []).map((m) => {
        const pr = presenceMap.get(m.id);
        const pubSeen = playerLastSeenMs[m.id] ?? 0;
        const pubOnline = pubOnlineMap.get(m.id);
        const isFresh =
          pr != null
            ? pr.status !== 'offline'
            : Boolean(pubOnline) && (pubSeen === 0 || now - pubSeen < 35000);
        return {
          ...m,
          online: m.id === authUser?.uid ? connectionState === 'connected' : isFresh,
        };
      });

      const captainMember = members.find((m) => m.id === t.captainId) ?? members[0];
      return {
        ...t,
        creatorName: t.creatorName || captainMember?.name || 'Строитель',
        claimedMilestones: t.claimedMilestones ?? [],
        purchases: purchasesByTeam[t.id] ?? [],
        members,
        presence: teamPresence,
        joinRequests: requestsByTeam[t.id] ?? [],
        blocks: blocksByTeam[t.id] ?? [],
        scoreLogs: scoreLogsByTeam[t.id] ?? [],
        customBlueprints: customBlueprintsByTeam[t.id] ?? [],
      };
    });

    const nextCity: CityState = {
      teams,
      targetHouses,
      cityChat,
      teamChats,
      onlinePlayers: adjustedPlayers,
    };
    cityRef.current = nextCity;
    return nextCity;
  }, [
    rawTeams,
    membersByTeam,
    presenceByTeam,
    requestsByTeam,
    blocksByTeam,
    scoreLogsByTeam,
    purchasesByTeam,
    customBlueprintsByTeam,
    targetHouses,
    cityChat,
    teamChats,
    publicPlayers,
    playerLastSeenMs,
    presenceTickMs,
    authUser,
    connectionState,
  ]);

  // Persist newly unlocked personal achievements into /users/{uid}.achievements
  useEffect(() => {
    if (!authReady || !authUser || !profile || !rawTeamsLoaded) return;
    const { unlockedIds } = computePlayerStatsAndAchievements(profile, city.teams);
    const savedSet = new Set(profile.achievements ?? []);
    const hasNew = unlockedIds.some((id) => !savedSet.has(id));
    if (!hasNew) return;
    const nextKey = `${authUser.uid}:${unlockedIds.join(',')}`;
    if (lastSyncedAchievementsKeyRef.current === nextKey) return;
    lastSyncedAchievementsKeyRef.current = nextKey;
    void updateDoc(doc(db, 'users', authUser.uid), {
      achievements: unlockedIds,
      updatedAt: serverTimestamp(),
    }).catch(() => {});
  }, [authReady, authUser, profile, city.teams, rawTeamsLoaded]);

  // --- AUTH ACTIONS ---
  const isNicknameUsedByLegacyPlayer = async (
    nickKey: string,
    selfUid?: string | null,
  ): Promise<boolean> => {
    if (!auth.currentUser) return false;
    try {
      const snap = await getDocs(collection(db, 'publicPlayers'));
      for (const d of snap.docs) {
        const uid = String(d.data().uid || d.id);
        if (selfUid && uid === selfUid) continue;
        const name = String(d.data().displayName || '');
        if (name && toNicknameKey(name) === nickKey) {
          return true;
        }
      }
    } catch {
      // Fallback to local state when offline
      for (const p of publicPlayers) {
        if (selfUid && p.uid === selfUid) continue;
        if (toNicknameKey(p.displayName) === nickKey) return true;
      }
    }
    return false;
  };

  const checkNicknameAvailability = useCallback(
    async (rawName: string): Promise<{ available: boolean; reason?: string }> => {
      const check = validateNickname(rawName);
      if (!check.ok) {
        return { available: false, reason: check.error };
      }
      const selfUid = auth.currentUser?.uid ?? null;
      const curProfile = profileRef.current;
      if (curProfile && selfUid === curProfile.id && toNicknameKey(curProfile.name) === check.key) {
        return { available: true };
      }
      try {
        const claimSnap = await getDoc(doc(db, 'usernames', check.key));
        if (claimSnap.exists() && String(claimSnap.data().uid || '') !== selfUid) {
          return { available: false, reason: 'Этот никнейм уже занят другим игроком.' };
        }
      } catch {
        // Ignore transient network errors for live badge; final submit enforces transactionally
        return { available: true };
      }
      if (selfUid) {
        for (const p of publicPlayers) {
          if (p.uid !== selfUid && toNicknameKey(p.displayName) === check.key) {
            return { available: false, reason: 'Этот никнейм уже занят другим игроком.' };
          }
        }
      }
      return { available: true };
    },
    [publicPlayers],
  );

  const createAccountRecords = async (
    uid: string,
    params: {
      displayName: string;
      email: string;
      age: number;
      avatarId: string;
      color: string;
      emailVerified?: boolean;
    },
  ) => {
    const nickCheck = validateNickname(params.displayName);
    if (!nickCheck.ok) {
      throw new Error(nickCheck.error);
    }
    const finalName = nickCheck.value;
    const nickKey = nickCheck.key;

    const userRef = doc(db, 'users', uid);
    const pubRef = doc(db, 'publicPlayers', uid);
    const nickRef = doc(db, 'usernames', nickKey);

    // Protect nicknames of existing legacy accounts that have not yet signed in to backfill /usernames
    const usedByLegacy = await isNicknameUsedByLegacyPlayer(nickKey, uid);
    if (usedByLegacy) {
      throw new Error('Этот никнейм уже занят другим игроком. Выберите другой.');
    }

    const cleanEmail = sanitizeText(params.email, 120);
    const safeAge = Math.max(6, Math.min(120, Math.round(Number(params.age) || 18)));
    const safeAvatar = AVATARS.some((a) => a.id === params.avatarId) ? params.avatarId : 'architect';
    const safeColor = PLAYER_COLORS.includes(params.color) ? params.color : PLAYER_COLORS[0];
    const initialAchievements: PlayerAchievementId[] = params.emailVerified
      ? ['first_steps', 'verified_email']
      : ['first_steps'];

    try {
      return await runTransaction(db, async (tx) => {
        const [existingUserSnap, existingPubSnap, existingNickSnap] = await Promise.all([
          tx.get(userRef),
          tx.get(pubRef),
          tx.get(nickRef),
        ]);

        // Never recreate existing profile or re-grant the 100-point starter bonus on repeat sign-in
        if (existingUserSnap.exists()) {
          if (!existingPubSnap.exists()) {
            const d = existingUserSnap.data();
            tx.set(pubRef, {
              uid,
              displayName: String(d.displayName || 'Строитель'),
              avatarId: String(d.avatarId || 'architect'),
              color: String(d.color || '#7548E8'),
              points: Number(d.points ?? 100),
              level: Number(d.level ?? 1),
              teamId: null,
              online: true,
              lastSeenAt: serverTimestamp(),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          return false;
        }

        if (existingNickSnap.exists() && String(existingNickSnap.data().uid || '') !== uid) {
          throw new Error('NICKNAME_TAKEN');
        }

        if (!existingNickSnap.exists()) {
          tx.set(nickRef, {
            key: nickKey,
            uid,
            createdAt: serverTimestamp(),
          });
        }

        tx.set(userRef, {
          uid,
          displayName: finalName,
          nicknameKey: nickKey,
          email: cleanEmail.length >= 3 ? cleanEmail : `${uid}@stroyka.local`,
          age: safeAge,
          avatarId: safeAvatar,
          color: safeColor,
          points: 100,
          level: 1,
          xp: 0,
          achievements: initialAchievements,
          role: 'player',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        if (!existingPubSnap.exists()) {
          tx.set(pubRef, {
            uid,
            displayName: finalName,
            avatarId: safeAvatar,
            color: safeColor,
            points: 100,
            level: 1,
            teamId: null,
            online: true,
            lastSeenAt: serverTimestamp(),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        return true;
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'NICKNAME_TAKEN') {
        throw new Error('Этот никнейм уже занят другим игроком. Выберите другой.');
      }
      handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
    }
  };

  const registerWithEmail = useCallback(
    async (params: {
      displayName: string;
      email: string;
      age: number;
      password: string;
      avatarId: string;
      color: string;
    }): Promise<{ verificationSent: boolean }> => {
      setAuthBusy(true);
      setAuthError('');
      creatingProfileUidRef.current = 'pending';
      try {
        const nickCheck = validateNickname(params.displayName);
        if (!nickCheck.ok) {
          throw new Error(nickCheck.error);
        }
        const ageNum = Number(params.age);
        if (!Number.isFinite(ageNum) || ageNum < 6 || ageNum > 120) {
          throw new Error('Укажите возраст от 6 до 120 лет.');
        }
        const trimmedEmail = params.email.trim();
        if (!isValidEmailAddress(trimmedEmail)) {
          throw new Error('Укажите корректный Email (подойдёт любой почтовый сервис).');
        }
        if (params.password.length < 6) {
          throw new Error('Пароль должен содержать минимум 6 символов.');
        }

        // Fast pre-check against /usernames before creating Firebase Auth account
        const preClaim = await getDoc(doc(db, 'usernames', nickCheck.key)).catch(() => null);
        if (preClaim?.exists()) {
          throw new Error('Этот никнейм уже занят другим игроком. Выберите другой.');
        }

        const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, params.password);
        creatingProfileUidRef.current = cred.user.uid;

        try {
          await createAccountRecords(cred.user.uid, {
            displayName: nickCheck.value,
            email: cred.user.email || trimmedEmail,
            age: ageNum,
            avatarId: params.avatarId,
            color: params.color,
            emailVerified: cred.user.emailVerified,
          });
        } catch (profileErr) {
          // Roll back freshly created Auth user if nickname collided or DB write failed so no orphan account stays
          await deleteUser(cred.user).catch(() => signOut(auth).catch(() => {}));
          throw profileErr;
        }

        await updateAuthProfile(cred.user, { displayName: nickCheck.value }).catch(() => {});

        let verificationSent = false;
        try {
          await sendEmailVerification(cred.user);
          verificationSent = true;
        } catch {
          verificationSent = false;
        }

        setNeedsProfileSetup(false);
        return { verificationSent };
      } catch (err) {
        setAuthError(mapAuthErrorMessage(err));
        throw err;
      } finally {
        creatingProfileUidRef.current = null;
        setAuthBusy(false);
      }
    },
    [],
  );

  const loginWithEmail = useCallback(async (email: string, password: string) => {
    setAuthBusy(true);
    setAuthError('');
    try {
      const trimmedEmail = email.trim();
      if (!isValidEmailAddress(trimmedEmail)) {
        throw new Error('Введите корректный Email.');
      }
      if (!password) throw new Error('Введите пароль.');
      await signInWithEmailAndPassword(auth, trimmedEmail, password);
    } catch (err) {
      setAuthError(mapAuthErrorMessage(err));
      throw err;
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const sendPasswordReset = useCallback(async (email: string) => {
    setAuthBusy(true);
    setAuthError('');
    try {
      const trimmedEmail = email.trim();
      if (!isValidEmailAddress(trimmedEmail)) {
        throw new Error('Укажите корректный Email для сброса пароля.');
      }
      await sendPasswordResetEmail(auth, trimmedEmail);
    } catch (err) {
      setAuthError(mapAuthErrorMessage(err));
      throw err;
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const resendVerificationEmail = useCallback(async () => {
    if (!auth.currentUser) return;
    setAuthBusy(true);
    setAuthError('');
    try {
      await sendEmailVerification(auth.currentUser);
    } catch (err) {
      const msg = mapAuthErrorMessage(err);
      setAuthError(msg);
      throw new Error(msg);
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const refreshEmailVerification = useCallback(async (): Promise<boolean> => {
    if (!auth.currentUser) return false;
    setAuthBusy(true);
    setAuthError('');
    try {
      await auth.currentUser.reload();
      const verified = Boolean(auth.currentUser.emailVerified);
      setProfile((prev) => (prev ? { ...prev, emailVerified: verified } : prev));
      return verified;
    } catch (err) {
      setAuthError(mapAuthErrorMessage(err));
      return false;
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const loginWithGoogle = useCallback(async () => {
    setAuthBusy(true);
    setAuthError('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      const isTopLevelWindow = typeof window !== 'undefined' && window.self === window.top;
      if (
        isTopLevelWindow &&
        (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment')
      ) {
        await signInWithRedirect(auth, googleProvider);
        return;
      }
      setAuthError(mapAuthErrorMessage(err));
      throw err;
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const completeGoogleProfile = useCallback(
    async (params: { displayName: string; email: string; age: number; avatarId: string; color: string }) => {
      if (!auth.currentUser) return;
      setAuthBusy(true);
      setAuthError('');
      try {
        const nickCheck = validateNickname(params.displayName);
        if (!nickCheck.ok) {
          throw new Error(nickCheck.error);
        }
        const ageNum = Number(params.age);
        if (!Number.isFinite(ageNum) || ageNum < 6 || ageNum > 120) {
          throw new Error('Укажите возраст от 6 до 120 лет.');
        }
        await createAccountRecords(auth.currentUser.uid, {
          ...params,
          displayName: nickCheck.value,
          email: auth.currentUser.email || params.email,
          age: ageNum,
          emailVerified: auth.currentUser.emailVerified,
        });
        await updateAuthProfile(auth.currentUser, { displayName: nickCheck.value }).catch(() => {});
        setNeedsProfileSetup(false);
      } catch (err) {
        setAuthError(mapAuthErrorMessage(err));
        throw err;
      } finally {
        setAuthBusy(false);
      }
    },
    [],
  );

  const logout = useCallback(async () => {
    if (auth.currentUser) {
      await updateDoc(doc(db, 'publicPlayers', auth.currentUser.uid), {
        online: false,
        lastSeenAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
    setAuthError('');
    await signOut(auth);
  }, []);

  const updateProfile = useCallback(
    async (next: Partial<Pick<PlayerProfile, 'name' | 'age' | 'avatarId' | 'color'>>) => {
      const cur = profileRef.current;
      if (!cur) return;

      let finalName = cur.name;
      let nextNickKey = cur.nicknameKey || toNicknameKey(cur.name);
      const isRenaming = typeof next.name === 'string' && next.name.trim() !== cur.name.trim();

      if (typeof next.name === 'string') {
        const nickCheck = validateNickname(next.name);
        if (!nickCheck.ok) {
          throw new Error(nickCheck.error);
        }
        finalName = nickCheck.value;
        nextNickKey = nickCheck.key;
      }

      const rawAge = next.age !== undefined ? Number(next.age) : cur.age;
      if (!Number.isFinite(rawAge) || rawAge < 6 || rawAge > 120) {
        throw new Error('Укажите возраст от 6 до 120 лет.');
      }
      const age = Math.round(rawAge);
      const avatarId =
        next.avatarId && AVATARS.some((a) => a.id === next.avatarId) ? next.avatarId : cur.avatarId;
      const color =
        next.color && PLAYER_COLORS.includes(next.color) ? next.color : cur.color;

      const oldNickKey = cur.nicknameKey || toNicknameKey(cur.name);
      const keyChanged = Boolean(nextNickKey && oldNickKey !== nextNickKey);
      const wantsNickTransaction = typeof next.name === 'string' && (isRenaming || keyChanged);

      if (wantsNickTransaction) {
        const usedByLegacy = await isNicknameUsedByLegacyPlayer(nextNickKey, cur.id);
        if (usedByLegacy) {
          throw new Error('Этот никнейм уже занят другим игроком. Выберите другой.');
        }
      }

      const userRef = doc(db, 'users', cur.id);
      const pubRef = doc(db, 'publicPlayers', cur.id);
      const memberRef = myTeamIdFromMembers
        ? doc(db, 'teams', myTeamIdFromMembers, 'members', cur.id)
        : null;
      const newClaimRef = wantsNickTransaction && nextNickKey ? doc(db, 'usernames', nextNickKey) : null;
      const oldClaimRef = wantsNickTransaction && keyChanged && oldNickKey ? doc(db, 'usernames', oldNickKey) : null;

      try {
        await runTransaction(db, async (tx) => {
          const [newClaimSnap, oldClaimSnap, memberSnap] = await Promise.all([
            newClaimRef ? tx.get(newClaimRef) : Promise.resolve(null),
            oldClaimRef ? tx.get(oldClaimRef) : Promise.resolve(null),
            memberRef ? tx.get(memberRef) : Promise.resolve(null),
          ]);

          if (newClaimSnap && newClaimSnap.exists() && String(newClaimSnap.data().uid || '') !== cur.id) {
            throw new Error('NICKNAME_TAKEN');
          }

          if (newClaimRef && (!newClaimSnap || !newClaimSnap.exists())) {
            tx.set(newClaimRef, {
              key: nextNickKey,
              uid: cur.id,
              createdAt: serverTimestamp(),
            });
          }

          if (oldClaimRef && oldClaimSnap?.exists() && String(oldClaimSnap.data().uid || '') === cur.id) {
            tx.delete(oldClaimRef);
          }

          tx.update(userRef, {
            displayName: finalName,
            ...(wantsNickTransaction && nextNickKey ? { nicknameKey: nextNickKey } : {}),
            age,
            avatarId,
            color,
            updatedAt: serverTimestamp(),
          });
          tx.update(pubRef, {
            displayName: finalName,
            avatarId,
            color,
            level: cur.level ?? 1,
            updatedAt: serverTimestamp(),
          });
          if (memberRef && memberSnap?.exists()) {
            tx.update(memberRef, {
              name: finalName,
              avatarId,
              color,
              updatedAt: serverTimestamp(),
            });
          }
        });

        if (auth.currentUser && finalName !== cur.name) {
          void updateAuthProfile(auth.currentUser, { displayName: finalName }).catch(() => {});
        }
      } catch (err) {
        if (err instanceof Error && err.message === 'NICKNAME_TAKEN') {
          throw new Error('Этот никнейм уже занят другим игроком. Выберите другой.');
        }
        throw new Error(mapAuthErrorMessage(err));
      }
    },
    [myTeamIdFromMembers],
  );

  // Helper to append a ScoreLog entry
  const writeScoreLog = (
    batch: ReturnType<typeof writeBatch>,
    teamId: string,
    playerId: string,
    playerName: string,
    delta: number,
    reason: string,
    category: ScoreLogEntry['category'],
  ) => {
    const logId = `log-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    batch.set(doc(db, 'teams', teamId, 'scoreLogs', logId), {
      id: logId,
      teamId,
      playerId,
      playerName: sanitizeText(playerName, 24) || 'Игрок',
      delta: Math.max(-5000, Math.min(5000, Math.round(delta))),
      reason: sanitizeText(reason, 120) || 'Событие игры',
      category,
      createdAt: serverTimestamp(),
    });
  };

  // --- TEAM ACTIONS ---
  const leaveTeam = useCallback(
    async (teamId: string) => {
      const p = profileRef.current;
      if (!p) return;
      const team = (cityRef.current?.teams ?? city.teams).find((t) => t.id === teamId);
      if (!team) return;
      const remaining = team.members.filter((m) => m.id !== p.id);
      const isCreator = (team.creatorUid || team.captainId) === p.id;
      const hasBuiltHouse = team.completedHouse || team.blocks.some((b) => b.onPlot);
      if (remaining.length === 0 && isCreator && !hasBuiltHouse && deleteTeamRef.current) {
        // Full cleanup of empty abandoned solo team so zero orphaned subcollections or ghosts remain
        await deleteTeamRef.current(teamId);
        return;
      }

      const batch = writeBatch(db);
      batch.delete(doc(db, 'teams', teamId, 'members', p.id));
      batch.delete(doc(db, 'teams', teamId, 'presence', p.id));
      batch.update(doc(db, 'publicPlayers', p.id), {
        teamId: null,
        updatedAt: serverTimestamp(),
      });

      const updatedSlots = team.slingshotSlots.map((s) =>
        s.playerId === p.id ? { ...s, playerId: null } : s,
      );
      let nextCapId = team.captainId;
      if (team.captainId === p.id && remaining.length > 0) {
        const nextCap = remaining.find((m) => m.role === 'helper') ?? remaining[0];
        nextCapId = nextCap.id;
        batch.update(doc(db, 'teams', teamId, 'members', nextCap.id), {
          role: 'captain',
          updatedAt: serverTimestamp(),
        });
      }
      const nextTurn =
        team.currentTurnPlayerId === p.id ? (remaining[0]?.id ?? null) : team.currentTurnPlayerId;
      batch.update(doc(db, 'teams', teamId), {
        captainId: nextCapId,
        slingshotSlots: updatedSlots,
        currentTurnPlayerId: nextTurn,
        updatedAt: serverTimestamp(),
      });

      try {
        await batch.commit();
        setMyMemberTeamIds((prev) => prev.filter((id) => id !== teamId));
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `teams/${teamId}/members/${p.id}`);
      }
    },
    [city.teams],
  );

  const createTeam = useCallback(
    (params: {
      name: string;
      emblem: string;
      color: string;
      openJoin: boolean;
      blueprintId?: string;
      buildMode?: BuildMode;
    }): Promise<string> => {
      if (createTeamInFlightRef.current) {
        return createTeamInFlightRef.current;
      }

      const task = (async () => {
        const p = profileRef.current;
        if (!p) throw new Error('Войдите в аккаунт.');

        const existingTid = myTeamIdFromMembers ?? (await resolveExistingTeamId());
        if (existingTid) {
          await leaveTeam(existingTid);
        }

        const teamId = `team-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
        const projectId = `proj-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
        const cleanRawName = sanitizeText(params.name, 32);
        const fallbackName = sanitizeText(`Участок ${p.name}`, 32);
        const name =
          cleanRawName.length >= 2
            ? cleanRawName
            : fallbackName.length >= 2
              ? fallbackName
              : 'Команда Стройка';
        const safeMemberName = p.name.trim().length >= 2 ? sanitizeText(p.name, 24) : 'Строитель';
        const safeMemberScore = Math.max(0, Math.min(1000000, Math.round(Number(p.points) || 100)));
        const emblem = sanitizeText(params.emblem, 24) || 'home';
        const color = sanitizeText(params.color, 16) || p.color || '#7548E8';
        const usedPlots = new Set((cityRef.current?.teams ?? city.teams).map((t) => t.plotIndex));
        let nextPlot = 0;
        while (usedPlots.has(nextPlot)) nextPlot += 1;

        const slots = createDefaultSlingshotSlots();
        slots[0].playerId = p.id;
        const initialMaterials = createInitialTeamMaterials();
        const chosenBlueprint = params.blueprintId ?? 'cottage';
        const chosenBuildMode: BuildMode = params.buildMode === 'turn_based' ? 'turn_based' : 'free';
        const openJoinVal = params.openJoin !== false;

        const batch = writeBatch(db);
        batch.set(doc(db, 'teams', teamId), {
          id: teamId,
          projectId,
          name,
          emblem,
          color,
          captainId: p.id,
          creatorUid: p.id,
          creatorName: safeMemberName,
          openJoin: openJoinVal,
          plotIndex: nextPlot,
          score: 0,
          level: 1,
          completedHouse: false,
          buildMode: chosenBuildMode,
          currentTurnPlayerId: p.id,
          blueprintId: chosenBlueprint,
          materials: initialMaterials,
          claimedMilestones: [],
          slingshotSlots: slots,
          timer: null,
          election: null,
          dynamiteLock: null,
          likes: [],
          votes: [],
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        batch.set(doc(db, 'teams', teamId, 'members', p.id), {
          uid: p.id,
          teamId,
          name: safeMemberName,
          avatarId: p.avatarId,
          color: p.color,
          role: 'captain',
          slingshotSlotId: slots[0].id,
          score: safeMemberScore,
          blocksLaunched: 0,
          blocksOnPlot: 0,
          accuracyHits: 0,
          joinedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        batch.update(doc(db, 'publicPlayers', p.id), {
          teamId,
          updatedAt: serverTimestamp(),
        });

        const chatId = `tc-init-${Date.now().toString(36)}`;
        batch.set(doc(db, 'teams', teamId, 'chat', chatId), {
          id: chatId,
          channel: 'team',
          teamId,
          playerId: p.id,
          playerName: safeMemberName,
          playerColor: color,
          avatarId: p.avatarId,
          text: `Команда «${name}» получила участок #${nextPlot + 1}. Стройка открыта!`,
          kind: 'system',
          createdAt: serverTimestamp(),
        });

        try {
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `teams/${teamId}`);
        }

        // Immediately reflect created team & captain membership locally before onSnapshot settles
        const nowMs = Date.now();
        const newTeamObj: RawTeamData = {
          id: teamId,
          projectId,
          name,
          emblem,
          color,
          captainId: p.id,
          creatorUid: p.id,
          creatorName: safeMemberName,
          openJoin: openJoinVal,
          plotIndex: nextPlot,
          score: 0,
          level: 1,
          completedHouse: false,
          buildMode: chosenBuildMode,
          currentTurnPlayerId: p.id,
          blueprintId: chosenBlueprint,
          materials: initialMaterials,
          claimedMilestones: [],
          slingshotSlots: slots,
          timer: null,
          election: null,
          dynamiteLock: null,
          likes: [],
          votes: [],
          createdAt: nowMs,
        };
        setCaptainTeamsById((prev) => ({ ...prev, [teamId]: newTeamObj }));
        setExtraTeamsById((prev) => ({ ...prev, [teamId]: newTeamObj }));
        setMyMemberTeamIds((prev) => (prev.includes(teamId) ? prev : [...prev, teamId]));
        setBlocksHydratedByTeam((prev) => ({ ...prev, [teamId]: true }));
        setMembersByTeam((prev) => ({
          ...prev,
          [teamId]: [
            {
              id: p.id,
              name: safeMemberName,
              avatarId: p.avatarId,
              color: p.color,
              role: 'captain',
              slingshotSlotId: slots[0].id,
              score: safeMemberScore,
              blocksLaunched: 0,
              blocksOnPlot: 0,
              accuracyHits: 0,
              online: true,
            },
          ],
        }));

        return teamId;
      })().finally(() => {
        createTeamInFlightRef.current = null;
      });

      createTeamInFlightRef.current = task;
      return task;
    },
    [city.teams, myTeamIdFromMembers, resolveExistingTeamId, leaveTeam],
  );

  const requestJoinTeam = useCallback(
    async (teamId: string): Promise<string | void> => {
      const p = profileRef.current;
      if (!p) return;
      const target = city.teams.find((t) => t.id === teamId);
      if (!target || target.members.some((m) => m.id === p.id)) return;

      const safeMemberName = p.name.trim().length >= 2 ? sanitizeText(p.name, 24) : 'Строитель';
      const safeMemberScore = Math.max(0, Math.min(1000000, Math.round(Number(p.points) || 100)));

      if (target.openJoin) {
        if (myTeamIdFromMembers && myTeamIdFromMembers !== teamId) {
          await leaveTeam(myTeamIdFromMembers);
        }
        const teamRef = doc(db, 'teams', teamId);
        const memberRef = doc(db, 'teams', teamId, 'members', p.id);
        const pubRef = doc(db, 'publicPlayers', p.id);
        const reqRef = doc(db, 'teams', teamId, 'joinRequests', p.id);

        let txResult: {
          error?: string;
          assignedSlotId?: string;
          updatedSlots?: SlingshotSlot[];
          nextTurnPlayerId?: string;
        } = {};
        try {
          txResult = await runTransaction(db, async (tx) => {
            const [tSnap, mSnap, rSnap] = await Promise.all([
              tx.get(teamRef),
              tx.get(memberRef),
              tx.get(reqRef),
            ]);
            if (!tSnap.exists()) return { error: 'Команда не найдена или уже удалена.' };
            const tData = tSnap.data();
            if (!tData.openJoin) return { error: 'Команда закрыла свободный вход — отправьте заявку.' };
            if (mSnap.exists()) return {};

            const slots: SlingshotSlot[] = Array.isArray(tData.slingshotSlots)
              ? (tData.slingshotSlots as SlingshotSlot[])
              : createDefaultSlingshotSlots();
            const existingSlot = slots.find((s) => s.playerId === p.id);
            const freeSlot = existingSlot ?? slots.find((s) => !s.playerId);
            if (!freeSlot) {
              return { error: 'Все рогатки команды заняты — капитан может добавить новую позицию.' };
            }
            const updatedSlots = slots.map((s) =>
              s.id === freeSlot.id ? { ...s, playerId: p.id } : s,
            );
            const nextTurnPlayerId = tData.currentTurnPlayerId ? String(tData.currentTurnPlayerId) : p.id;
            tx.update(teamRef, {
              slingshotSlots: updatedSlots,
              currentTurnPlayerId: nextTurnPlayerId,
              updatedAt: serverTimestamp(),
            });
            tx.set(memberRef, {
              uid: p.id,
              teamId,
              name: safeMemberName,
              avatarId: p.avatarId,
              color: p.color,
              role: 'member',
              slingshotSlotId: freeSlot.id,
              score: safeMemberScore,
              blocksLaunched: 0,
              blocksOnPlot: 0,
              accuracyHits: 0,
              joinedAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            tx.update(pubRef, {
              teamId,
              updatedAt: serverTimestamp(),
            });
            if (rSnap.exists()) {
              tx.delete(reqRef);
            }
            return {
              assignedSlotId: freeSlot.id,
              updatedSlots,
              nextTurnPlayerId,
            };
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `teams/${teamId}/members/${p.id}`);
        }

        if (txResult.error) return txResult.error;

        if (txResult.assignedSlotId && txResult.updatedSlots) {
          const finalSlots = txResult.updatedSlots;
          const finalTurn = txResult.nextTurnPlayerId ?? p.id;
          const finalSlotId = txResult.assignedSlotId;
          const patchSlots = (t: RawTeamData): RawTeamData =>
            t.id === teamId
              ? { ...t, slingshotSlots: finalSlots, currentTurnPlayerId: finalTurn }
              : t;
          setQueryTeams((prev) => prev.map(patchSlots));
          setExtraTeamsById((prev) =>
            prev[teamId] ? { ...prev, [teamId]: patchSlots(prev[teamId]) } : prev,
          );
          setMyMemberTeamIds((prev) => (prev.includes(teamId) ? prev : [...prev, teamId]));
          setMembersByTeam((prev) => {
            const existing = prev[teamId] ?? [];
            if (existing.some((m) => m.id === p.id)) return prev;
            return {
              ...prev,
              [teamId]: [
                ...existing,
                {
                  id: p.id,
                  name: safeMemberName,
                  avatarId: p.avatarId,
                  color: p.color,
                  role: 'member',
                  slingshotSlotId: finalSlotId,
                  score: safeMemberScore,
                  blocksLaunched: 0,
                  blocksOnPlot: 0,
                  accuracyHits: 0,
                  online: true,
                },
              ],
            };
          });
        }
        return;
      }

      try {
        await setDoc(doc(db, 'teams', teamId, 'joinRequests', p.id), {
          playerId: p.id,
          teamId,
          captainId: target.captainId,
          playerName: safeMemberName,
          avatarId: p.avatarId,
          color: p.color,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `teams/${teamId}/joinRequests/${p.id}`);
      }
    },
    [city.teams, myTeamIdFromMembers, leaveTeam],
  );

  const acceptJoinRequest = useCallback(
    async (teamId: string, playerId: string) => {
      const team = city.teams.find((t) => t.id === teamId);
      const req = team?.joinRequests.find((r) => r.playerId === playerId);
      if (!team || !req) return;
      const safeReqName = req.playerName.trim().length >= 2 ? sanitizeText(req.playerName, 24) : 'Участник';
      const teamRef = doc(db, 'teams', teamId);
      const memberRef = doc(db, 'teams', teamId, 'members', playerId);
      const reqRef = doc(db, 'teams', teamId, 'joinRequests', playerId);
      const pubRef = doc(db, 'publicPlayers', playerId);

      try {
        await runTransaction(db, async (tx) => {
          const [tSnap, mSnap, pubSnap] = await Promise.all([
            tx.get(teamRef),
            tx.get(memberRef),
            tx.get(pubRef),
          ]);
          if (!tSnap.exists()) throw new Error('Команда не найдена.');
          if (mSnap.exists()) {
            tx.delete(reqRef);
            return;
          }
          const tData = tSnap.data();
          const slots: SlingshotSlot[] = Array.isArray(tData.slingshotSlots)
            ? (tData.slingshotSlots as SlingshotSlot[])
            : createDefaultSlingshotSlots();
          const freeSlot = slots.find((s) => s.playerId === playerId) ?? slots.find((s) => !s.playerId);
          if (!freeSlot) {
            throw new Error('Все рогатки команды заняты — добавьте ещё одну позицию.');
          }
          const updatedSlots = slots.map((s) =>
            s.id === freeSlot.id ? { ...s, playerId } : s,
          );
          const seedScore = pubSnap.exists()
            ? Math.max(0, Math.min(1000000, Math.round(Number(pubSnap.data().points ?? 100))))
            : 100;
          tx.update(teamRef, {
            slingshotSlots: updatedSlots,
            updatedAt: serverTimestamp(),
          });
          tx.set(memberRef, {
            uid: playerId,
            teamId,
            name: safeReqName,
            avatarId: req.avatarId,
            color: req.color,
            role: 'member',
            slingshotSlotId: freeSlot.id,
            score: seedScore,
            blocksLaunched: 0,
            blocksOnPlot: 0,
            accuracyHits: 0,
            joinedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          tx.delete(reqRef);
        });
      } catch (err) {
        if (err instanceof Error && err.message.includes('рогатки')) throw err;
        handleFirestoreError(err, OperationType.WRITE, `teams/${teamId}/members/${playerId}`);
      }
    },
    [city.teams],
  );

  const rejectJoinRequest = useCallback(async (teamId: string, playerId: string) => {
    try {
      await deleteDoc(doc(db, 'teams', teamId, 'joinRequests', playerId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `teams/${teamId}/joinRequests/${playerId}`);
    }
  }, []);

  const kickMember = useCallback(
    async (teamId: string, playerId: string) => {
      const team = (cityRef.current?.teams ?? city.teams).find((t) => t.id === teamId);
      if (!team) return;
      const batch = writeBatch(db);
      batch.delete(doc(db, 'teams', teamId, 'members', playerId));
      batch.delete(doc(db, 'teams', teamId, 'presence', playerId));
      const updatedSlots = team.slingshotSlots.map((s) =>
        s.playerId === playerId ? { ...s, playerId: null } : s,
      );
      batch.update(doc(db, 'teams', teamId), {
        slingshotSlots: updatedSlots,
        currentTurnPlayerId:
          team.currentTurnPlayerId === playerId ? team.captainId : team.currentTurnPlayerId,
        updatedAt: serverTimestamp(),
      });
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `teams/${teamId}/members/${playerId}`);
      }
    },
    [city.teams],
  );

  const promoteHelper = useCallback(
    async (teamId: string, playerId: string) => {
      const team = city.teams.find((t) => t.id === teamId);
      const target = team?.members.find((m) => m.id === playerId);
      if (!team || !target || target.role === 'captain') return;
      try {
        await updateDoc(doc(db, 'teams', teamId, 'members', playerId), {
          role: target.role === 'helper' ? 'member' : 'helper',
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `teams/${teamId}/members/${playerId}`);
      }
    },
    [city.teams],
  );

  const transferCaptain = useCallback(
    async (teamId: string, playerId: string) => {
      const p = profileRef.current;
      if (!p) return;
      const batch = writeBatch(db);
      batch.update(doc(db, 'teams', teamId), {
        captainId: playerId,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'teams', teamId, 'members', playerId), {
        role: 'captain',
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'teams', teamId, 'members', p.id), {
        role: 'helper',
        updatedAt: serverTimestamp(),
      });
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `teams/${teamId}`);
      }
    },
    [],
  );

  const addSlingshotSlot = useCallback(
    async (teamId: string, candidate: Omit<SlingshotSlot, 'playerId'>) => {
      const p = profileRef.current;
      const team = city.teams.find((t) => t.id === teamId);
      if (!p || !team || team.captainId !== p.id) return;
      if (team.slingshotSlots.length >= 16) return;
      if (team.slingshotSlots.some((s) => s.id === candidate.id)) return;
      const nextSlots: SlingshotSlot[] = [
        ...team.slingshotSlots,
        { ...candidate, playerId: null },
      ];
      try {
        await updateDoc(doc(db, 'teams', teamId), {
          slingshotSlots: nextSlots,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `teams/${teamId}`);
      }
    },
    [city.teams],
  );

  const sendTeamInvite = useCallback(
    async (teamId: string, toPlayer: PublicPlayer, slingshotSlotId: string) => {
      const p = profileRef.current;
      const team = city.teams.find((t) => t.id === teamId);
      if (!p || !team) return;
      const inviteId = `inv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
      try {
        await setDoc(doc(db, 'teams', teamId, 'invites', inviteId), {
          id: inviteId,
          fromUid: p.id,
          fromName: p.name,
          toUid: toPlayer.uid,
          toName: toPlayer.displayName,
          teamId: team.id,
          teamName: team.name,
          slingshotSlotId,
          status: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `teams/${teamId}/invites/${inviteId}`);
      }
    },
    [city.teams],
  );

  const respondToInvite = useCallback(
    async (invite: TeamInvite, accept: boolean) => {
      const p = profileRef.current;
      if (!p) return;
      if (!accept) {
        try {
          await updateDoc(doc(db, 'teams', invite.teamId, 'invites', invite.id), {
            status: 'declined',
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `teams/${invite.teamId}/invites/${invite.id}`);
        }
        return;
      }

      if (myTeamIdFromMembers && myTeamIdFromMembers !== invite.teamId) {
        await leaveTeam(myTeamIdFromMembers);
      }

      const teamRef = doc(db, 'teams', invite.teamId);
      const invRef = doc(db, 'teams', invite.teamId, 'invites', invite.id);
      const memberRef = doc(db, 'teams', invite.teamId, 'members', p.id);
      const pubRef = doc(db, 'publicPlayers', p.id);
      const safeName = p.name.trim().length >= 2 ? sanitizeText(p.name, 24) : 'Строитель';
      const safeScore = Math.max(0, Math.min(1000000, Math.round(Number(p.points) || 100)));

      try {
        await runTransaction(db, async (tx) => {
          const [tSnap, iSnap, mSnap] = await Promise.all([
            tx.get(teamRef),
            tx.get(invRef),
            tx.get(memberRef),
          ]);
          if (!tSnap.exists() || !iSnap.exists()) return;
          if (iSnap.data().status !== 'pending') return;
          const tData = tSnap.data();
          const slots: SlingshotSlot[] = Array.isArray(tData.slingshotSlots)
            ? (tData.slingshotSlots as SlingshotSlot[])
            : createDefaultSlingshotSlots();
          const preferredSlot =
            slots.find((s) => s.playerId === p.id) ??
            slots.find((s) => s.id === invite.slingshotSlotId && !s.playerId) ??
            slots.find((s) => !s.playerId);
          if (!preferredSlot) return;

          const updatedSlots = slots.map((s) =>
            s.id === preferredSlot.id ? { ...s, playerId: p.id } : s,
          );
          tx.update(invRef, {
            status: 'accepted',
            updatedAt: serverTimestamp(),
          });
          tx.update(teamRef, {
            slingshotSlots: updatedSlots,
            currentTurnPlayerId: tData.currentTurnPlayerId ? String(tData.currentTurnPlayerId) : p.id,
            updatedAt: serverTimestamp(),
          });
          if (!mSnap.exists()) {
            tx.set(memberRef, {
              uid: p.id,
              teamId: invite.teamId,
              name: safeName,
              avatarId: p.avatarId,
              color: p.color,
              role: 'member',
              slingshotSlotId: preferredSlot.id,
              score: safeScore,
              blocksLaunched: 0,
              blocksOnPlot: 0,
              accuracyHits: 0,
              joinedAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          tx.update(pubRef, {
            teamId: invite.teamId,
            updatedAt: serverTimestamp(),
          });
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `teams/${invite.teamId}/invites/${invite.id}`);
      }
    },
    [myTeamIdFromMembers, leaveTeam],
  );

  // --- GAMEPLAY & ARENA ACTIONS ---
  const setBuildMode = useCallback(async (teamId: string, buildMode: BuildMode) => {
    const p = profileRef.current;
    const team = city.teams.find((t) => t.id === teamId);
    if (!p || !team) return;
    if (team.captainId !== p.id) {
      throw new Error('Только капитан может переключать режим стройки.');
    }
    try {
      await updateDoc(doc(db, 'teams', teamId), {
        buildMode,
        currentTurnPlayerId: team.currentTurnPlayerId ?? team.members[0]?.id ?? team.captainId,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `teams/${teamId}`);
    }
  }, [city.teams]);

  const setBlueprintId = useCallback(async (teamId: string, blueprintId: string) => {
    const p = profileRef.current;
    const team = city.teams.find((t) => t.id === teamId);
    if (!p || !team) return;
    if (team.captainId !== p.id) {
      throw new Error('Только капитан может выбирать активный чертёж дома.');
    }
    try {
      await updateDoc(doc(db, 'teams', teamId), {
        blueprintId,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `teams/${teamId}`);
    }
  }, [city.teams]);

  const saveCustomBlueprint = useCallback(
    async (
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
    ): Promise<string> => {
      const p = profileRef.current;
      const team = city.teams.find((t) => t.id === teamId);
      if (!p || !team) throw new Error('Команда не найдена.');
      if (!team.members.some((m) => m.id === p.id)) {
        throw new Error('Создавать чертежи могут только участники команды.');
      }
      const cleanName = sanitizeText(draft.name, 40);
      if (cleanName.length < 2) {
        throw new Error('Название чертежа должно содержать минимум 2 символа.');
      }
      if (!Array.isArray(draft.slots) || draft.slots.length === 0) {
        throw new Error('Добавьте в чертёж хотя бы один строительный элемент.');
      }

      const existingBp = draft.id
        ? (team.customBlueprints ?? []).find((b) => b.id === draft.id)
        : undefined;
      const bpId =
        existingBp?.id ??
        `cbp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

      const floorsNum = Math.max(1, Math.min(5, Math.round(Number(draft.floors) || 1)));
      const footprintStr = sanitizeText(draft.footprint || '4×4 м', 32) || '4×4 м';

      const cleanSlots: BlueprintSlot[] = draft.slots.slice(0, 60).map((s, idx) => {
        const stg = Math.max(1, Math.min(4, Math.round(Number(s.stage ?? 1))));
        return {
          id: sanitizeText(s.id || `slot-${idx + 1}`, 40),
          stage: stg,
          label: sanitizeText(s.label || `Элемент ${idx + 1}`, 40),
          shapeId: s.shapeId,
          materialId: s.materialId,
          position: [
            Math.round(Number(s.position[0]) * 100) / 100,
            Math.round(Number(s.position[1]) * 100) / 100,
            Math.round(Number(s.position[2]) * 100) / 100,
          ] as [number, number, number],
          yawDeg: Math.round(Number(s.yawDeg ?? 0)),
          isFoundation: Boolean(s.isFoundation ?? stg === 1),
          points: Math.max(5, Math.min(100, Math.round(Number(s.points ?? 20)))),
          ...(Array.isArray(s.scale) && s.scale.length === 3
            ? {
                scale: [
                  Math.max(0.5, Math.min(2.2, Math.round(Number(s.scale[0]) * 100) / 100)),
                  Math.max(0.5, Math.min(2.2, Math.round(Number(s.scale[1]) * 100) / 100)),
                  Math.max(0.5, Math.min(2.2, Math.round(Number(s.scale[2]) * 100) / 100)),
                ] as [number, number, number],
              }
            : {}),
        };
      });

      const descriptionStr = sanitizeText(
        draft.subtitle || `Авторский проект от ${p.name} · ${footprintStr}`,
        180,
      );
      const difficultyStr = sanitizeText(
        `${floorsNum} эт. · ${cleanSlots.length} эл.`,
        48,
      );

      try {
        const ref = doc(db, 'teams', teamId, 'customBlueprints', bpId);
        if (existingBp) {
          await updateDoc(ref, {
            name: cleanName,
            description: descriptionStr,
            difficulty: difficultyStr,
            floors: floorsNum,
            footprint: footprintStr,
            slots: cleanSlots,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(ref, {
            id: bpId,
            teamId,
            name: cleanName,
            description: descriptionStr,
            difficulty: difficultyStr,
            floors: floorsNum,
            footprint: footprintStr,
            createdBy: p.id,
            createdByName: sanitizeText(p.name, 24) || 'Строитель',
            slots: cleanSlots,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        return bpId;
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `teams/${teamId}/customBlueprints/${bpId}`);
      }
    },
    [city.teams],
  );

  const deleteCustomBlueprint = useCallback(
    async (teamId: string, blueprintId: string) => {
      const p = profileRef.current;
      const team = city.teams.find((t) => t.id === teamId);
      if (!p || !team) return;
      const existing = team.customBlueprints?.find((b) => b.id === blueprintId);
      if (team.captainId !== p.id && existing?.createdBy !== p.id) {
        throw new Error('Удалить чертёж может только автор или капитан команды.');
      }
      try {
        await deleteDoc(doc(db, 'teams', teamId, 'customBlueprints', blueprintId));
        if (team.blueprintId === blueprintId && team.captainId === p.id) {
          await updateDoc(doc(db, 'teams', teamId), {
            blueprintId: 'cottage',
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `teams/${teamId}/customBlueprints/${blueprintId}`);
      }
    },
    [city.teams],
  );

  const publishTeamPresence = useCallback(
    async (
      teamId: string,
      state: {
        slingshotSlotId: string;
        status?: PresenceStatus;
        position: [number, number, number];
        lookYaw: number;
        aiming: boolean;
        pullRatio: number;
        aimYawDeg: number;
        aimPitchDeg: number;
        heldShapeId?: string | null;
        heldMaterialId?: MaterialId | null;
        lastAction?: string | null;
        immediate?: boolean;
      },
    ) => {
      const p = profileRef.current;
      const team = cityRef.current?.teams.find((t) => t.id === teamId);
      const member = p && team ? team.members.find((m) => m.id === p.id) : undefined;
      if (!p || !team || !member) return;

      const now = Date.now();
      if (!state.immediate && now - lastPresenceSentAtRef.current < 130) {
        return;
      }
      lastPresenceSentAtRef.current = now;
      presenceSeqRef.current += 1;

      const clamp = (n: number, lo: number, hi: number) =>
        Math.max(lo, Math.min(hi, Number.isFinite(n) ? n : 0));

      const payload: Record<string, unknown> = {
        uid: p.id,
        teamId,
        displayName: sanitizeText(p.name, 24) || 'Игрок',
        avatarId: sanitizeText(p.avatarId, 24) || 'architect',
        color: sanitizeText(p.color, 16) || '#7548E8',
        role: member.role,
        slingshotSlotId: sanitizeText(state.slingshotSlotId || member.slingshotSlotId, 32) || 'slot-south',
        status: state.status ?? (connectionState === 'connected' ? 'in_game' : connectionState),
        position: [
          Math.round(clamp(state.position[0], -200, 200) * 100) / 100,
          Math.round(clamp(state.position[1], -20, 120) * 100) / 100,
          Math.round(clamp(state.position[2], -200, 200) * 100) / 100,
        ],
        lookYaw: Math.round(clamp(state.lookYaw, -10, 10) * 1000) / 1000,
        aiming: Boolean(state.aiming),
        pullRatio: Math.round(clamp(state.pullRatio, 0, 1) * 1000) / 1000,
        aimYawDeg: Math.round(clamp(state.aimYawDeg, -180, 180) * 10) / 10,
        aimPitchDeg: Math.round(clamp(state.aimPitchDeg, -90, 90) * 10) / 10,
        heldShapeId: state.heldShapeId ? sanitizeText(state.heldShapeId, 32) : null,
        heldMaterialId: state.heldMaterialId ? sanitizeText(state.heldMaterialId, 24) : null,
        seq: presenceSeqRef.current,
        lastSeenAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (state.lastAction !== undefined) {
        payload.lastAction = state.lastAction ? sanitizeText(state.lastAction, 64) : null;
      }

      try {
        await setDoc(doc(db, 'teams', teamId, 'presence', p.id), payload);
      } catch {
        // Presence updates are non-fatal if team was left/removed concurrently
      }
    },
    [connectionState],
  );

  const launchBlock = useCallback(async (block: PlacedBlock3D): Promise<{ ok: boolean; reason?: string }> => {
    const p = profileRef.current;
    if (!p) return { ok: false, reason: 'Профиль не загружен.' };

    launchSeqRef.current += 1;
    const seq = block.launchSeq ?? launchSeqRef.current;
    const actionId = block.actionId ?? block.id;
    const optimisticBlock: PlacedBlock3D = {
      ...block,
      actionId,
      launchSeq: seq,
      ownerId: p.id,
      ownerName: p.name,
      ownerColor: p.color,
    };
    localLaunchedBlocksRef.current[block.id] = optimisticBlock;

    const teamRef = doc(db, 'teams', block.teamId);
    const blockRef = doc(db, 'teams', block.teamId, 'blocks', block.id);
    const memberRef = doc(db, 'teams', block.teamId, 'members', p.id);
    const userRef = doc(db, 'users', p.id);
    const pubRef = doc(db, 'publicPlayers', p.id);
    const logId = `log-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const logRef = doc(db, 'teams', block.teamId, 'scoreLogs', logId);

    try {
      const txResult = await runTransaction(db, async (tx): Promise<{ ok: boolean; reason?: string }> => {
        const [teamSnap, blockSnap, memberSnap, userSnap] = await Promise.all([
          tx.get(teamRef),
          tx.get(blockRef),
          tx.get(memberRef),
          tx.get(userRef),
        ]);
        if (!teamSnap.exists()) return { ok: false, reason: 'Команда не найдена.' };
        if (blockSnap.exists()) return { ok: true };
        if (!memberSnap.exists()) return { ok: false, reason: 'Вы не состоите в этой команде.' };

        const tData = teamSnap.data();
        if (
          tData.buildMode === 'turn_based' &&
          tData.currentTurnPlayerId &&
          tData.currentTurnPlayerId !== p.id
        ) {
          return { ok: false, reason: 'Сейчас ход другого участника.' };
        }

        const materials = {
          ...createInitialTeamMaterials(),
          ...((tData.materials ?? {}) as Record<string, number>),
        } as Record<MaterialStockKey, number>;
        const curStock = Number(materials[block.shapeId] ?? 0);
        if (curStock <= 0) {
          return { ok: false, reason: 'Запас этого элемента уже закончился у команды.' };
        }

        const nextMaterials = { ...materials, [block.shapeId]: Math.max(0, curStock - 1) };
        const slots = Array.isArray(tData.slingshotSlots) ? (tData.slingshotSlots as SlingshotSlot[]) : [];
        const activeMembers = (cityRef.current?.teams.find((t) => t.id === block.teamId)?.members ?? []);
        let nextTurn = (tData.currentTurnPlayerId as string | null) ?? null;
        if (tData.buildMode === 'turn_based' && activeMembers.length > 0) {
          const idx = activeMembers.findIndex((m) => m.id === p.id);
          const nextIdx = idx >= 0 ? (idx + 1) % activeMembers.length : 0;
          nextTurn = activeMembers[nextIdx]?.id ?? nextTurn;
        } else if (tData.buildMode === 'turn_based' && slots.length > 0) {
          const occupying = slots.filter((s) => Boolean(s.playerId)).map((s) => s.playerId as string);
          if (occupying.length > 0) {
            const idx = occupying.indexOf(p.id);
            nextTurn = occupying[(idx + 1) % occupying.length];
          }
        }

        const launchPts = 15;
        const nextTeamScore = Number(tData.score ?? 0) + launchPts;
        const projectId = block.projectId ?? (tData.projectId ? String(tData.projectId) : `proj-${block.teamId}`);

        tx.set(blockRef, {
          id: block.id,
          teamId: block.teamId,
          projectId,
          actionId,
          launchSeq: seq,
          shapeId: block.shapeId,
          materialId: block.materialId,
          position: block.position,
          quaternion: block.quaternion,
          ...(block.scale ? { scale: block.scale } : {}),
          ...(block.velocity ? { velocity: block.velocity } : {}),
          ownerId: p.id,
          ownerName: sanitizeText(p.name, 24) || 'Игрок',
          ownerColor: p.color,
          settled: false,
          onPlot: false,
          status: 'flying',
          isFoundation: Boolean(block.isFoundation),
          magnetLinks: [],
          blueprintSlotId: block.blueprintSlotId ?? null,
          accuracyBonus: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        tx.update(teamRef, {
          materials: nextMaterials,
          currentTurnPlayerId: nextTurn,
          score: nextTeamScore,
          level: 1 + Math.floor(nextTeamScore / 250),
          updatedAt: serverTimestamp(),
        });

        const mData = memberSnap.data();
        tx.update(memberRef, {
          blocksLaunched: Number(mData.blocksLaunched ?? 0) + 1,
          score: Number(mData.score ?? 0) + launchPts,
          updatedAt: serverTimestamp(),
        });

        const uPoints = userSnap.exists() ? Number(userSnap.data().points ?? p.points) : p.points;
        const uXp = userSnap.exists() ? Number(userSnap.data().xp ?? p.xp) : p.xp;
        tx.update(userRef, {
          points: uPoints + launchPts,
          xp: uXp + launchPts,
          level: 1 + Math.floor((uXp + launchPts) / 250),
          updatedAt: serverTimestamp(),
        });
        tx.update(pubRef, {
          points: uPoints + launchPts,
          updatedAt: serverTimestamp(),
        });

        tx.set(logRef, {
          id: logId,
          teamId: block.teamId,
          playerId: p.id,
          playerName: sanitizeText(p.name, 24) || 'Игрок',
          delta: launchPts,
          reason: 'Запуск строительного блока',
          category: 'launch',
          createdAt: serverTimestamp(),
        });
        return { ok: true };
      });

      if (!txResult.ok) {
        delete localLaunchedBlocksRef.current[block.id];
        cbRef.current.onBlockReclaimed?.(block.teamId, block.id);
      } else {
        setLastSyncedAtMs(Date.now());
      }
      return txResult;
    } catch (err) {
      delete localLaunchedBlocksRef.current[block.id];
      cbRef.current.onBlockReclaimed?.(block.teamId, block.id);
      handleFirestoreError(err, OperationType.WRITE, `teams/${block.teamId}/blocks/${block.id}`);
      return { ok: false, reason: 'Не удалось отправить запуск на сервер. Проверьте соединение.' };
    }
  }, []);

  const syncBlocks = useCallback(async (teamId: string, updates: PlacedBlock3D[]): Promise<string[]> => {
    const p = profileRef.current;
    if (!p || updates.length === 0) return [];

    // Deduplicate keeping the latest snapshot of each block
    const dedupedMap = new Map<string, PlacedBlock3D>();
    for (const u of updates) dedupedMap.set(u.id, u);
    const deduped = Array.from(dedupedMap.values());

    const confirmedIds: string[] = [];
    const CHUNK_SIZE = 24;

    for (let i = 0; i < deduped.length; i += CHUNK_SIZE) {
      const chunk = deduped.slice(i, i + CHUNK_SIZE);
      const teamRef = doc(db, 'teams', teamId);
      const userRef = doc(db, 'users', p.id);
      const pubRef = doc(db, 'publicPlayers', p.id);

      try {
        const chunkConfirmed = await runTransaction(db, async (tx) => {
          const teamSnap = await tx.get(teamRef);
          if (!teamSnap.exists()) return [] as string[];

          const blockRefs = chunk.map((u) => doc(db, 'teams', teamId, 'blocks', u.id));
          const [blockSnaps, userSnap] = await Promise.all([
            Promise.all(blockRefs.map((ref) => tx.get(ref))),
            tx.get(userRef),
          ]);

          const ownerDeltas: Record<
            string,
            { name: string; scoreDelta: number; plotCount: number; accCount: number }
          > = {};
          let teamDelta = 0;
          const pendingScoreLogs: Array<{
            id: string;
            playerId: string;
            playerName: string;
            delta: number;
            reason: string;
            category: ScoreLogEntry['category'];
          }> = [];
          const pendingBlockWrites: Array<{
            ref: (typeof blockRefs)[number];
            id: string;
            data: Record<string, unknown>;
          }> = [];

          const alreadyConfirmedLockedIds: string[] = [];
          for (let idx = 0; idx < chunk.length; idx += 1) {
            const u = chunk[idx];
            const bSnap = blockSnaps[idx];
            if (!bSnap.exists()) {
              alreadyConfirmedLockedIds.push(u.id);
              continue;
            }

            const existing = bSnap.data();
            const existingLocked =
              existing.status === 'locked' ||
              (Boolean(existing.settled) && Boolean(existing.onPlot) && existing.status !== 'settling');
            // Never overwrite an already-locked static block with stale coordinates unless explicitly unlocked to 'settling'
            if (existingLocked && u.status !== 'settling') {
              alreadyConfirmedLockedIds.push(u.id);
              continue;
            }

            const ownerId = String(existing.ownerId || u.ownerId);
            const ownerName = String(existing.ownerName || u.ownerName || 'Игрок');
            const prevOnPlot = Boolean(existing.onPlot);
            let newAccuracyBonus = Number(existing.accuracyBonus ?? 0);
            let newlyLanded = false;

            if (!prevOnPlot && u.onPlot) {
              newlyLanded = true;
              const accPts = Math.max(0, Math.min(500, Math.round(Number(u.accuracyBonus ?? 0))));
              newAccuracyBonus = accPts;
              const totalBlockReward = 25 + accPts;
              teamDelta += totalBlockReward;
              const rec = ownerDeltas[ownerId] ?? {
                name: ownerName,
                scoreDelta: 0,
                plotCount: 0,
                accCount: 0,
              };
              rec.scoreDelta += totalBlockReward;
              rec.plotCount += 1;
              if (accPts > 0) rec.accCount += 1;
              ownerDeltas[ownerId] = rec;

              pendingScoreLogs.push({
                id: `log-${Date.now().toString(36)}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
                playerId: ownerId,
                playerName: ownerName,
                delta: accPts > 0 ? accPts : 25,
                reason: accPts > 0 ? 'Точное попадание в чертёж!' : 'Блок закреплён на площадке',
                category: accPts > 0 ? 'accuracy' : 'blueprint',
              });
            }

            const nextStatus: BlockSyncStatus =
              u.status === 'flying' || u.status === 'settling' || u.status === 'locked'
                ? u.status
                : u.settled && u.onPlot
                  ? 'locked'
                  : u.settled
                    ? 'settling'
                    : 'flying';

            pendingBlockWrites.push({
              ref: blockRefs[idx],
              id: u.id,
              data: {
                position: u.position,
                quaternion: u.quaternion,
                velocity: u.settled || nextStatus === 'locked' ? null : (u.velocity ?? null),
                settled: Boolean(u.settled) || nextStatus === 'locked',
                onPlot: Boolean(u.onPlot),
                status: nextStatus,
                isFoundation: Boolean(u.isFoundation),
                magnetLinks: (u.magnetLinks ?? []).slice(0, 12),
                blueprintSlotId: u.blueprintSlotId ?? (existing.blueprintSlotId ? String(existing.blueprintSlotId) : null),
                accuracyBonus: newlyLanded ? newAccuracyBonus : Number(existing.accuracyBonus ?? 0),
                updatedAt: serverTimestamp(),
              },
            });
          }

          if (pendingBlockWrites.length === 0) return alreadyConfirmedLockedIds;

          // Read all affected member docs BEFORE executing any writes
          const ownerIds = Object.keys(ownerDeltas);
          const memberRefs = ownerIds.map((oid) => doc(db, 'teams', teamId, 'members', oid));
          const memberSnaps = await Promise.all(memberRefs.map((ref) => tx.get(ref)));

          for (const w of pendingBlockWrites) {
            tx.update(w.ref, w.data);
          }

          for (const sl of pendingScoreLogs) {
            tx.set(doc(db, 'teams', teamId, 'scoreLogs', sl.id), {
              id: sl.id,
              teamId,
              playerId: sl.playerId,
              playerName: sanitizeText(sl.playerName, 24) || 'Игрок',
              delta: Math.max(-5000, Math.min(5000, Math.round(sl.delta))),
              reason: sl.reason,
              category: sl.category,
              createdAt: serverTimestamp(),
            });
          }

          if (teamDelta > 0) {
            const nextScore = Number(teamSnap.data().score ?? 0) + teamDelta;
            tx.update(teamRef, {
              score: nextScore,
              level: 1 + Math.floor(nextScore / 250),
              updatedAt: serverTimestamp(),
            });

            for (let mIdx = 0; mIdx < ownerIds.length; mIdx += 1) {
              const ownerId = ownerIds[mIdx];
              const delta = ownerDeltas[ownerId];
              const mSnap = memberSnaps[mIdx];
              if (mSnap.exists()) {
                const mData = mSnap.data();
                tx.update(memberRefs[mIdx], {
                  blocksOnPlot: Number(mData.blocksOnPlot ?? 0) + delta.plotCount,
                  accuracyHits: Number(mData.accuracyHits ?? 0) + delta.accCount,
                  score: Number(mData.score ?? 0) + delta.scoreDelta,
                  updatedAt: serverTimestamp(),
                });
              }
              if (ownerId === p.id && userSnap.exists()) {
                const cappedGain = Math.min(500, delta.scoreDelta);
                const curUserPts = Number(userSnap.data().points ?? p.points);
                const curUserXp = Number(userSnap.data().xp ?? p.xp);
                const nextUserXp = curUserXp + cappedGain;
                tx.update(userRef, {
                  points: curUserPts + cappedGain,
                  xp: nextUserXp,
                  level: 1 + Math.floor(nextUserXp / 250),
                  updatedAt: serverTimestamp(),
                });
                tx.update(pubRef, {
                  points: curUserPts + cappedGain,
                  updatedAt: serverTimestamp(),
                });
              }
            }
          }

          return [...alreadyConfirmedLockedIds, ...pendingBlockWrites.map((w) => w.id)];
        });
        confirmedIds.push(...chunkConfirmed);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `teams/${teamId}/blocks`);
      }
    }

    return confirmedIds;
  }, []);

  const reclaimFallenBlock = useCallback(async (teamId: string, blockId: string) => {
    const teamRef = doc(db, 'teams', teamId);
    const blockRef = doc(db, 'teams', teamId, 'blocks', blockId);
    try {
      await runTransaction(db, async (tx) => {
        const [teamSnap, blockSnap] = await Promise.all([tx.get(teamRef), tx.get(blockRef)]);
        if (!teamSnap.exists() || !blockSnap.exists()) return;
        const bData = blockSnap.data();
        if (Boolean(bData.onPlot) || bData.status === 'locked') return;
        const shapeKey = String(bData.shapeId || '') as MaterialStockKey;
        const tData = teamSnap.data();
        const materials = {
          ...createInitialTeamMaterials(),
          ...((tData.materials ?? {}) as Record<string, number>),
        } as Record<MaterialStockKey, number>;
        const nextMaterials = {
          ...materials,
          [shapeKey]: Number(materials[shapeKey] ?? 0) + 1,
        };
        tx.delete(blockRef);
        tx.update(teamRef, {
          materials: nextMaterials,
          updatedAt: serverTimestamp(),
        });
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `teams/${teamId}/blocks/${blockId}`);
    }
  }, []);

  // Synchronized Dynamite Lock across all team players
  const acquireDynamiteLock = useCallback(
    async (
      teamId: string,
      params: {
        mode: DynamiteMode;
        targetBlockIds: string[];
        targetPos: [number, number, number];
        radius: number;
        durationMs?: number;
      },
    ): Promise<boolean> => {
      const p = profileRef.current;
      if (!p) return false;
      const now = Date.now();
      const stockKey: MaterialStockKey = params.mode === 'mini' ? 'mini_dynamite' : 'dynamite';
      const cappedTargetIds =
        params.mode === 'mini' || params.mode === 'precision'
          ? params.targetBlockIds.slice(0, 1)
          : params.targetBlockIds.slice(0, 64);

      const lockPayload: DynamiteLockState = {
        active: true,
        mode: params.mode,
        actorId: p.id,
        actorName: p.name,
        targetBlockIds: cappedTargetIds,
        targetPos: params.targetPos,
        radius: params.radius,
        startedAtMs: now,
        expiresAtMs: now + (params.durationMs ?? 2800),
      };
      const teamRef = doc(db, 'teams', teamId);
      try {
        return await runTransaction(db, async (tx) => {
          const tSnap = await tx.get(teamRef);
          if (!tSnap.exists()) return false;
          const tData = tSnap.data();
          const curLock = tData.dynamiteLock as DynamiteLockState | null | undefined;
          if (curLock?.active && curLock.expiresAtMs > now) {
            return false;
          }
          const materials = {
            ...createInitialTeamMaterials(),
            ...((tData.materials ?? {}) as Record<string, number>),
          } as Record<MaterialStockKey, number>;
          if (Number(materials[stockKey] ?? 0) <= 0) {
            return false;
          }
          tx.update(teamRef, {
            dynamiteLock: lockPayload,
            updatedAt: serverTimestamp(),
          });
          return true;
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `teams/${teamId}`);
        return false;
      }
    },
    [],
  );

  const clearDynamiteLock = useCallback(async (teamId: string) => {
    try {
      await updateDoc(doc(db, 'teams', teamId), {
        dynamiteLock: null,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // ignore if team already deleted
    }
  }, []);

  // Atomic Dynamite detonation:
  // - 'mini': consumes 1 mini_dynamite and strictly deletes ONLY 1 target block (neighbors untouched)
  // - 'precision': consumes 1 dynamite and strictly deletes ONLY 1 target block via drone
  // - 'throw': consumes 1 dynamite and deletes all valid blocks in blast radius
  const detonateDynamiteArea = useCallback(
    async (
      teamId: string,
      blockIds: string[],
      mode: DynamiteMode,
      reason?: string,
    ): Promise<boolean> => {
      const p = profileRef.current;
      if (!p) return false;
      const stockKey: MaterialStockKey = mode === 'mini' ? 'mini_dynamite' : 'dynamite';
      const uniqueIds = Array.from(new Set(blockIds.filter(Boolean)));
      const requestedIds =
        mode === 'mini' || mode === 'precision' ? uniqueIds.slice(0, 1) : uniqueIds.slice(0, 64);
      if ((mode === 'mini' || mode === 'precision') && requestedIds.length === 0) return false;

      const teamRef = doc(db, 'teams', teamId);
      const logId = `log-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const logRef = doc(db, 'teams', teamId, 'scoreLogs', logId);

      try {
        return await runTransaction(db, async (tx) => {
          const tSnap = await tx.get(teamRef);
          if (!tSnap.exists()) return false;
          const tData = tSnap.data();
          const materials = {
            ...createInitialTeamMaterials(),
            ...((tData.materials ?? {}) as Record<string, number>),
          } as Record<MaterialStockKey, number>;
          const curCount = Number(materials[stockKey] ?? 0);
          if (curCount <= 0) return false;

          const blockRefs = requestedIds.map((bid) => doc(db, 'teams', teamId, 'blocks', bid));
          const blockSnaps = await Promise.all(blockRefs.map((ref) => tx.get(ref)));
          const existingRefs = blockRefs.filter((_, idx) => blockSnaps[idx].exists());

          if ((mode === 'mini' || mode === 'precision') && existingRefs.length === 0) {
            tx.update(teamRef, { dynamiteLock: null, updatedAt: serverTimestamp() });
            return false;
          }

          for (const ref of existingRefs) {
            tx.delete(ref);
          }

          tx.update(teamRef, {
            materials: { ...materials, [stockKey]: Math.max(0, curCount - 1) },
            dynamiteLock: null,
            updatedAt: serverTimestamp(),
          });

          const logMsg =
            reason ??
            (mode === 'mini'
              ? 'Мини-динамит: точечно уничтожен 1 элемент'
              : mode === 'precision'
                ? 'Динамит (дрон): точечное удаление 1 блока'
                : `Динамит (бросок): разрушено блоков — ${existingRefs.length}`);
          tx.set(logRef, {
            id: logId,
            teamId,
            playerId: p.id,
            playerName: sanitizeText(p.name, 24) || 'Игрок',
            delta: 0,
            reason: logMsg,
            category: 'dynamite',
            createdAt: serverTimestamp(),
          });
          return true;
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `teams/${teamId}/blocks`);
        return false;
      }
    },
    [],
  );

  const detonateDynamite = useCallback(
    async (teamId: string, blockId: string): Promise<boolean> => {
      return detonateDynamiteArea(teamId, [blockId], 'precision');
    },
    [detonateDynamiteArea],
  );

  // Captain-only: Delete entire project, clear blocks/progress/blueprint, reset captain's score
  const resetTeamProject = useCallback(
    async (teamId: string, nextBlueprintId = 'free'): Promise<void> => {
      const p = profileRef.current;
      const team = city.teams.find((t) => t.id === teamId);
      if (!p || !team) throw new Error('Команда не найдена.');
      if (team.captainId !== p.id) {
        throw new Error('Только капитан команды может удалить проект и начать заново.');
      }

      const blocksSnap = await getDocs(collection(db, 'teams', teamId, 'blocks'));
      const blockRefs = blocksSnap.docs.map((d) => d.ref);
      for (let i = 0; i < blockRefs.length; i += 380) {
        const chunk = blockRefs.slice(i, i + 380);
        const delBatch = writeBatch(db);
        chunk.forEach((ref) => delBatch.delete(ref));
        await delBatch.commit();
      }

      const nextProjectId = `proj-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
      const batch = writeBatch(db);
      batch.update(doc(db, 'teams', teamId), {
        projectId: nextProjectId,
        score: 0,
        level: 1,
        completedHouse: false,
        blueprintId: nextBlueprintId,
        materials: createInitialTeamMaterials(),
        timer: null,
        election: null,
        dynamiteLock: null,
        updatedAt: serverTimestamp(),
      });

      // Captain loses accumulated game points upon full project reset; teammates keep personal accounts/points
      const lostPoints = Math.max(0, Number(p.points) || 0);
      batch.update(doc(db, 'users', p.id), {
        points: 0,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'publicPlayers', p.id), {
        points: 0,
        updatedAt: serverTimestamp(),
      });

      for (const m of team.members) {
        if (m.id === p.id) {
          batch.update(doc(db, 'teams', teamId, 'members', m.id), {
            score: 0,
            blocksLaunched: 0,
            blocksOnPlot: 0,
            accuracyHits: 0,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.update(doc(db, 'teams', teamId, 'members', m.id), {
            blocksLaunched: 0,
            blocksOnPlot: 0,
            accuracyHits: 0,
            updatedAt: serverTimestamp(),
          });
        }
      }

      writeScoreLog(
        batch,
        teamId,
        p.id,
        p.name,
        -Math.min(5000, lostPoints),
        'Полный сброс проекта капитаном — стройка с пустой площадки',
        'project_reset',
      );

      const chatId = `tc-reset-${Date.now().toString(36)}`;
      batch.set(doc(db, 'teams', teamId, 'chat', chatId), {
        id: chatId,
        channel: 'team',
        teamId,
        playerId: p.id,
        playerName: p.name,
        playerColor: p.color,
        avatarId: p.avatarId,
        text: `Капитан ${p.name} очистил строительный проект. Начинаем с пустой площадки!`,
        kind: 'system',
        createdAt: serverTimestamp(),
      });

      try {
        await batch.commit();
        prevBlockIdsRef.current[teamId] = new Set();
        setBlocksByTeam((prev) => ({ ...prev, [teamId]: [] }));
        cbRef.current.onTeamBlocksSynced?.(teamId, []);
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `teams/${teamId}`);
      }
    },
    [city.teams],
  );

  // Creator-only: Delete the entire team, reset all teammates' teamId, and clean all subcollections
  const deleteTeam = useCallback(
    async (teamId: string): Promise<void> => {
      const p = profileRef.current;
      const team = (cityRef.current?.teams ?? city.teams).find((t) => t.id === teamId);
      if (!p || !team) throw new Error('Команда не найдена.');
      const creatorId = team.creatorUid || team.captainId;
      if (creatorId !== p.id) {
        throw new Error('Только создатель команды может удалить её.');
      }

      const subNames = ['blocks', 'joinRequests', 'invites', 'chat', 'scoreLogs', 'purchases', 'customBlueprints', 'presence'] as const;
      const refsToDelete = [];
      for (const sub of subNames) {
        const snap = await getDocs(collection(db, 'teams', teamId, sub));
        for (const d of snap.docs) refsToDelete.push(d.ref);
      }
      const membersSnap = await getDocs(collection(db, 'teams', teamId, 'members'));
      const memberIdsToReset: string[] = [];
      let hasSelfMemberDoc = false;
      for (const d of membersSnap.docs) {
        memberIdsToReset.push(d.id);
        if (d.id === p.id) hasSelfMemberDoc = true;
        else refsToDelete.push(d.ref);
      }

      // Reset every teammate's publicPlayers/{uid}.teamId = null BEFORE deleting the team document
      for (const uid of memberIdsToReset) {
        if (uid === p.id) continue;
        const pubSnap = await getDoc(doc(db, 'publicPlayers', uid)).catch(() => null);
        if (pubSnap?.exists() && pubSnap.data().teamId === teamId) {
          await updateDoc(pubSnap.ref, {
            teamId: null,
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }
      }

      for (let i = 0; i < refsToDelete.length; i += 380) {
        const chunk = refsToDelete.slice(i, i + 380);
        const delBatch = writeBatch(db);
        chunk.forEach((ref) => delBatch.delete(ref));
        await delBatch.commit();
      }

      const finalBatch = writeBatch(db);
      finalBatch.update(doc(db, 'publicPlayers', p.id), {
        teamId: null,
        updatedAt: serverTimestamp(),
      });
      if (hasSelfMemberDoc) {
        finalBatch.delete(doc(db, 'teams', teamId, 'members', p.id));
      }
      finalBatch.delete(doc(db, 'teams', teamId));

      try {
        await finalBatch.commit();
        setQueryTeams((prev) => prev.filter((t) => t.id !== teamId));
        setCaptainTeamsById((prev) => {
          const next = { ...prev };
          delete next[teamId];
          return next;
        });
        setExtraTeamsById((prev) => {
          const next = { ...prev };
          delete next[teamId];
          return next;
        });
        setMyMemberTeamIds((prev) => prev.filter((id) => id !== teamId));
        setPresenceByTeam((prev) => {
          const next = { ...prev };
          delete next[teamId];
          return next;
        });
        setMembersByTeam((prev) => {
          const next = { ...prev };
          delete next[teamId];
          return next;
        });
        setBlocksByTeam((prev) => {
          const next = { ...prev };
          delete next[teamId];
          return next;
        });
        setBlocksHydratedByTeam((prev) => {
          const next = { ...prev };
          delete next[teamId];
          return next;
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `teams/${teamId}`);
      }
    },
    [city.teams],
  );
  deleteTeamRef.current = deleteTeam;

  // Full self-service account & personal data deletion with mandatory re-authentication
  const deleteMyAccountAndData = useCallback(
    async (password?: string): Promise<void> => {
      const currentUser = auth.currentUser;
      const p = profileRef.current;
      if (!currentUser || !p) {
        throw new Error('Необходимо войти в аккаунт для удаления.');
      }
      setAuthBusy(true);
      setAuthError('');
      try {
        const hasPasswordProvider = currentUser.providerData.some(
          (pd) => pd.providerId === 'password',
        );
        if (hasPasswordProvider) {
          if (!password || !password.trim()) {
            throw new Error('Введите текущий пароль для подтверждения удаления аккаунта.');
          }
          if (!currentUser.email) {
            throw new Error('Email аккаунта не найден.');
          }
          const cred = EmailAuthProvider.credential(currentUser.email, password);
          await reauthenticateWithCredential(currentUser, cred);
        } else {
          await reauthenticateWithPopup(currentUser, googleProvider);
        }

        const uid = currentUser.uid;
        const latestTeams = cityRef.current?.teams ?? city.teams;
        const currentTeam = latestTeams.find((t) => t.members.some((m) => m.id === uid));

        // 1. Delete user's own team chat messages BEFORE leaving the team (while isTeamMember is still true)
        if (currentTeam) {
          const myTeamChatSnap = await getDocs(
            query(collection(db, 'teams', currentTeam.id, 'chat'), where('playerId', '==', uid)),
          ).catch(() => null);
          if (myTeamChatSnap) {
            for (const d of myTeamChatSnap.docs) {
              await deleteDoc(d.ref).catch(() => {});
            }
          }
        }

        // 2. Remove pending joinRequests, likes/votes, and anonymize remaining blocks
        for (const t of latestTeams) {
          if (t.joinRequests.some((r) => r.playerId === uid)) {
            await deleteDoc(doc(db, 'teams', t.id, 'joinRequests', uid)).catch(() => {});
          }
          if (t.likes.includes(uid) || t.votes.includes(uid)) {
            await updateDoc(doc(db, 'teams', t.id), {
              likes: t.likes.filter((id) => id !== uid),
              votes: t.votes.filter((id) => id !== uid),
              updatedAt: serverTimestamp(),
            }).catch(() => {});
          }
          const myTeamBlocks = t.blocks.filter((b) => b.ownerId === uid);
          for (const blk of myTeamBlocks) {
            await updateDoc(doc(db, 'teams', t.id, 'blocks', blk.id), {
              ownerName: 'Удалённый игрок',
              ownerColor: '#94A3B8',
              updatedAt: serverTimestamp(),
            }).catch(() => {});
          }
        }

        // 3. Handle team membership / creator solo team cleanup
        if (currentTeam) {
          const isSoloCreator =
            (currentTeam.creatorUid || currentTeam.captainId) === uid &&
            currentTeam.members.length <= 1;
          if (isSoloCreator) {
            await deleteTeam(currentTeam.id);
          } else {
            await leaveTeam(currentTeam.id);
          }
        }

        // 4. Delete incoming AND outgoing invites
        for (const inv of incomingInvites) {
          await deleteDoc(doc(db, 'teams', inv.teamId, 'invites', inv.id)).catch(() => {});
        }
        const outgoingInvSnap = await getDocs(
          query(collectionGroup(db, 'invites'), where('fromUid', '==', uid)),
        ).catch(() => null);
        if (outgoingInvSnap) {
          for (const d of outgoingInvSnap.docs) {
            await deleteDoc(d.ref).catch(() => {});
          }
        }

        // 5. Delete user's own global cityChat messages
        const cityChatSnap = await getDocs(
          query(collection(db, 'cityChat'), where('playerId', '==', uid)),
        ).catch(() => null);
        if (cityChatSnap) {
          for (const d of cityChatSnap.docs) {
            await deleteDoc(d.ref).catch(() => {});
          }
        }

        // 6. Release unique nickname claim(s) so deleted nickname can be reused
        const candidateNickKeys = Array.from(
          new Set([p.nicknameKey, toNicknameKey(p.name)].filter((k): k is string => Boolean(k))),
        );
        for (const k of candidateNickKeys) {
          const claimRef = doc(db, 'usernames', k);
          const claimSnap = await getDoc(claimRef).catch(() => null);
          if (claimSnap?.exists() && String(claimSnap.data().uid || '') === uid) {
            await deleteDoc(claimRef).catch(() => {});
          }
        }

        // 7. Delete personal profile & public player card
        const finalBatch = writeBatch(db);
        finalBatch.delete(doc(db, 'users', uid));
        finalBatch.delete(doc(db, 'publicPlayers', uid));
        await finalBatch.commit();

        // 8. Permanently delete account from Firebase Authentication
        await deleteUser(currentUser);
      } catch (err) {
        const msg = mapAuthErrorMessage(err);
        setAuthError(msg);
        throw new Error(msg);
      } finally {
        setAuthBusy(false);
      }
    },
    [city.teams, incomingInvites, deleteTeam, leaveTeam],
  );

  const buyMaterialPack = useCallback(
    async (
      teamId: string,
      key: MaterialStockKey,
      quantity = 1,
      balanceType: 'team' | 'personal' = 'team',
    ): Promise<{ ok: boolean; message: string }> => {
      if (buyInFlightRef.current) {
        return { ok: false, message: 'Предыдущая покупка ещё подтверждается...' };
      }
      const p = profileRef.current;
      const item = SHOP_ITEMS.find((i) => i.key === key);
      if (!p || !item) return { ok: false, message: 'Товар не найден.' };

      const qty = Math.max(1, Math.min(20, Math.round(Number(quantity) || 1)));
      const totalUnits = item.packSize * qty;
      const totalCost = item.price * qty;

      buyInFlightRef.current = true;
      const teamRef = doc(db, 'teams', teamId);
      const memberRef = doc(db, 'teams', teamId, 'members', p.id);
      const userRef = doc(db, 'users', p.id);
      const pubRef = doc(db, 'publicPlayers', p.id);
      const purchaseId = `pur-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const purchaseRef = doc(db, 'teams', teamId, 'purchases', purchaseId);
      const logId = `log-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const logRef = doc(db, 'teams', teamId, 'scoreLogs', logId);

      try {
        await runTransaction(db, async (tx) => {
          const [teamSnap, memberSnap, userSnap] = await Promise.all([
            tx.get(teamRef),
            tx.get(memberRef),
            tx.get(userRef),
          ]);
          if (!teamSnap.exists()) {
            throw new Error('Команда не найдена.');
          }
          if (!memberSnap.exists()) {
            throw new Error('Вступите в команду, чтобы пополнять её склад.');
          }
          const tData = teamSnap.data() as Record<string, unknown>;
          const mData = memberSnap.data() as Record<string, unknown>;
          const uData = (userSnap.exists() ? userSnap.data() : {}) as Record<string, unknown>;

          const currentMaterials = {
            ...createInitialTeamMaterials(),
            ...((tData.materials ?? {}) as Record<string, number>),
          } as Record<MaterialStockKey, number>;

          const useTeamBalance = balanceType === 'team';
          if (useTeamBalance) {
            if (String(tData.captainId || '') !== p.id) {
              throw new Error('Расходовать общий баланс команды может только капитан.');
            }
            const serverTeamScore = Math.max(0, Number(tData.score ?? 0));
            if (serverTeamScore < totalCost) {
              throw new Error(`Недостаточно баллов на балансе команды (нужно ${totalCost}, есть ${serverTeamScore}).`);
            }
            tx.update(teamRef, {
              score: serverTeamScore - totalCost,
              materials: {
                ...currentMaterials,
                [key]: Math.max(0, Number(currentMaterials[key] ?? 0)) + totalUnits,
              },
              updatedAt: serverTimestamp(),
            });
          } else {
            const serverUserPoints = Math.max(0, Number(uData.points ?? 0));
            const serverMemberScore = Math.max(0, Number(mData.score ?? 0));
            if (serverUserPoints < totalCost) {
              throw new Error(`Недостаточно личных баллов (нужно ${totalCost}, есть ${serverUserPoints}).`);
            }
            const nextPersonal = serverUserPoints - totalCost;
            tx.update(teamRef, {
              materials: {
                ...currentMaterials,
                [key]: Math.max(0, Number(currentMaterials[key] ?? 0)) + totalUnits,
              },
              updatedAt: serverTimestamp(),
            });
            tx.update(userRef, {
              points: nextPersonal,
              updatedAt: serverTimestamp(),
            });
            tx.update(pubRef, {
              points: nextPersonal,
              updatedAt: serverTimestamp(),
            });
            tx.update(memberRef, {
              score: Math.max(0, serverMemberScore - totalCost),
              updatedAt: serverTimestamp(),
            });
          }

          tx.set(purchaseRef, {
            id: purchaseId,
            teamId,
            buyerUid: p.id,
            buyerName: sanitizeText(p.name, 24) || 'Игрок',
            itemKey: key,
            itemName: sanitizeText(item.name, 48) || key,
            quantity: qty,
            packSize: item.packSize,
            totalUnits,
            unitPrice: item.price,
            totalCost,
            balanceType: useTeamBalance ? 'team' : 'personal',
            createdAt: serverTimestamp(),
          });

          tx.set(logRef, {
            id: logId,
            teamId,
            playerId: p.id,
            playerName: sanitizeText(p.name, 24) || 'Игрок',
            delta: -totalCost,
            reason: sanitizeText(`Магазин: ${item.name} (+${totalUnits} шт.)`, 120),
            category: 'shop',
            createdAt: serverTimestamp(),
          });
        });

        return {
          ok: true,
          message: `Куплено: ${item.name} (+${totalUnits} шт. на склад команды)`,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Не удалось выполнить покупку.';
        return { ok: false, message: msg };
      } finally {
        buyInFlightRef.current = false;
      }
    },
    [],
  );

  const claimMilestoneMaterialReward = useCallback(
    async (teamId: string, milestoneId: HouseMilestone['id']): Promise<{ ok: boolean; message: string }> => {
      const p = profileRef.current;
      const reward = ACHIEVEMENT_MATERIAL_REWARDS[milestoneId];
      if (!p || !reward) return { ok: false, message: 'Награда не найдена.' };

      const localTeam = (cityRef.current?.teams ?? city.teams).find((t) => t.id === teamId);
      if (!localTeam) return { ok: false, message: 'Команда не найдена.' };
      const milestones = evaluateHouseMilestones(localTeam.blocks, localTeam.completedHouse);
      const targetMilestone = milestones.find((m) => m.id === milestoneId);
      if (!targetMilestone?.completed) {
        return { ok: false, message: 'Сначала выполните это достижение на стройке.' };
      }

      const teamRef = doc(db, 'teams', teamId);
      const logId = `log-ms-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
      const logRef = doc(db, 'teams', teamId, 'scoreLogs', logId);

      try {
        await runTransaction(db, async (tx) => {
          const teamSnap = await tx.get(teamRef);
          if (!teamSnap.exists()) throw new Error('Команда не найдена.');
          const tData = teamSnap.data() as Record<string, unknown>;
          const claimed = Array.isArray(tData.claimedMilestones)
            ? tData.claimedMilestones.map(String)
            : [];
          if (claimed.includes(milestoneId)) {
            throw new Error('Награда за это достижение уже получена командой.');
          }
          const currentMaterials = {
            ...createInitialTeamMaterials(),
            ...((tData.materials ?? {}) as Record<string, number>),
          } as Record<MaterialStockKey, number>;

          const nextMaterials = { ...currentMaterials };
          for (const [k, addQty] of Object.entries(reward.items) as [MaterialStockKey, number][]) {
            nextMaterials[k] = Math.max(0, Number(nextMaterials[k] ?? 0)) + addQty;
          }

          tx.update(teamRef, {
            materials: nextMaterials,
            claimedMilestones: [...claimed, milestoneId],
            updatedAt: serverTimestamp(),
          });

          tx.set(logRef, {
            id: logId,
            teamId,
            playerId: p.id,
            playerName: sanitizeText(p.name, 24) || 'Игрок',
            delta: 0,
            reason: sanitizeText(`Бонус материалов: ${reward.title}`, 120),
            category: 'milestone',
            createdAt: serverTimestamp(),
          });
        });

        return { ok: true, message: `Получена награда: ${reward.title}! Материалы добавлены на склад.` };
      } catch (err) {
        return {
          ok: false,
          message: err instanceof Error ? err.message : 'Не удалось получить награду.',
        };
      }
    },
    [city.teams],
  );

  // --- TIMER & CAPTAIN PENALTY + AUTOMATIC CAPTAIN ELECTION ---
  const startBuildTimer = useCallback(
    async (teamId: string, label: string, targetStage: number, durationSec: number, penaltyPoints = 35, rewardPoints = 80) => {
      const p = profileRef.current;
      const team = city.teams.find((t) => t.id === teamId);
      if (!p || !team || team.captainId !== p.id) return;
      const now = Date.now();
      const timer: BuildTimer = {
        active: true,
        label: sanitizeText(label, 64) || 'Этап стройки',
        targetStage,
        durationSec,
        startedAtMs: now,
        endsAtMs: now + durationSec * 1000,
        penaltyPoints,
        rewardPoints,
        resolved: false,
      };
      try {
        await updateDoc(doc(db, 'teams', teamId), {
          timer,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `teams/${teamId}`);
      }
    },
    [city.teams],
  );

  const resolveBuildTimer = useCallback(
    async (teamId: string, success: boolean) => {
      const p = profileRef.current;
      const team = city.teams.find((t) => t.id === teamId);
      if (!p || !team || !team.timer || !team.timer.active || team.timer.resolved) return;

      const batch = writeBatch(db);
      const resolvedTimer: BuildTimer = { ...team.timer, active: false, resolved: true };

      if (success) {
        const bonus = team.timer.rewardPoints;
        const nextScore = team.score + bonus;
        batch.update(doc(db, 'teams', teamId), {
          timer: resolvedTimer,
          score: nextScore,
          level: 1 + Math.floor(nextScore / 250),
          updatedAt: serverTimestamp(),
        });
        for (const m of team.members) {
          batch.update(doc(db, 'teams', teamId, 'members', m.id), {
            score: m.score + Math.round(bonus / Math.max(1, team.members.length)),
            updatedAt: serverTimestamp(),
          });
        }
        if (team.members.some((m) => m.id === p.id)) {
          const share = Math.round(bonus / Math.max(1, team.members.length));
          batch.update(doc(db, 'users', p.id), {
            points: p.points + share,
            updatedAt: serverTimestamp(),
          });
          batch.update(doc(db, 'publicPlayers', p.id), {
            points: p.points + share,
            updatedAt: serverTimestamp(),
          });
        }
        writeScoreLog(batch, teamId, p.id, p.name, bonus, `Успех по таймеру: ${team.timer.label}`, 'timer_bonus');
      } else {
        // Deduct penalty from Captain!
        const captain = team.members.find((m) => m.id === team.captainId);
        const penalty = team.timer.penaltyPoints;
        const nextCaptainScore = captain ? Math.max(0, captain.score - penalty) : 0;

        let nextElection: CaptainElection | null = team.election;
        if (captain && nextCaptainScore === 0 && team.members.length >= 2) {
          nextElection = {
            active: true,
            round: 1,
            candidateIds: team.members.map((m) => m.id),
            votes: {},
            startedAtMs: Date.now(),
            endsAtMs: Date.now() + 60000,
            reason: 'Баллы капитана опустились до 0 — голосование за нового капитана!',
          };
          writeScoreLog(batch, teamId, captain.id, captain.name, 0, 'Запущены выборы нового капитана (0 баллов)', 'election');
        }

        batch.update(doc(db, 'teams', teamId), {
          timer: resolvedTimer,
          election: nextElection,
          updatedAt: serverTimestamp(),
        });

        if (captain) {
          batch.update(doc(db, 'teams', teamId, 'members', captain.id), {
            score: nextCaptainScore,
            updatedAt: serverTimestamp(),
          });
          if (captain.id === p.id) {
            batch.update(doc(db, 'users', p.id), {
              points: Math.max(0, p.points - penalty),
              updatedAt: serverTimestamp(),
            });
            batch.update(doc(db, 'publicPlayers', p.id), {
              points: Math.max(0, p.points - penalty),
              updatedAt: serverTimestamp(),
            });
          }
          writeScoreLog(
            batch,
            teamId,
            captain.id,
            captain.name,
            -penalty,
            `Таймер истёк (${team.timer.label}): штраф капитану`,
            'timer_penalty',
          );
        }
      }

      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `teams/${teamId}`);
      }
    },
    [city.teams],
  );

  // Trigger manual election if captain is at 0 points or captain initiates vote
  const startCaptainElection = useCallback(
    async (teamId: string, reason = 'Выборы нового капитана команды') => {
      const team = city.teams.find((t) => t.id === teamId);
      if (!team || team.members.length < 2) return;
      const election: CaptainElection = {
        active: true,
        round: 1,
        candidateIds: team.members.map((m) => m.id),
        votes: {},
        startedAtMs: Date.now(),
        endsAtMs: Date.now() + 60000,
        reason,
      };
      try {
        await updateDoc(doc(db, 'teams', teamId), {
          election,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `teams/${teamId}`);
      }
    },
    [city.teams],
  );

  const castCaptainVote = useCallback(
    async (teamId: string, candidateUid: string) => {
      const p = profileRef.current;
      const team = city.teams.find((t) => t.id === teamId);
      if (!p || !team || !team.election?.active) return;
      if (!team.election.candidateIds.includes(candidateUid)) return;

      const updatedVotes = { ...team.election.votes, [p.id]: candidateUid };
      const allVoted = team.members.every((m) => Boolean(updatedVotes[m.id]));

      const batch = writeBatch(db);
      if (!allVoted) {
        batch.update(doc(db, 'teams', teamId), {
          election: { ...team.election, votes: updatedVotes },
          updatedAt: serverTimestamp(),
        });
      } else {
        // Count votes per candidate
        const counts: Record<string, number> = {};
        for (const cId of team.election.candidateIds) counts[cId] = 0;
        for (const v of Object.values(updatedVotes)) {
          if (counts[v] !== undefined) counts[v] += 1;
        }
        const maxVotes = Math.max(...Object.values(counts));
        const leaders = Object.entries(counts)
          .filter(([, cnt]) => cnt === maxVotes)
          .map(([id]) => id);

        if (leaders.length === 1) {
          const winnerId = leaders[0];
          const winner = team.members.find((m) => m.id === winnerId);
          const oldCapId = team.captainId;
          if (oldCapId !== winnerId) {
            batch.update(doc(db, 'teams', teamId, 'members', oldCapId), {
              role: 'member',
              updatedAt: serverTimestamp(),
            });
          }
          batch.update(doc(db, 'teams', teamId, 'members', winnerId), {
            role: 'captain',
            score: Math.max(100, winner?.score ?? 100),
            updatedAt: serverTimestamp(),
          });
          batch.update(doc(db, 'teams', teamId), {
            captainId: winnerId,
            election: null,
            updatedAt: serverTimestamp(),
          });
          writeScoreLog(
            batch,
            teamId,
            winnerId,
            winner?.name ?? 'Капитан',
            0,
            `Избран новым капитаном команды (раунд ${team.election.round})`,
            'election',
          );
        } else {
          // Tie -> repeat runoff round with tied leaders!
          const nextRound = team.election.round + 1;
          batch.update(doc(db, 'teams', teamId), {
            election: {
              active: true,
              round: nextRound,
              candidateIds: leaders,
              votes: {},
              startedAtMs: Date.now(),
              endsAtMs: Date.now() + 60000,
              reason: `Ничья! Повторный тур #${nextRound} между лидерами`,
            },
            updatedAt: serverTimestamp(),
          });
        }
      }

      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `teams/${teamId}`);
      }
    },
    [city.teams],
  );

  const completeHouse = useCallback(
    async (teamId: string) => {
      const p = profileRef.current;
      const team = city.teams.find((t) => t.id === teamId);
      if (!p || !team || team.completedHouse) return;
      const nextScore = team.score + 200;
      const batch = writeBatch(db);
      batch.update(doc(db, 'teams', teamId), {
        completedHouse: true,
        score: nextScore,
        level: 1 + Math.floor(nextScore / 250),
        updatedAt: serverTimestamp(),
      });
      writeScoreLog(batch, teamId, p.id, p.name, 200, 'Дом торжественно сдан в Город!', 'blueprint');
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `teams/${teamId}`);
      }
    },
    [city.teams],
  );

  const toggleLikeTeam = useCallback(
    async (teamId: string) => {
      const p = profileRef.current;
      const team = city.teams.find((t) => t.id === teamId);
      if (!p || !team) return;
      const hasLiked = team.likes.includes(p.id);
      const likes = hasLiked ? team.likes.filter((id) => id !== p.id) : [...team.likes, p.id];
      const score = hasLiked ? team.score : team.score + 10;
      try {
        await updateDoc(doc(db, 'teams', teamId), {
          likes,
          score,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `teams/${teamId}`);
      }
    },
    [city.teams],
  );

  const voteBestTeam = useCallback(
    async (teamId: string) => {
      const p = profileRef.current;
      if (!p) return;
      const batch = writeBatch(db);
      for (const t of city.teams) {
        const had = t.votes.includes(p.id);
        if (t.id === teamId && !had) {
          batch.update(doc(db, 'teams', t.id), {
            votes: [...t.votes, p.id],
            score: t.score + 15,
            updatedAt: serverTimestamp(),
          });
        } else if (t.id !== teamId && had) {
          batch.update(doc(db, 'teams', t.id), {
            votes: t.votes.filter((id) => id !== p.id),
            updatedAt: serverTimestamp(),
          });
        }
      }
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `teams/${teamId}`);
      }
    },
    [city.teams],
  );

  const setGlobalTargetHouses = useCallback(async (val: number) => {
    const p = profileRef.current;
    if (!p || ![10, 30, 60, 100].includes(val)) return;
    try {
      await setDoc(doc(db, 'cityMeta', 'global'), {
        targetHouses: val,
        updatedBy: p.id,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'cityMeta/global');
    }
  }, []);

  const sendChat = useCallback(async (channel: 'city' | 'team', text: string, teamId?: string) => {
    const p = profileRef.current;
    const clean = sanitizeText(text, 240);
    if (!p || !clean) return;
    const msgId = `msg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    if (channel === 'team' && teamId) {
      try {
        await setDoc(doc(db, 'teams', teamId, 'chat', msgId), {
          id: msgId,
          channel: 'team',
          teamId,
          playerId: p.id,
          playerName: p.name,
          playerColor: p.color,
          avatarId: p.avatarId,
          text: clean,
          kind: 'chat',
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `teams/${teamId}/chat/${msgId}`);
      }
    } else {
      try {
        await setDoc(doc(db, 'cityChat', msgId), {
          id: msgId,
          channel: 'city',
          teamId: null,
          playerId: p.id,
          playerName: p.name,
          playerColor: p.color,
          avatarId: p.avatarId,
          text: clean,
          kind: 'chat',
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `cityChat/${msgId}`);
      }
    }
  }, []);

  const refreshPlayersSnapshot = useCallback(async () => {
    if (!authUser) return;
    try {
      await getDocs(collection(db, 'publicPlayers'));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'publicPlayers');
    }
  }, [authUser]);

  // Authoritative server snapshot recovery & Firestore network reconnect
  const reconnectAndResync = useCallback(
    async (teamIdOverride?: string): Promise<boolean> => {
      if (!authUser) return false;
      const targetTeamId = teamIdOverride ?? subscribedTeamId;
      setIsReconnecting(true);
      try {
        await enableNetwork(db);
        if (targetTeamId) {
          const [tSnap, mSnap, bSnap, pSnap] = await Promise.all([
            getDocFromServer(doc(db, 'teams', targetTeamId)),
            getDocsFromServer(collection(db, 'teams', targetTeamId, 'members')),
            getDocsFromServer(collection(db, 'teams', targetTeamId, 'blocks')),
            getDocsFromServer(collection(db, 'teams', targetTeamId, 'presence')),
          ]);

          if (tSnap.exists()) {
            const parsed = parseTeamDoc(tSnap.id, tSnap.data() as Record<string, unknown>);
            setExtraTeamsById((prev) => ({ ...prev, [tSnap.id]: parsed }));
          }

          const membersList: TeamMember[] = mSnap.docs.map((d) => {
            const v = d.data();
            return {
              id: String(v.uid || d.id),
              name: String(v.name || 'Участник'),
              avatarId: String(v.avatarId || 'architect'),
              color: String(v.color || '#7548E8'),
              role: v.role ?? 'member',
              slingshotSlotId: String(v.slingshotSlotId || 'slot-south'),
              score: Number(v.score ?? 0),
              blocksLaunched: Number(v.blocksLaunched ?? 0),
              blocksOnPlot: Number(v.blocksOnPlot ?? 0),
              accuracyHits: Number(v.accuracyHits ?? 0),
              online: v.uid === authUser.uid,
            };
          });
          setMembersByTeam((prev) => ({ ...prev, [targetTeamId]: membersList }));

          const serverBlocks: PlacedBlock3D[] = bSnap.docs
            .map((d) => {
              const v = d.data();
              const rawScale = Array.isArray(v.scale) && v.scale.length === 3
                ? ([Number(v.scale[0]) || 1, Number(v.scale[1]) || 1, Number(v.scale[2]) || 1] as [number, number, number])
                : undefined;
              const rawVel = Array.isArray(v.velocity) && v.velocity.length === 3
                ? ([Number(v.velocity[0]) || 0, Number(v.velocity[1]) || 0, Number(v.velocity[2]) || 0] as [number, number, number])
                : undefined;
              const settled = Boolean(v.settled);
              const onPlot = Boolean(v.onPlot);
              const rawStatus = v.status;
              const status: BlockSyncStatus =
                rawStatus === 'flying' ||
                rawStatus === 'settling' ||
                rawStatus === 'locked' ||
                rawStatus === 'deleted'
                  ? rawStatus
                  : settled && onPlot
                    ? 'locked'
                    : settled
                      ? 'settling'
                      : 'flying';
              return {
                id: String(v.id || d.id),
                teamId: targetTeamId,
                projectId: v.projectId ? String(v.projectId) : null,
                actionId: v.actionId ? String(v.actionId) : undefined,
                launchSeq: typeof v.launchSeq === 'number' ? v.launchSeq : undefined,
                shapeId: v.shapeId,
                materialId: v.materialId,
                position: v.position as [number, number, number],
                quaternion: v.quaternion as [number, number, number, number],
                ...(rawScale ? { scale: rawScale } : {}),
                ...(rawVel ? { velocity: rawVel } : {}),
                ownerId: String(v.ownerId || ''),
                ownerName: String(v.ownerName || 'Игрок'),
                ownerColor: String(v.ownerColor || '#7548E8'),
                settled,
                onPlot,
                status,
                isFoundation: Boolean(v.isFoundation),
                magnetLinks: Array.isArray(v.magnetLinks) ? v.magnetLinks.map(String) : [],
                blueprintSlotId: v.blueprintSlotId ? String(v.blueprintSlotId) : null,
                accuracyBonus: Number(v.accuracyBonus ?? 0),
                createdAt: tsToMs(v.createdAt),
              };
            })
            .filter((b) => b.status !== 'deleted');

          // Drop stale unconfirmed local optimistic launches on authoritative resync (never replay old flights)
          for (const id of Object.keys(localLaunchedBlocksRef.current)) {
            if (localLaunchedBlocksRef.current[id]?.teamId === targetTeamId) {
              delete localLaunchedBlocksRef.current[id];
            }
          }
          prevBlockIdsRef.current[targetTeamId] = new Set(serverBlocks.map((b) => b.id));
          setBlocksByTeam((prev) => ({ ...prev, [targetTeamId]: serverBlocks }));
          setBlocksHydratedByTeam((prev) => ({ ...prev, [targetTeamId]: true }));
          setBlocksFromCacheByTeam((prev) => ({ ...prev, [targetTeamId]: false }));
          cbRef.current.onTeamBlocksSynced?.(targetTeamId, serverBlocks);

          const presenceList: TeamPlayerPresence[] = pSnap.docs.map((d) => {
            const v = d.data();
            const posArr = Array.isArray(v.position) && v.position.length === 3
              ? ([Number(v.position[0]) || 0, Number(v.position[1]) || 0, Number(v.position[2]) || 0] as [number, number, number])
              : ([0, 0, 0] as [number, number, number]);
            return {
              uid: String(v.uid || d.id),
              teamId: targetTeamId,
              displayName: String(v.displayName || 'Участник'),
              avatarId: String(v.avatarId || 'architect'),
              color: String(v.color || '#7548E8'),
              role: v.role === 'captain' || v.role === 'helper' ? v.role : 'member',
              slingshotSlotId: String(v.slingshotSlotId || 'slot-south'),
              status: (v.status === 'in_game' || v.status === 'connecting' || v.status === 'offline'
                ? v.status
                : 'connecting') as PresenceStatus,
              position: posArr,
              lookYaw: Number(v.lookYaw ?? 0),
              aiming: Boolean(v.aiming),
              pullRatio: Number(v.pullRatio ?? 0),
              aimYawDeg: Number(v.aimYawDeg ?? 0),
              aimPitchDeg: Number(v.aimPitchDeg ?? 0),
              heldShapeId: v.heldShapeId ? (String(v.heldShapeId) as MaterialStockKey) : null,
              heldMaterialId: v.heldMaterialId ? (String(v.heldMaterialId) as MaterialId) : null,
              lastAction: v.lastAction ? String(v.lastAction) : null,
              seq: Number(v.seq ?? 0),
              lastSeenAt: v.lastSeenAt ? tsToMs(v.lastSeenAt) : (v.updatedAt ? tsToMs(v.updatedAt) : 0),
            };
          });
          setPresenceByTeam((prev) => ({ ...prev, [targetTeamId]: presenceList }));
        } else {
          await getDocFromServer(doc(db, 'users', authUser.uid));
        }
        setFirestoreFromCache(false);
        setSyncErrorActive(false);
        setLastSyncedAtMs(Date.now());
        setPresenceTickMs(Date.now());
        return true;
      } catch {
        setSyncErrorActive(true);
        return false;
      } finally {
        setIsReconnecting(false);
      }
    },
    [authUser, subscribedTeamId],
  );

  // Automatically resync full authoritative snapshot when browser comes back online
  useEffect(() => {
    if (browserOnline && wasOfflineRef.current && authUser && profile) {
      wasOfflineRef.current = false;
      void reconnectAndResync(subscribedTeamId ?? undefined);
    }
  }, [browserOnline, authUser, Boolean(profile), subscribedTeamId, reconnectAndResync]);

  return {
    authUser,
    authReady,
    profile,
    needsProfileSetup,
    authBusy,
    authError,
    setAuthError,
    connected: authReady && Boolean(authUser) && Boolean(profile),
    connectionState,
    isReconnecting,
    lastSyncedAtMs,
    reconnectAndResync,
    teamsHydrated,
    blocksHydratedByTeam,
    resolveExistingTeamId,
    city,
    incomingInvites,
    checkNicknameAvailability,
    registerWithEmail,
    loginWithEmail,
    sendPasswordReset,
    resendVerificationEmail,
    refreshEmailVerification,
    loginWithGoogle,
    completeGoogleProfile,
    logout,
    updateProfile,
    createTeam,
    requestJoinTeam,
    acceptJoinRequest,
    rejectJoinRequest,
    kickMember,
    promoteHelper,
    transferCaptain,
    leaveTeam,
    addSlingshotSlot,
    sendTeamInvite,
    respondToInvite,
    publishTeamPresence,
    setBuildMode,
    setBlueprintId,
    saveCustomBlueprint,
    deleteCustomBlueprint,
    launchBlock,
    syncBlocks,
    reclaimFallenBlock,
    acquireDynamiteLock,
    clearDynamiteLock,
    detonateDynamiteArea,
    detonateDynamite,
    resetTeamProject,
    deleteTeam,
    deleteMyAccountAndData,
    buyMaterialPack,
    claimMilestoneMaterialReward,
    startBuildTimer,
    resolveBuildTimer,
    startCaptainElection,
    castCaptainVote,
    completeHouse,
    toggleLikeTeam,
    voteBestTeam,
    setTargetHouses: setGlobalTargetHouses,
    sendChat,
    refreshPlayersSnapshot,
  };
}
