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
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  AVATARS,
  createDefaultSlingshotSlots,
  createInitialTeamMaterials,
  PLAYER_COLORS,
  SHOP_ITEMS,
} from '../../shared/catalog.ts';
import type {
  BlueprintSlot,
  BuildMode,
  BuildTimer,
  CaptainElection,
  ChatMessage,
  CityState,
  CustomBlueprint,
  DynamiteLockState,
  DynamiteMode,
  JoinRequest,
  MaterialStockKey,
  PlacedBlock3D,
  PlayerProfile,
  PublicPlayer,
  ScoreLogEntry,
  SlingshotSlot,
  TeamData,
  TeamInvite,
  TeamMember,
} from '../../shared/types.ts';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../firebase.ts';

function sanitizeText(input: unknown, maxLen: number): string {
  if (typeof input !== 'string') return '';
  return input.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

function tsToMs(val: unknown): number {
  if (typeof val === 'number') return val;
  if (val instanceof Timestamp) return val.toMillis();
  if (val && typeof (val as { toMillis?: () => number }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  return Date.now();
}

export function mapAuthErrorMessage(err: unknown): string {
  const code = (err as { code?: string })?.code ?? '';
  switch (code) {
    case 'auth/email-already-in-use':
      return 'Этот Email уже зарегистрирован. Переключитесь на вкладку «Вход» или восстановите пароль.';
    case 'auth/invalid-email':
      return 'Некорректный формат Email.';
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
  const [rawTeams, setRawTeams] = useState<Omit<TeamData, 'members' | 'joinRequests' | 'blocks' | 'scoreLogs' | 'customBlueprints'>[]>([]);
  const [rawTeamsLoaded, setRawTeamsLoaded] = useState(false);
  const [membersByTeam, setMembersByTeam] = useState<Record<string, TeamMember[]>>({});
  const [requestsByTeam, setRequestsByTeam] = useState<Record<string, JoinRequest[]>>({});
  const [blocksByTeam, setBlocksByTeam] = useState<Record<string, PlacedBlock3D[]>>({});
  const [customBlueprintsByTeam, setCustomBlueprintsByTeam] = useState<Record<string, CustomBlueprint[]>>({});
  const [scoreLogsByTeam, setScoreLogsByTeam] = useState<Record<string, ScoreLogEntry[]>>({});
  const [teamChats, setTeamChats] = useState<Record<string, ChatMessage[]>>({});
  const [cityChat, setCityChat] = useState<ChatMessage[]>([]);
  const [targetHouses, setTargetHouses] = useState<number>(10);
  const [incomingInvites, setIncomingInvites] = useState<TeamInvite[]>([]);

  const cbRef = useRef({ onBlockLaunched, onTeamBlocksSynced, onBlockReclaimed });
  cbRef.current = { onBlockLaunched, onTeamBlocksSynced, onBlockReclaimed };

  const profileRef = useRef(profile);
  profileRef.current = profile;

  const creatingProfileUidRef = useRef<string | null>(null);
  const prevBlockIdsRef = useRef<Record<string, Set<string>>>({});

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
        setRawTeams([]);
        setRawTeamsLoaded(false);
        setMembersByTeam({});
        setRequestsByTeam({});
        setBlocksByTeam({});
        setCustomBlueprintsByTeam({});
        setScoreLogsByTeam({});
        setTeamChats({});
        setCityChat([]);
        setIncomingInvites([]);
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
      (snap) => {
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
        setProfile({
          id: authUser.uid,
          name: String(d.displayName || authUser.displayName || 'Строитель'),
          email: String(d.email || authUser.email || ''),
          age: Number(d.age) || 18,
          avatarId: String(d.avatarId || 'architect'),
          color: String(d.color || '#7548E8'),
          points: Number(d.points ?? 100),
          level: Number(d.level ?? 1),
          xp: Number(d.xp ?? 0),
          role: d.role === 'admin' ? 'admin' : 'player',
          emailVerified: authUser.emailVerified,
        });
        setNeedsProfileSetup(false);
      },
      (err) => handleFirestoreError(err, OperationType.GET, userPath),
    );
    return () => unsub();
  }, [authReady, authUser]);

  // 3. Online Presence Heartbeat (only once profile exists)
  useEffect(() => {
    if (!authReady || !authUser || !profile) return;
    const pubRef = doc(db, 'publicPlayers', authUser.uid);
    const setOnline = (online: boolean) => {
      updateDoc(pubRef, {
        online,
        lastSeenAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    };
    setOnline(true);
    const onBeforeUnload = () => setOnline(false);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      setOnline(false);
    };
  }, [authReady, authUser, Boolean(profile)]);

  // 4. Core Global Collections (publicPlayers, teams, cityChat, cityMeta, incomingInvites)
  useEffect(() => {
    if (!authReady || !authUser || !profile) return;

    const unsubPlayers = onSnapshot(
      collection(db, 'publicPlayers'),
      (snap) => {
        const list: PublicPlayer[] = snap.docs.map((d) => {
          const v = d.data();
          return {
            uid: String(v.uid || d.id),
            displayName: String(v.displayName || 'Игрок'),
            avatarId: String(v.avatarId || 'architect'),
            color: String(v.color || '#7548E8'),
            points: Number(v.points ?? 100),
            teamId: v.teamId ? String(v.teamId) : null,
            online: Boolean(v.online),
          };
        });
        setPublicPlayers(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'publicPlayers'),
    );

    const unsubTeams = onSnapshot(
      query(collection(db, 'teams'), orderBy('createdAt', 'asc')),
      (snap) => {
        const list = snap.docs.map((d) => {
          const v = d.data();
          const rawMaterials = (v.materials ?? {}) as Record<string, number>;
          const materials = {
            ...createInitialTeamMaterials(),
            ...rawMaterials,
          } as Record<MaterialStockKey, number>;
          return {
            id: String(v.id || d.id),
            name: String(v.name || 'Команда'),
            emblem: String(v.emblem || 'home'),
            color: String(v.color || '#7548E8'),
            captainId: String(v.captainId || ''),
            openJoin: Boolean(v.openJoin),
            plotIndex: Number(v.plotIndex ?? 0),
            score: Number(v.score ?? 0),
            level: Number(v.level ?? 1),
            completedHouse: Boolean(v.completedHouse),
            buildMode: (v.buildMode === 'turn_based' ? 'turn_based' : 'free') as BuildMode,
            currentTurnPlayerId: v.currentTurnPlayerId ? String(v.currentTurnPlayerId) : null,
            blueprintId: String(v.blueprintId || 'cottage'),
            materials,
            slingshotSlots: Array.isArray(v.slingshotSlots)
              ? (v.slingshotSlots as SlingshotSlot[])
              : createDefaultSlingshotSlots(),
            timer: (v.timer as BuildTimer | null) ?? null,
            election: (v.election as CaptainElection | null) ?? null,
            dynamiteLock: (v.dynamiteLock as DynamiteLockState | null) ?? null,
            likes: Array.isArray(v.likes) ? v.likes.map(String) : [],
            votes: Array.isArray(v.votes) ? v.votes.map(String) : [],
            createdAt: tsToMs(v.createdAt),
          };
        });
        setRawTeams(list);
        setRawTeamsLoaded(true);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'teams'),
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
      (err) => handleFirestoreError(err, OperationType.LIST, 'cityChat'),
    );

    const unsubMeta = onSnapshot(
      doc(db, 'cityMeta', 'global'),
      (snap) => {
        if (snap.exists()) {
          const val = Number(snap.data().targetHouses);
          if ([10, 30, 60, 100].includes(val)) setTargetHouses(val);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, 'cityMeta/global'),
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
            slingshotSlotId: String(v.slingshotSlotId || 'slot-se'),
            status: v.status ?? 'pending',
            createdAt: tsToMs(v.createdAt),
          };
        });
        setIncomingInvites(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'invites'),
    );

    return () => {
      unsubPlayers();
      unsubTeams();
      unsubCityChat();
      unsubMeta();
      unsubInvites();
    };
  }, [authReady, authUser, Boolean(profile)]);

  // 5. Subscribe to members, blocks & joinRequests for visible teams (bounded to active teams)
  const teamIdsKey = rawTeams.map((t) => `${t.id}:${t.captainId}`).join('|');
  useEffect(() => {
    if (!authReady || !authUser || !profile || rawTeams.length === 0) return;
    const unsubs: (() => void)[] = [];

    // Always include activeTeamId and any team referenced by current user's publicPlayer record
    const myPubTeamId = publicPlayers.find((p) => p.uid === authUser.uid)?.teamId ?? null;
    const priorityIds = new Set<string>();
    if (activeTeamId) priorityIds.add(activeTeamId);
    if (myPubTeamId) priorityIds.add(myPubTeamId);
    const prioritizedTeams = [
      ...rawTeams.filter((t) => priorityIds.has(t.id)),
      ...rawTeams.filter((t) => !priorityIds.has(t.id)),
    ].slice(0, 48);

    for (const t of prioritizedTeams) {
      const mPath = `teams/${t.id}/members`;
      unsubs.push(
        onSnapshot(
          collection(db, 'teams', t.id, 'members'),
          (snap) => {
            const list: TeamMember[] = snap.docs.map((d) => {
              const v = d.data();
              const pub = publicPlayers.find((p) => p.uid === v.uid);
              return {
                id: String(v.uid || d.id),
                name: String(v.name || 'Участник'),
                avatarId: String(v.avatarId || 'architect'),
                color: String(v.color || '#7548E8'),
                role: v.role ?? 'member',
                slingshotSlotId: String(v.slingshotSlotId || 'slot-sw'),
                score: Number(v.score ?? 0),
                blocksLaunched: Number(v.blocksLaunched ?? 0),
                blocksOnPlot: Number(v.blocksOnPlot ?? 0),
                accuracyHits: Number(v.accuracyHits ?? 0),
                online: pub ? pub.online : v.uid === authUser.uid,
              };
            });
            setMembersByTeam((prev) => ({ ...prev, [t.id]: list }));
          },
          (err) => handleFirestoreError(err, OperationType.LIST, mPath),
        ),
      );

      const bPath = `teams/${t.id}/blocks`;
      unsubs.push(
        onSnapshot(
          collection(db, 'teams', t.id, 'blocks'),
          (snap) => {
            const list: PlacedBlock3D[] = snap.docs.map((d) => {
              const v = d.data();
              const rawScale = Array.isArray(v.scale) && v.scale.length === 3
                ? ([Number(v.scale[0]) || 1, Number(v.scale[1]) || 1, Number(v.scale[2]) || 1] as [number, number, number])
                : undefined;
              return {
                id: String(v.id || d.id),
                teamId: t.id,
                shapeId: v.shapeId,
                materialId: v.materialId,
                position: v.position as [number, number, number],
                quaternion: v.quaternion as [number, number, number, number],
                ...(rawScale ? { scale: rawScale } : {}),
                velocity: v.velocity as [number, number, number] | undefined,
                ownerId: String(v.ownerId || ''),
                ownerName: String(v.ownerName || 'Игрок'),
                ownerColor: String(v.ownerColor || '#7548E8'),
                settled: Boolean(v.settled),
                onPlot: Boolean(v.onPlot),
                isFoundation: Boolean(v.isFoundation),
                magnetLinks: Array.isArray(v.magnetLinks) ? v.magnetLinks.map(String) : [],
                blueprintSlotId: v.blueprintSlotId ? String(v.blueprintSlotId) : null,
                accuracyBonus: Number(v.accuracyBonus ?? 0),
                createdAt: tsToMs(v.createdAt),
              };
            });

            // Detect remote launches & removals for live 3D physics sync
            const prevIds = prevBlockIdsRef.current[t.id];
            const nextIds = new Set(list.map((b) => b.id));
            if (prevIds) {
              for (const blk of list) {
                if (!prevIds.has(blk.id) && blk.ownerId !== authUser.uid) {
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
            cbRef.current.onTeamBlocksSynced?.(t.id, list);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, bPath),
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
          (err) => handleFirestoreError(err, OperationType.LIST, cbPath),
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
          (err) => handleFirestoreError(err, OperationType.LIST, jrPath),
        ),
      );
    }

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [authReady, authUser, Boolean(profile), teamIdsKey, activeTeamId]);

  // 6. Active Team ScoreLogs & TeamChat
  const myTeamIdFromMembers = useMemo(() => {
    if (!authUser) return null;
    for (const [tid, mems] of Object.entries(membersByTeam)) {
      if (mems.some((m) => m.id === authUser.uid)) return tid;
    }
    return null;
  }, [membersByTeam, authUser]);

  const subscribedTeamId = activeTeamId ?? myTeamIdFromMembers;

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
      (err) => handleFirestoreError(err, OperationType.LIST, logsPath),
    );

    const isMemberOfSub = (membersByTeam[subscribedTeamId] ?? []).some((m) => m.id === authUser.uid);
    let unsubChat: (() => void) | null = null;
    if (isMemberOfSub) {
      const chatPath = `teams/${subscribedTeamId}/chat`;
      unsubChat = onSnapshot(
        query(
          collection(db, 'teams', subscribedTeamId, 'chat'),
          where('teamId', '==', subscribedTeamId),
          where('channel', '==', 'team'),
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
        (err) => handleFirestoreError(err, OperationType.LIST, chatPath),
      );
    }

    return () => {
      unsubLogs();
      unsubChat?.();
    };
  }, [authReady, authUser, Boolean(profile), subscribedTeamId, membersByTeam[subscribedTeamId ?? '']?.length]);

  const teamsHydrated = useMemo(() => {
    if (!authReady || !authUser || !profile) return false;
    if (!rawTeamsLoaded) return false;
    if (rawTeams.length === 0) return true;
    return rawTeams.slice(0, 48).every((t) => Array.isArray(membersByTeam[t.id]));
  }, [authReady, authUser, Boolean(profile), rawTeamsLoaded, rawTeams, membersByTeam]);

  // Verify existing team membership from live state + Firestore directly before ever creating a new plot
  const resolveExistingTeamId = useCallback(async (): Promise<string | null> => {
    if (myTeamIdFromMembers) return myTeamIdFromMembers;
    const uid = authUser?.uid;
    if (!uid) return null;

    // Check publicPlayers cache & Firestore doc
    const cachedPubTeamId = publicPlayers.find((p) => p.uid === uid)?.teamId ?? null;
    if (cachedPubTeamId) {
      const mSnap = await getDoc(doc(db, 'teams', cachedPubTeamId, 'members', uid)).catch(() => null);
      if (mSnap?.exists()) return cachedPubTeamId;
    }

    try {
      const pubSnap = await getDoc(doc(db, 'publicPlayers', uid));
      const pubTeamId = pubSnap.exists() ? (pubSnap.data()?.teamId as string | null) : null;
      if (pubTeamId) {
        const mSnap = await getDoc(doc(db, 'teams', pubTeamId, 'members', uid)).catch(() => null);
        if (mSnap?.exists()) return pubTeamId;
      }

      const teamsSnap = await getDocs(collection(db, 'teams'));
      const candidates = teamsSnap.docs;
      // Fast check captainId first
      const captainMatch = candidates.find((d) => d.data()?.captainId === uid);
      if (captainMatch) return captainMatch.id;

      // Check member docs in parallel batches
      const checks = await Promise.all(
        candidates.slice(0, 48).map(async (d) => {
          const mSnap = await getDoc(doc(db, 'teams', d.id, 'members', uid)).catch(() => null);
          return mSnap?.exists() ? d.id : null;
        }),
      );
      return checks.find((id): id is string => Boolean(id)) ?? null;
    } catch {
      return myTeamIdFromMembers ?? null;
    }
  }, [myTeamIdFromMembers, authUser, publicPlayers]);

  // Combine CityState seamlessly
  const city: CityState = useMemo(() => {
    const pubOnlineMap = new Map(publicPlayers.map((p) => [p.uid, p.online]));
    const teams: TeamData[] = rawTeams.map((t) => {
      const members = (membersByTeam[t.id] ?? []).map((m) => ({
        ...m,
        online: pubOnlineMap.get(m.id) ?? m.online,
      }));
      return {
        ...t,
        members,
        joinRequests: requestsByTeam[t.id] ?? [],
        blocks: blocksByTeam[t.id] ?? [],
        scoreLogs: scoreLogsByTeam[t.id] ?? [],
        customBlueprints: customBlueprintsByTeam[t.id] ?? [],
      };
    });
    return {
      teams,
      targetHouses,
      cityChat,
      teamChats,
      onlinePlayers: publicPlayers,
    };
  }, [rawTeams, membersByTeam, requestsByTeam, blocksByTeam, scoreLogsByTeam, customBlueprintsByTeam, targetHouses, cityChat, teamChats, publicPlayers]);

  // --- AUTH ACTIONS ---
  const createAccountRecords = async (
    uid: string,
    params: { displayName: string; email: string; age: number; avatarId: string; color: string },
  ) => {
    const userRef = doc(db, 'users', uid);
    const pubRef = doc(db, 'publicPlayers', uid);

    let existingUserSnap;
    let existingPubSnap;
    try {
      [existingUserSnap, existingPubSnap] = await Promise.all([getDoc(userRef), getDoc(pubRef)]);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `users/${uid}`);
    }

    // Never recreate existing profile or re-grant the 100-point starter bonus on repeat sign-in
    if (existingUserSnap.exists()) {
      if (!existingPubSnap.exists()) {
        const d = existingUserSnap.data();
        try {
          await setDoc(pubRef, {
            uid,
            displayName: String(d.displayName || 'Строитель'),
            avatarId: String(d.avatarId || 'architect'),
            color: String(d.color || '#7548E8'),
            points: Number(d.points ?? 100),
            teamId: null,
            online: true,
            lastSeenAt: serverTimestamp(),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `publicPlayers/${uid}`);
        }
      }
      return false;
    }

    const cleanName = sanitizeText(params.displayName, 24);
    const finalName = cleanName.length >= 2 ? cleanName : 'Строитель';
    const cleanEmail = sanitizeText(params.email, 120);
    const safeAge = Math.max(6, Math.min(120, Math.round(Number(params.age) || 18)));
    const safeAvatar = AVATARS.some((a) => a.id === params.avatarId) ? params.avatarId : 'architect';
    const safeColor = PLAYER_COLORS.includes(params.color) ? params.color : PLAYER_COLORS[0];

    const batch = writeBatch(db);
    batch.set(userRef, {
      uid,
      displayName: finalName,
      email: cleanEmail.length >= 3 ? cleanEmail : `${uid}@stroyka.local`,
      age: safeAge,
      avatarId: safeAvatar,
      color: safeColor,
      points: 100,
      level: 1,
      xp: 0,
      role: 'player',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    if (!existingPubSnap.exists()) {
      batch.set(pubRef, {
        uid,
        displayName: finalName,
        avatarId: safeAvatar,
        color: safeColor,
        points: 100,
        teamId: null,
        online: true,
        lastSeenAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    try {
      await batch.commit();
      return true;
    } catch (err) {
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
        const cleanName = sanitizeText(params.displayName, 24);
        if (cleanName.length < 2) {
          throw new Error('Никнейм должен содержать минимум 2 символа.');
        }
        const ageNum = Number(params.age);
        if (!Number.isFinite(ageNum) || ageNum < 6 || ageNum > 120) {
          throw new Error('Укажите возраст от 6 до 120 лет.');
        }
        const trimmedEmail = params.email.trim();
        if (!trimmedEmail || !trimmedEmail.includes('@')) {
          throw new Error('Укажите корректный Email.');
        }
        if (params.password.length < 6) {
          throw new Error('Пароль должен содержать минимум 6 символов.');
        }

        const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, params.password);
        creatingProfileUidRef.current = cred.user.uid;

        await updateAuthProfile(cred.user, { displayName: cleanName }).catch(() => {});

        await createAccountRecords(cred.user.uid, {
          displayName: cleanName,
          email: cred.user.email || trimmedEmail,
          age: ageNum,
          avatarId: params.avatarId,
          color: params.color,
        });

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
      if (!trimmedEmail) throw new Error('Введите Email.');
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
      if (!trimmedEmail || !trimmedEmail.includes('@')) {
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
      setAuthError(mapAuthErrorMessage(err));
      throw err;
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
        const cleanName = sanitizeText(params.displayName, 24);
        if (cleanName.length < 2) {
          throw new Error('Никнейм должен содержать минимум 2 символа.');
        }
        const ageNum = Number(params.age);
        if (!Number.isFinite(ageNum) || ageNum < 6 || ageNum > 120) {
          throw new Error('Укажите возраст от 6 до 120 лет.');
        }
        await updateAuthProfile(auth.currentUser, { displayName: cleanName }).catch(() => {});
        await createAccountRecords(auth.currentUser.uid, {
          ...params,
          displayName: cleanName,
          email: auth.currentUser.email || params.email,
          age: ageNum,
        });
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
    await signOut(auth);
  }, []);

  const updateProfile = useCallback(async (next: Partial<Pick<PlayerProfile, 'name' | 'age' | 'avatarId' | 'color'>>) => {
    const cur = profileRef.current;
    if (!cur) return;
    const displayName = sanitizeText(next.name ?? cur.name, 24);
    const finalName = displayName.length >= 2 ? displayName : cur.name;
    const age = Math.max(6, Math.min(120, Math.round(Number(next.age ?? cur.age))));
    const avatarId = next.avatarId ?? cur.avatarId;
    const color = next.color ?? cur.color;

    if (auth.currentUser && finalName !== cur.name) {
      void updateAuthProfile(auth.currentUser, { displayName: finalName }).catch(() => {});
    }

    const batch = writeBatch(db);
    batch.update(doc(db, 'users', cur.id), {
      displayName: finalName,
      age,
      avatarId,
      color,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'publicPlayers', cur.id), {
      displayName: finalName,
      avatarId,
      color,
      updatedAt: serverTimestamp(),
    });
    if (myTeamIdFromMembers) {
      batch.update(doc(db, 'teams', myTeamIdFromMembers, 'members', cur.id), {
        name: finalName,
        avatarId,
        color,
        updatedAt: serverTimestamp(),
      });
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${cur.id}`);
    }
  }, [myTeamIdFromMembers]);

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
      const team = city.teams.find((t) => t.id === teamId);
      if (!team) return;
      const batch = writeBatch(db);
      batch.delete(doc(db, 'teams', teamId, 'members', p.id));
      batch.update(doc(db, 'publicPlayers', p.id), {
        teamId: null,
        updatedAt: serverTimestamp(),
      });

      const remaining = team.members.filter((m) => m.id !== p.id);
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
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `teams/${teamId}/members/${p.id}`);
      }
    },
    [city.teams],
  );

  const createTeam = useCallback(
    async (params: {
      name: string;
      emblem: string;
      color: string;
      openJoin: boolean;
      blueprintId?: string;
      buildMode?: BuildMode;
    }): Promise<string> => {
      const p = profileRef.current;
      if (!p) throw new Error('Войдите в аккаунт.');
      if (myTeamIdFromMembers) {
        await leaveTeam(myTeamIdFromMembers);
      }
      const teamId = `team-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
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
      const usedPlots = new Set(city.teams.map((t) => t.plotIndex));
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
        name,
        emblem,
        color,
        captainId: p.id,
        openJoin: openJoinVal,
        plotIndex: nextPlot,
        score: 0,
        level: 1,
        completedHouse: false,
        buildMode: chosenBuildMode,
        currentTurnPlayerId: p.id,
        blueprintId: chosenBlueprint,
        materials: initialMaterials,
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
      setRawTeams((prev) => {
        if (prev.some((t) => t.id === teamId)) return prev;
        return [
          ...prev,
          {
            id: teamId,
            name,
            emblem,
            color,
            captainId: p.id,
            openJoin: openJoinVal,
            plotIndex: nextPlot,
            score: 0,
            level: 1,
            completedHouse: false,
            buildMode: chosenBuildMode,
            currentTurnPlayerId: p.id,
            blueprintId: chosenBlueprint,
            materials: initialMaterials,
            slingshotSlots: slots,
            timer: null,
            election: null,
            dynamiteLock: null,
            likes: [],
            votes: [],
            createdAt: nowMs,
          },
        ];
      });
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
    },
    [city.teams, myTeamIdFromMembers, leaveTeam],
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
        const freeSlot = target.slingshotSlots.find((s) => !s.playerId);
        if (!freeSlot) {
          return 'Все рогатки команды заняты — капитан может добавить новую позицию.';
        }
        if (myTeamIdFromMembers) {
          await leaveTeam(myTeamIdFromMembers);
        }
        const batch = writeBatch(db);
        const updatedSlots = target.slingshotSlots.map((s) =>
          s.id === freeSlot.id ? { ...s, playerId: p.id } : s,
        );
        const nextTurnPlayerId = target.currentTurnPlayerId ?? p.id;
        batch.update(doc(db, 'teams', teamId), {
          slingshotSlots: updatedSlots,
          currentTurnPlayerId: nextTurnPlayerId,
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'teams', teamId, 'members', p.id), {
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
        batch.update(doc(db, 'publicPlayers', p.id), {
          teamId,
          updatedAt: serverTimestamp(),
        });
        if (target.joinRequests.some((r) => r.playerId === p.id)) {
          batch.delete(doc(db, 'teams', teamId, 'joinRequests', p.id));
        }
        try {
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `teams/${teamId}/members/${p.id}`);
        }

        // Optimistically update local membership so Arena loads immediately as an active player
        setRawTeams((prev) =>
          prev.map((t) =>
            t.id === teamId
              ? { ...t, slingshotSlots: updatedSlots, currentTurnPlayerId: nextTurnPlayerId }
              : t,
          ),
        );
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
                slingshotSlotId: freeSlot.id,
                score: safeMemberScore,
                blocksLaunched: 0,
                blocksOnPlot: 0,
                accuracyHits: 0,
                online: true,
              },
            ],
          };
        });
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
      if (team.members.some((m) => m.id === playerId)) {
        await deleteDoc(doc(db, 'teams', teamId, 'joinRequests', playerId)).catch(() => {});
        return;
      }
      const freeSlot = team.slingshotSlots.find((s) => !s.playerId);
      if (!freeSlot) {
        throw new Error('Все рогатки команды заняты — добавьте ещё одну позицию.');
      }

      const safeReqName = req.playerName.trim().length >= 2 ? sanitizeText(req.playerName, 24) : 'Участник';
      const batch = writeBatch(db);
      const updatedSlots = team.slingshotSlots.map((s) =>
        s.id === freeSlot.id ? { ...s, playerId } : s,
      );
      batch.update(doc(db, 'teams', teamId), {
        slingshotSlots: updatedSlots,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'teams', teamId, 'members', playerId), {
        uid: playerId,
        teamId,
        name: safeReqName,
        avatarId: req.avatarId,
        color: req.color,
        role: 'member',
        slingshotSlotId: freeSlot.id,
        score: 100,
        blocksLaunched: 0,
        blocksOnPlot: 0,
        accuracyHits: 0,
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.delete(doc(db, 'teams', teamId, 'joinRequests', playerId));
      try {
        await batch.commit();
      } catch (err) {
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
      const team = city.teams.find((t) => t.id === teamId);
      if (!team) return;
      const batch = writeBatch(db);
      batch.delete(doc(db, 'teams', teamId, 'members', playerId));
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

      const team = city.teams.find((t) => t.id === invite.teamId);
      if (!team) return;
      if (myTeamIdFromMembers && myTeamIdFromMembers !== invite.teamId) {
        await leaveTeam(myTeamIdFromMembers);
      }

      const preferredSlot =
        team.slingshotSlots.find((s) => s.id === invite.slingshotSlotId && !s.playerId) ??
        team.slingshotSlots.find((s) => !s.playerId);
      if (!preferredSlot) return;

      const updatedSlots = team.slingshotSlots.map((s) =>
        s.id === preferredSlot.id ? { ...s, playerId: p.id } : s,
      );
      const batch = writeBatch(db);
      batch.update(doc(db, 'teams', invite.teamId, 'invites', invite.id), {
        status: 'accepted',
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'teams', invite.teamId), {
        slingshotSlots: updatedSlots,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'teams', invite.teamId, 'members', p.id), {
        uid: p.id,
        teamId: invite.teamId,
        name: p.name,
        avatarId: p.avatarId,
        color: p.color,
        role: 'member',
        slingshotSlotId: preferredSlot.id,
        score: p.points,
        blocksLaunched: 0,
        blocksOnPlot: 0,
        accuracyHits: 0,
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'publicPlayers', p.id), {
        teamId: invite.teamId,
        updatedAt: serverTimestamp(),
      });
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `teams/${invite.teamId}/invites/${invite.id}`);
      }
    },
    [city.teams, myTeamIdFromMembers, leaveTeam],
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

  const launchBlock = useCallback(
    async (block: PlacedBlock3D) => {
      const p = profileRef.current;
      const team = city.teams.find((t) => t.id === block.teamId);
      if (!p || !team) return;

      const curStock = team.materials[block.shapeId] ?? 0;
      if (curStock <= 0) return;

      const member = team.members.find((m) => m.id === p.id);
      const nextMaterials = { ...team.materials, [block.shapeId]: Math.max(0, curStock - 1) };

      let nextTurn = team.currentTurnPlayerId;
      if (team.buildMode === 'turn_based' && team.members.length > 0) {
        const idx = team.members.findIndex((m) => m.id === p.id);
        const nextIdx = (idx + 1) % team.members.length;
        nextTurn = team.members[nextIdx].id;
      }

      const launchPts = 15;
      const nextTeamScore = team.score + launchPts;

      const batch = writeBatch(db);
      batch.set(doc(db, 'teams', team.id, 'blocks', block.id), {
        id: block.id,
        teamId: team.id,
        shapeId: block.shapeId,
        materialId: block.materialId,
        position: block.position,
        quaternion: block.quaternion,
        ...(block.scale ? { scale: block.scale } : {}),
        ownerId: p.id,
        ownerName: p.name,
        ownerColor: p.color,
        settled: false,
        onPlot: false,
        isFoundation: Boolean(block.isFoundation),
        magnetLinks: [],
        blueprintSlotId: block.blueprintSlotId ?? null,
        accuracyBonus: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.update(doc(db, 'teams', team.id), {
        materials: nextMaterials,
        currentTurnPlayerId: nextTurn,
        score: nextTeamScore,
        level: 1 + Math.floor(nextTeamScore / 250),
        updatedAt: serverTimestamp(),
      });

      if (member) {
        batch.update(doc(db, 'teams', team.id, 'members', p.id), {
          blocksLaunched: member.blocksLaunched + 1,
          score: member.score + launchPts,
          updatedAt: serverTimestamp(),
        });
      }

      batch.update(doc(db, 'users', p.id), {
        points: p.points + launchPts,
        xp: p.xp + launchPts,
        level: 1 + Math.floor((p.xp + launchPts) / 250),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'publicPlayers', p.id), {
        points: p.points + launchPts,
        updatedAt: serverTimestamp(),
      });

      writeScoreLog(batch, team.id, p.id, p.name, launchPts, 'Запуск строительного блока', 'launch');

      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `teams/${team.id}/blocks/${block.id}`);
      }
    },
    [city.teams],
  );

  const syncBlocks = useCallback(
    async (teamId: string, updates: PlacedBlock3D[]) => {
      const p = profileRef.current;
      const team = city.teams.find((t) => t.id === teamId);
      if (!p || !team || updates.length === 0) return;

      const byId = new Map(team.blocks.map((b) => [b.id, b]));
      const batch = writeBatch(db);
      let teamDelta = 0;
      const ownerDeltas: Record<string, { name: string; scoreDelta: number; plotCount: number; accCount: number }> = {};

      let wroteAny = false;
      for (const u of updates) {
        const existing = byId.get(u.id);
        if (!existing) continue;
        wroteAny = true;

        let newAccuracyBonus = existing.accuracyBonus ?? 0;
        let newlyLanded = false;
        if (!existing.onPlot && u.onPlot) {
          newlyLanded = true;
          const accPts = u.accuracyBonus ?? 0;
          newAccuracyBonus = accPts;
          const totalBlockReward = 25 + accPts;
          teamDelta += totalBlockReward;
          const rec = ownerDeltas[existing.ownerId] ?? {
            name: existing.ownerName,
            scoreDelta: 0,
            plotCount: 0,
            accCount: 0,
          };
          rec.scoreDelta += totalBlockReward;
          rec.plotCount += 1;
          if (accPts > 0) rec.accCount += 1;
          ownerDeltas[existing.ownerId] = rec;

          if (accPts > 0) {
            writeScoreLog(
              batch,
              teamId,
              existing.ownerId,
              existing.ownerName,
              accPts,
              'Точное попадание в чертёж!',
              'accuracy',
            );
          } else {
            writeScoreLog(
              batch,
              teamId,
              existing.ownerId,
              existing.ownerName,
              25,
              'Блок закреплён на площадке',
              'blueprint',
            );
          }
        }

        batch.update(doc(db, 'teams', teamId, 'blocks', u.id), {
          position: u.position,
          quaternion: u.quaternion,
          settled: u.settled,
          onPlot: u.onPlot,
          isFoundation: Boolean(u.isFoundation),
          magnetLinks: (u.magnetLinks ?? []).slice(0, 12),
          blueprintSlotId: u.blueprintSlotId ?? existing.blueprintSlotId ?? null,
          accuracyBonus: newlyLanded ? newAccuracyBonus : existing.accuracyBonus ?? 0,
          updatedAt: serverTimestamp(),
        });
      }

      if (!wroteAny) return;

      if (teamDelta > 0) {
        const nextScore = team.score + teamDelta;
        batch.update(doc(db, 'teams', teamId), {
          score: nextScore,
          level: 1 + Math.floor(nextScore / 250),
          updatedAt: serverTimestamp(),
        });
        for (const [ownerId, delta] of Object.entries(ownerDeltas)) {
          const m = team.members.find((mem) => mem.id === ownerId);
          if (m) {
            batch.update(doc(db, 'teams', teamId, 'members', ownerId), {
              blocksOnPlot: m.blocksOnPlot + delta.plotCount,
              accuracyHits: m.accuracyHits + delta.accCount,
              score: m.score + delta.scoreDelta,
              updatedAt: serverTimestamp(),
            });
          }
          if (ownerId === p.id) {
            const cappedGain = Math.min(500, delta.scoreDelta);
            batch.update(doc(db, 'users', p.id), {
              points: p.points + cappedGain,
              xp: p.xp + cappedGain,
              updatedAt: serverTimestamp(),
            });
            batch.update(doc(db, 'publicPlayers', p.id), {
              points: p.points + cappedGain,
              updatedAt: serverTimestamp(),
            });
          }
        }
      }

      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `teams/${teamId}/blocks`);
      }
    },
    [city.teams],
  );

  const reclaimFallenBlock = useCallback(
    async (teamId: string, blockId: string) => {
      const team = city.teams.find((t) => t.id === teamId);
      const blk = team?.blocks.find((b) => b.id === blockId);
      if (!team || !blk || blk.onPlot) return;

      const batch = writeBatch(db);
      batch.delete(doc(db, 'teams', teamId, 'blocks', blockId));
      const nextMaterials = {
        ...team.materials,
        [blk.shapeId]: (team.materials[blk.shapeId] ?? 0) + 1,
      };
      batch.update(doc(db, 'teams', teamId), {
        materials: nextMaterials,
        updatedAt: serverTimestamp(),
      });
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `teams/${teamId}/blocks/${blockId}`);
      }
    },
    [city.teams],
  );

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
      const team = city.teams.find((t) => t.id === teamId);
      if (!p || !team) return false;
      const now = Date.now();
      if (team.dynamiteLock?.active && team.dynamiteLock.expiresAtMs > now) {
        return false;
      }
      const lockPayload: DynamiteLockState = {
        active: true,
        mode: params.mode,
        actorId: p.id,
        actorName: p.name,
        targetBlockIds: params.targetBlockIds.slice(0, 64),
        targetPos: params.targetPos,
        radius: params.radius,
        startedAtMs: now,
        expiresAtMs: now + (params.durationMs ?? 2800),
      };
      try {
        await updateDoc(doc(db, 'teams', teamId), {
          dynamiteLock: lockPayload,
          updatedAt: serverTimestamp(),
        });
        return true;
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `teams/${teamId}`);
      }
    },
    [city.teams],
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

  // Dynamite: supports both 'precision' (1 block) and 'throw' (all blocks in blast radius)
  const detonateDynamiteArea = useCallback(
    async (
      teamId: string,
      blockIds: string[],
      mode: DynamiteMode,
      reason?: string,
    ): Promise<boolean> => {
      const p = profileRef.current;
      const team = city.teams.find((t) => t.id === teamId);
      if (!p || !team) return false;
      const dynCount = team.materials.dynamite ?? 0;
      if (dynCount <= 0) return false;

      const existingIds = new Set(team.blocks.map((b) => b.id));
      const validIds = Array.from(new Set(blockIds)).filter((id) => existingIds.has(id));
      if (mode === 'precision' && validIds.length === 0) return false;

      const batch = writeBatch(db);
      for (const bid of validIds) {
        batch.delete(doc(db, 'teams', teamId, 'blocks', bid));
      }
      batch.update(doc(db, 'teams', teamId), {
        materials: { ...team.materials, dynamite: Math.max(0, dynCount - 1) },
        dynamiteLock: null,
        updatedAt: serverTimestamp(),
      });
      const logMsg =
        reason ??
        (mode === 'precision'
          ? 'Динамит (дрон): точечное удаление 1 блока'
          : `Динамит (бросок): разрушено блоков — ${validIds.length}`);
      writeScoreLog(batch, teamId, p.id, p.name, 0, logMsg, 'dynamite');
      try {
        await batch.commit();
        return true;
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `teams/${teamId}/blocks`);
      }
    },
    [city.teams],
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

      const batch = writeBatch(db);
      batch.update(doc(db, 'teams', teamId), {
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

  // Captain-only: Delete the entire team and subcollections cleanly
  const deleteTeam = useCallback(
    async (teamId: string): Promise<void> => {
      const p = profileRef.current;
      const team = city.teams.find((t) => t.id === teamId);
      if (!p || !team) throw new Error('Команда не найдена.');
      if (team.captainId !== p.id) {
        throw new Error('Только капитан может удалить команду.');
      }

      const subNames = ['blocks', 'joinRequests', 'invites', 'chat', 'scoreLogs', 'customBlueprints'] as const;
      const refsToDelete = [];
      for (const sub of subNames) {
        const snap = await getDocs(collection(db, 'teams', teamId, sub));
        for (const d of snap.docs) refsToDelete.push(d.ref);
      }
      const membersSnap = await getDocs(collection(db, 'teams', teamId, 'members'));
      for (const d of membersSnap.docs) {
        if (d.id !== p.id) refsToDelete.push(d.ref);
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
      finalBatch.delete(doc(db, 'teams', teamId, 'members', p.id));
      finalBatch.delete(doc(db, 'teams', teamId));

      try {
        await finalBatch.commit();
        setRawTeams((prev) => prev.filter((t) => t.id !== teamId));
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
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `teams/${teamId}`);
      }
    },
    [city.teams],
  );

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

        // 1. Handle team membership / captaincy / solo team cleanup
        const currentTeam = city.teams.find((t) => t.members.some((m) => m.id === uid));
        if (currentTeam) {
          if (currentTeam.captainId === uid && currentTeam.members.length <= 1) {
            await deleteTeam(currentTeam.id);
          } else {
            await leaveTeam(currentTeam.id);
          }
        }

        // 2. Remove pending joinRequests, likes/votes, invites, and anonymize remaining blocks
        for (const t of city.teams) {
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
          const myTeamChatSnap = await getDocs(
            query(collection(db, 'teams', t.id, 'chat'), where('playerId', '==', uid)),
          ).catch(() => null);
          if (myTeamChatSnap) {
            for (const d of myTeamChatSnap.docs) {
              await deleteDoc(d.ref).catch(() => {});
            }
          }
        }

        // 3. Delete incoming/outgoing pending invites
        for (const inv of incomingInvites) {
          await deleteDoc(doc(db, 'teams', inv.teamId, 'invites', inv.id)).catch(() => {});
        }

        // 4. Delete user's own global cityChat messages
        const cityChatSnap = await getDocs(
          query(collection(db, 'cityChat'), where('playerId', '==', uid)),
        ).catch(() => null);
        if (cityChatSnap) {
          for (const d of cityChatSnap.docs) {
            await deleteDoc(d.ref).catch(() => {});
          }
        }

        // 5. Delete personal profile & public player card
        const finalBatch = writeBatch(db);
        finalBatch.delete(doc(db, 'users', uid));
        finalBatch.delete(doc(db, 'publicPlayers', uid));
        await finalBatch.commit();

        // 6. Permanently delete account from Firebase Authentication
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
    async (teamId: string, key: MaterialStockKey): Promise<{ ok: boolean; message: string }> => {
      const p = profileRef.current;
      const team = city.teams.find((t) => t.id === teamId);
      const item = SHOP_ITEMS.find((i) => i.key === key);
      if (!p || !team || !item) return { ok: false, message: 'Товар не найден.' };

      const member = team.members.find((m) => m.id === p.id);
      const spendablePoints = member ? Math.min(p.points, member.score) : p.points;
      if (spendablePoints < item.price) {
        return { ok: false, message: `Недостаточно баллов (нужно ${item.price}).` };
      }

      const batch = writeBatch(db);
      batch.update(doc(db, 'teams', teamId), {
        materials: {
          ...team.materials,
          [key]: (team.materials[key] ?? 0) + item.packSize,
        },
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'users', p.id), {
        points: Math.max(0, p.points - item.price),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'publicPlayers', p.id), {
        points: Math.max(0, p.points - item.price),
        updatedAt: serverTimestamp(),
      });
      if (member) {
        batch.update(doc(db, 'teams', teamId, 'members', p.id), {
          score: Math.max(0, member.score - item.price),
          updatedAt: serverTimestamp(),
        });
      }
      writeScoreLog(
        batch,
        teamId,
        p.id,
        p.name,
        -item.price,
        `Покупка: ${item.name} (+${item.packSize} шт.)`,
        'shop',
      );
      try {
        await batch.commit();
        return { ok: true, message: `Куплено: ${item.name} (+${item.packSize} шт.)` };
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `teams/${teamId}`);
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

  return {
    authUser,
    authReady,
    profile,
    needsProfileSetup,
    authBusy,
    authError,
    setAuthError,
    connected: authReady && Boolean(authUser) && Boolean(profile),
    teamsHydrated,
    resolveExistingTeamId,
    city,
    incomingInvites,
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
