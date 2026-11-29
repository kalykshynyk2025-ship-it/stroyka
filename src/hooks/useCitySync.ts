import { useCallback, useEffect, useRef, useState } from 'react';
import { createInitialCityState } from '../../shared/cityDefaults.ts';
import type {
  ChatMessage,
  CityState,
  PlacedBlock3D,
  PlayerProfile,
  TeamData,
} from '../../shared/types.ts';

const CITY_STORAGE_KEY = 'bashnya_city_state_v2';
const BROADCAST_CHANNEL_NAME = 'bashnya_city_sync_v2';

function sanitizeText(input: unknown, maxLen: number): string {
  if (typeof input !== 'string') return '';
  return input.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

function loadLocalCityState(player: PlayerProfile): CityState {
  const fallback = createInitialCityState();
  try {
    if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(CITY_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<CityState>;
        if (parsed && Array.isArray(parsed.teams) && parsed.teams.length > 0) {
          const teamChats = parsed.teamChats ?? {};
          const cityChat = Array.isArray(parsed.cityChat)
            ? parsed.cityChat
            : fallback.cityChat;
          const myTeam = parsed.teams.find((t) =>
            t.members.some((m) => m.id === player.id),
          );
          return {
            teams: parsed.teams,
            targetHouses: parsed.targetHouses ?? 10,
            cityChat,
            teamChats,
            onlinePlayers: [
              {
                id: player.id,
                name: player.name,
                avatarId: player.avatarId,
                color: player.color,
                teamId: myTeam ? myTeam.id : null,
              },
            ],
          };
        }
      }
    }
  } catch {
    // ignore storage read errors
  }

  return {
    ...fallback,
    onlinePlayers: [
      {
        id: player.id,
        name: player.name,
        avatarId: player.avatarId,
        color: player.color,
        teamId: null,
      },
    ],
  };
}

function persistLocalCityState(state: CityState) {
  try {
    if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
      localStorage.setItem(CITY_STORAGE_KEY, JSON.stringify(state));
    }
  } catch {
    // ignore storage quota errors
  }
}

interface UseCitySyncOptions {
  player: PlayerProfile;
  onBlockLaunched?: (teamId: string, block: PlacedBlock3D) => void;
  onTeamBlocksSynced?: (teamId: string, blocks: PlacedBlock3D[]) => void;
  onBlockReclaimed?: (teamId: string, blockId: string) => void;
}

export function useCitySync({
  player,
  onBlockLaunched,
  onTeamBlocksSynced,
  onBlockReclaimed,
}: UseCitySyncOptions) {
  const [city, setCity] = useState<CityState>(() => loadLocalCityState(player));
  const [connected, setConnected] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const bcRef = useRef<BroadcastChannel | null>(null);
  const hasBackendRef = useRef(false);
  const playerRef = useRef(player);
  playerRef.current = player;

  const cbRef = useRef({ onBlockLaunched, onTeamBlocksSynced, onBlockReclaimed });
  cbRef.current = { onBlockLaunched, onTeamBlocksSynced, onBlockReclaimed };

  // Keep player's online entry & member appearance synced locally
  useEffect(() => {
    setCity((prev) => {
      const teams = prev.teams.map((t) => ({
        ...t,
        members: t.members.map((m) =>
          m.id === player.id
            ? {
                ...m,
                name: player.name,
                avatarId: player.avatarId,
                color: player.color,
                online: true,
              }
            : m,
        ),
      }));
      const myTeam = teams.find((t) => t.members.some((m) => m.id === player.id));
      const others = prev.onlinePlayers.filter((op) => op.id !== player.id);
      const next: CityState = {
        ...prev,
        teams,
        onlinePlayers: [
          ...others,
          {
            id: player.id,
            name: player.name,
            avatarId: player.avatarId,
            color: player.color,
            teamId: myTeam ? myTeam.id : null,
          },
        ],
      };
      if (!hasBackendRef.current) persistLocalCityState(next);
      return next;
    });
  }, [player.id, player.name, player.avatarId, player.color]);

  // Cross-tab BroadcastChannel sync for serverless/Vercel standalone mode
  useEffect(() => {
    if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return;
    const bc = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
    bcRef.current = bc;
    bc.onmessage = (ev) => {
      if (hasBackendRef.current) return;
      const msg = ev.data;
      if (!msg || typeof msg.type !== 'string') return;
      if (msg.type === 'city:state' && msg.city) {
        setCity(msg.city);
      } else if (msg.type === 'block:launched') {
        cbRef.current.onBlockLaunched?.(msg.teamId, msg.block);
      } else if (msg.type === 'team:blocks_synced') {
        cbRef.current.onTeamBlocksSynced?.(msg.teamId, msg.blocks);
      } else if (msg.type === 'block:reclaimed') {
        cbRef.current.onBlockReclaimed?.(msg.teamId, msg.blockId);
      }
    };
    return () => {
      bc.close();
      bcRef.current = null;
    };
  }, []);

  // Probe live backend & connect WebSocket ONLY when backend explicitly supports it
  useEffect(() => {
    let cancelled = false;
    let reconnectTimer: number | null = null;

    const connectWs = () => {
      if (cancelled || typeof window === 'undefined') return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      let ws: WebSocket;
      try {
        ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      } catch {
        return;
      }
      wsRef.current = ws;

      ws.onopen = () => {
        if (cancelled) return;
        setConnected(true);
        ws.send(JSON.stringify({ type: 'player:hello', player: playerRef.current }));
      };

      ws.onmessage = (event) => {
        let msg: any;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }
        if (!msg || typeof msg.type !== 'string') return;

        switch (msg.type) {
          case 'city:state': {
            if (msg.city) setCity(msg.city);
            break;
          }
          case 'block:launched': {
            cbRef.current.onBlockLaunched?.(msg.teamId, msg.block);
            break;
          }
          case 'team:blocks_synced': {
            cbRef.current.onTeamBlocksSynced?.(msg.teamId, msg.blocks);
            break;
          }
          case 'block:reclaimed': {
            cbRef.current.onBlockReclaimed?.(msg.teamId, msg.blockId);
            break;
          }
          case 'chat:message': {
            const m = msg.message;
            if (!m) break;
            setCity((prev) => {
              if (m.channel === 'team' && m.teamId) {
                const prevList = prev.teamChats[m.teamId] ?? [];
                return {
                  ...prev,
                  teamChats: {
                    ...prev.teamChats,
                    [m.teamId]: [...prevList.slice(-79), m],
                  },
                };
              }
              return {
                ...prev,
                cityChat: [...prev.cityChat.slice(-79), m],
              };
            });
            break;
          }
        }
      };

      ws.onclose = () => {
        if (cancelled) return;
        setConnected(false);
        if (hasBackendRef.current) {
          reconnectTimer = window.setTimeout(connectWs, 2200);
        }
      };
    };

    fetch('/api/city')
      .then(async (r) => {
        const ct = r.headers.get('content-type') || '';
        if (!r.ok || !ct.includes('application/json')) return null;
        return r.json();
      })
      .then((data) => {
        if (cancelled || !data?.city) return;
        if (data.websocket === true) {
          hasBackendRef.current = true;
          setCity(data.city);
          connectWs();
        }
      })
      .catch(() => {
        // Static/serverless deployment (e.g. Vercel): stay cleanly in local + BroadcastChannel mode
      });

    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [player.id]);

  // Re-announce profile updates over WebSocket if connected
  useEffect(() => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'player:hello', player }));
    }
  }, [player.name, player.avatarId, player.color]);

  const sendWs = useCallback((payload: unknown): boolean => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }, []);

  const updateLocalCity = useCallback(
    (updater: (prev: CityState) => CityState, broadcast = true) => {
      setCity((prev) => {
        const next = updater(prev);
        if (!hasBackendRef.current) {
          persistLocalCityState(next);
          if (broadcast) {
            bcRef.current?.postMessage({ type: 'city:state', city: next });
          }
        }
        return next;
      });
    },
    [],
  );

  const createTeam = useCallback(
    (params: { name: string; emblem: string; color: string; openJoin: boolean }): string => {
      const p = playerRef.current;
      const name = sanitizeText(params.name, 32) || `Участок ${p.name}`;
      const emblem = sanitizeText(params.emblem, 20) || 'home';
      const color = sanitizeText(params.color, 16) || p.color || '#7548E8';
      const openJoin = params.openJoin !== false;
      const teamId = `team-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;

      updateLocalCity((prev) => {
        const cleanedTeams = prev.teams.map((t) => ({
          ...t,
          members: t.members.filter((m) => m.id !== p.id),
        }));
        const usedPlots = new Set(cleanedTeams.map((t) => t.plotIndex));
        let nextPlot = 0;
        while (usedPlots.has(nextPlot)) nextPlot += 1;

        const newTeam: TeamData = {
          id: teamId,
          name,
          emblem,
          color,
          captainId: p.id,
          openJoin,
          plotIndex: nextPlot,
          score: 0,
          level: 1,
          members: [
            {
              id: p.id,
              name: p.name,
              avatarId: p.avatarId,
              color: p.color,
              role: 'captain',
              score: 0,
              blocksLaunched: 0,
              blocksOnPlot: 0,
              online: true,
            },
          ],
          joinRequests: [],
          blocks: [],
          completedHouse: false,
          likes: [],
          votes: [],
          createdAt: Date.now(),
        };

        return {
          ...prev,
          teams: [...cleanedTeams, newTeam],
          teamChats: {
            ...prev.teamChats,
            [teamId]: [
              {
                id: `tc-init-${Date.now()}`,
                channel: 'team',
                teamId,
                playerId: 'system',
                playerName: name,
                playerColor: color,
                avatarId: 'architect',
                text: `Команда «${name}» получила участок #${nextPlot + 1}. Запускайте элементы из рогатки!`,
                timestamp: Date.now(),
                kind: 'system',
              },
            ],
          },
          onlinePlayers: prev.onlinePlayers.map((op) =>
            op.id === p.id ? { ...op, teamId } : op,
          ),
        };
      });

      sendWs({ type: 'team:create', teamId, name, emblem, color, openJoin });
      return teamId;
    },
    [sendWs, updateLocalCity],
  );

  const requestJoinTeam = useCallback(
    (teamId: string) => {
      const p = playerRef.current;
      updateLocalCity((prev) => {
        const target = prev.teams.find((t) => t.id === teamId);
        if (!target || target.members.some((m) => m.id === p.id)) return prev;

        if (target.openJoin) {
          const teams = prev.teams.map((t) => {
            const filtered = t.members.filter((m) => m.id !== p.id);
            const filteredReqs = t.joinRequests.filter((r) => r.playerId !== p.id);
            if (t.id !== teamId) {
              return { ...t, members: filtered, joinRequests: filteredReqs };
            }
            return {
              ...t,
              joinRequests: filteredReqs,
              members: [
                ...filtered,
                {
                  id: p.id,
                  name: p.name,
                  avatarId: p.avatarId,
                  color: p.color,
                  role: 'member' as const,
                  score: 0,
                  blocksLaunched: 0,
                  blocksOnPlot: 0,
                  online: true,
                },
              ],
            };
          });
          return {
            ...prev,
            teams,
            onlinePlayers: prev.onlinePlayers.map((op) =>
              op.id === p.id ? { ...op, teamId } : op,
            ),
          };
        }

        const teams = prev.teams.map((t) => {
          if (t.id !== teamId) return t;
          if (t.joinRequests.some((r) => r.playerId === p.id)) return t;
          return {
            ...t,
            joinRequests: [
              ...t.joinRequests,
              {
                playerId: p.id,
                playerName: p.name,
                avatarId: p.avatarId,
                color: p.color,
                timestamp: Date.now(),
              },
            ],
          };
        });
        return { ...prev, teams };
      });

      sendWs({ type: 'team:request_join', teamId });
    },
    [sendWs, updateLocalCity],
  );

  const acceptJoinRequest = useCallback(
    (teamId: string, playerId: string) => {
      if (!sendWs({ type: 'team:accept_request', teamId, playerId })) {
        updateLocalCity((prev) => {
          const team = prev.teams.find((t) => t.id === teamId);
          const req = team?.joinRequests.find((r) => r.playerId === playerId);
          if (!team || !req) return prev;
          return {
            ...prev,
            teams: prev.teams.map((t) => {
              const without = t.members.filter((m) => m.id !== playerId);
              if (t.id !== teamId) return { ...t, members: without };
              return {
                ...t,
                joinRequests: t.joinRequests.filter((r) => r.playerId !== playerId),
                members: [
                  ...without,
                  {
                    id: req.playerId,
                    name: req.playerName,
                    avatarId: req.avatarId,
                    color: req.color,
                    role: 'member',
                    score: 0,
                    blocksLaunched: 0,
                    blocksOnPlot: 0,
                    online: true,
                  },
                ],
              };
            }),
          };
        });
      }
    },
    [sendWs, updateLocalCity],
  );

  const rejectJoinRequest = useCallback(
    (teamId: string, playerId: string) => {
      if (!sendWs({ type: 'team:reject_request', teamId, playerId })) {
        updateLocalCity((prev) => ({
          ...prev,
          teams: prev.teams.map((t) =>
            t.id === teamId
              ? {
                  ...t,
                  joinRequests: t.joinRequests.filter((r) => r.playerId !== playerId),
                }
              : t,
          ),
        }));
      }
    },
    [sendWs, updateLocalCity],
  );

  const kickMember = useCallback(
    (teamId: string, playerId: string) => {
      if (!sendWs({ type: 'team:kick', teamId, playerId })) {
        updateLocalCity((prev) => ({
          ...prev,
          teams: prev.teams.map((t) =>
            t.id === teamId
              ? { ...t, members: t.members.filter((m) => m.id !== playerId) }
              : t,
          ),
        }));
      }
    },
    [sendWs, updateLocalCity],
  );

  const promoteHelper = useCallback(
    (teamId: string, playerId: string) => {
      if (!sendWs({ type: 'team:promote_helper', teamId, playerId })) {
        updateLocalCity((prev) => ({
          ...prev,
          teams: prev.teams.map((t) =>
            t.id === teamId
              ? {
                  ...t,
                  members: t.members.map((m) =>
                    m.id === playerId && m.role !== 'captain'
                      ? { ...m, role: m.role === 'helper' ? 'member' : 'helper' }
                      : m,
                  ),
                }
              : t,
          ),
        }));
      }
    },
    [sendWs, updateLocalCity],
  );

  const transferCaptain = useCallback(
    (teamId: string, playerId: string) => {
      const callerId = playerRef.current.id;
      if (!sendWs({ type: 'team:transfer_captain', teamId, playerId })) {
        updateLocalCity((prev) => ({
          ...prev,
          teams: prev.teams.map((t) =>
            t.id === teamId && t.captainId === callerId
              ? {
                  ...t,
                  captainId: playerId,
                  members: t.members.map((m) =>
                    m.id === playerId
                      ? { ...m, role: 'captain' }
                      : m.id === callerId
                      ? { ...m, role: 'helper' }
                      : m,
                  ),
                }
              : t,
          ),
        }));
      }
    },
    [sendWs, updateLocalCity],
  );

  const leaveTeam = useCallback(
    (teamId: string) => {
      const callerId = playerRef.current.id;
      updateLocalCity((prev) => ({
        ...prev,
        teams: prev.teams.map((t) => {
          if (t.id !== teamId) return t;
          const remaining = t.members.filter((m) => m.id !== callerId);
          let nextCapId = t.captainId;
          const updatedMembers = remaining.map((m) => ({ ...m }));
          if (t.captainId === callerId && updatedMembers.length > 0) {
            const nextCap =
              updatedMembers.find((m) => m.role === 'helper') ?? updatedMembers[0];
            nextCap.role = 'captain';
            nextCapId = nextCap.id;
          }
          return { ...t, captainId: nextCapId, members: updatedMembers };
        }),
        onlinePlayers: prev.onlinePlayers.map((op) =>
          op.id === callerId ? { ...op, teamId: null } : op,
        ),
      }));
      sendWs({ type: 'team:leave', teamId });
    },
    [sendWs, updateLocalCity],
  );

  const launchBlock = useCallback(
    (block: PlacedBlock3D) => {
      if (!sendWs({ type: 'block:launch', block })) {
        updateLocalCity((prev) => ({
          ...prev,
          teams: prev.teams.map((t) => {
            if (t.id !== block.teamId) return t;
            if (t.blocks.some((b) => b.id === block.id)) return t;
            const nextScore = t.score + 15;
            return {
              ...t,
              score: nextScore,
              level: 1 + Math.floor(nextScore / 250),
              blocks: [...t.blocks, block],
              members: t.members.map((m) =>
                m.id === block.ownerId
                  ? {
                      ...m,
                      blocksLaunched: m.blocksLaunched + 1,
                      score: m.score + 15,
                    }
                  : m,
              ),
            };
          }),
        }));
        bcRef.current?.postMessage({
          type: 'block:launched',
          teamId: block.teamId,
          block,
        });
      }
    },
    [sendWs, updateLocalCity],
  );

  const syncBlocks = useCallback(
    (teamId: string, blocks: PlacedBlock3D[]) => {
      if (blocks.length === 0) return;
      if (!sendWs({ type: 'block:sync', teamId, blocks })) {
        const byId = new Map(blocks.map((b) => [b.id, b]));
        updateLocalCity((prev) => ({
          ...prev,
          teams: prev.teams.map((t) => {
            if (t.id !== teamId) return t;
            let addedPlotBonus = 0;
            const ownerBonuses: Record<string, number> = {};
            const nextBlocks = t.blocks.map((existing) => {
              const u = byId.get(existing.id);
              if (!u) return existing;
              if (!existing.onPlot && u.onPlot) {
                addedPlotBonus += 25;
                ownerBonuses[existing.ownerId] =
                  (ownerBonuses[existing.ownerId] ?? 0) + 1;
              }
              return {
                ...existing,
                position: u.position,
                quaternion: u.quaternion,
                settled: u.settled,
                onPlot: u.onPlot,
                magnetLinks: u.magnetLinks ?? existing.magnetLinks,
              };
            });
            const nextScore = t.score + addedPlotBonus;
            return {
              ...t,
              score: nextScore,
              level: 1 + Math.floor(nextScore / 250),
              blocks: nextBlocks,
              members: t.members.map((m) =>
                ownerBonuses[m.id]
                  ? {
                      ...m,
                      blocksOnPlot: m.blocksOnPlot + ownerBonuses[m.id],
                      score: m.score + ownerBonuses[m.id] * 25,
                    }
                  : m,
              ),
            };
          }),
        }));
        bcRef.current?.postMessage({ type: 'team:blocks_synced', teamId, blocks });
      }
    },
    [sendWs, updateLocalCity],
  );

  const reclaimFallenBlock = useCallback(
    (teamId: string, blockId: string) => {
      if (!sendWs({ type: 'block:reclaim_fallen', teamId, blockId })) {
        updateLocalCity((prev) => ({
          ...prev,
          teams: prev.teams.map((t) =>
            t.id === teamId
              ? { ...t, blocks: t.blocks.filter((b) => b.id !== blockId) }
              : t,
          ),
        }));
        bcRef.current?.postMessage({ type: 'block:reclaimed', teamId, blockId });
      }
    },
    [sendWs, updateLocalCity],
  );

  const completeHouse = useCallback(
    (teamId: string) => {
      if (!sendWs({ type: 'team:complete_house', teamId })) {
        updateLocalCity((prev) => ({
          ...prev,
          teams: prev.teams.map((t) => {
            if (t.id !== teamId || t.completedHouse) return t;
            const nextScore = t.score + 200;
            return {
              ...t,
              completedHouse: true,
              score: nextScore,
              level: 1 + Math.floor(nextScore / 250),
            };
          }),
        }));
      }
    },
    [sendWs, updateLocalCity],
  );

  const toggleLikeTeam = useCallback(
    (teamId: string) => {
      const callerId = playerRef.current.id;
      if (!sendWs({ type: 'team:like', teamId })) {
        updateLocalCity((prev) => ({
          ...prev,
          teams: prev.teams.map((t) => {
            if (t.id !== teamId) return t;
            const hasLiked = t.likes.includes(callerId);
            return {
              ...t,
              likes: hasLiked
                ? t.likes.filter((id) => id !== callerId)
                : [...t.likes, callerId],
              score: hasLiked ? t.score : t.score + 10,
            };
          }),
        }));
      }
    },
    [sendWs, updateLocalCity],
  );

  const voteBestTeam = useCallback(
    (teamId: string) => {
      const callerId = playerRef.current.id;
      if (!sendWs({ type: 'team:vote', teamId })) {
        updateLocalCity((prev) => ({
          ...prev,
          teams: prev.teams.map((t) => {
            const filtered = t.votes.filter((id) => id !== callerId);
            if (t.id !== teamId) return { ...t, votes: filtered };
            return {
              ...t,
              votes: [...filtered, callerId],
              score: t.score + 15,
            };
          }),
        }));
      }
    },
    [sendWs, updateLocalCity],
  );

  const setTargetHouses = useCallback(
    (targetHouses: number) => {
      if (!sendWs({ type: 'city:set_target', targetHouses })) {
        updateLocalCity((prev) => ({ ...prev, targetHouses }));
      }
    },
    [sendWs, updateLocalCity],
  );

  const sendChat = useCallback(
    (channel: 'city' | 'team', text: string, teamId?: string) => {
      const clean = sanitizeText(text, 240);
      if (!clean) return;
      if (!sendWs({ type: 'chat:send', channel, text: clean, teamId })) {
        const p = playerRef.current;
        const msg: ChatMessage = {
          id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          channel,
          teamId: channel === 'team' ? teamId : undefined,
          playerId: p.id,
          playerName: p.name,
          playerColor: p.color,
          avatarId: p.avatarId,
          text: clean,
          timestamp: Date.now(),
          kind: 'chat',
        };
        updateLocalCity((prev) => {
          if (channel === 'team' && teamId) {
            const list = prev.teamChats[teamId] ?? [];
            return {
              ...prev,
              teamChats: {
                ...prev.teamChats,
                [teamId]: [...list.slice(-79), msg],
              },
            };
          }
          return {
            ...prev,
            cityChat: [...prev.cityChat.slice(-79), msg],
          };
        });
      }
    },
    [sendWs, updateLocalCity],
  );

  return {
    city,
    connected,
    createTeam,
    requestJoinTeam,
    acceptJoinRequest,
    rejectJoinRequest,
    kickMember,
    promoteHelper,
    transferCaptain,
    leaveTeam,
    launchBlock,
    syncBlocks,
    reclaimFallenBlock,
    completeHouse,
    toggleLikeTeam,
    voteBestTeam,
    setTargetHouses,
    sendChat,
  };
}
