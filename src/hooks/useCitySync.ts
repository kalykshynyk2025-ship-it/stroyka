import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  CityState,
  PlacedBlock3D,
  PlayerProfile,
} from '../../shared/types.ts';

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
  const [city, setCity] = useState<CityState | null>(null);
  const [connected, setConnected] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const cbRef = useRef({ onBlockLaunched, onTeamBlocksSynced, onBlockReclaimed });
  cbRef.current = { onBlockLaunched, onTeamBlocksSynced, onBlockReclaimed };

  useEffect(() => {
    let cancelled = false;
    let reconnectTimer: number | null = null;

    // Fetch initial city state immediately via REST so UI is instant
    fetch('/api/city')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data?.city) setCity(data.city);
      })
      .catch(() => {});

    const connect = () => {
      if (cancelled) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (cancelled) return;
        setConnected(true);
        ws.send(JSON.stringify({ type: 'player:hello', player }));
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
              if (!prev) return prev;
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
        reconnectTimer = window.setTimeout(connect, 1800);
      };
    };

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [player.id]);

  // Re-announce profile updates (name, avatar, color)
  useEffect(() => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'player:hello', player }));
    }
  }, [player.name, player.avatarId, player.color]);

  const send = useCallback((payload: unknown) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  }, []);

  const createTeam = useCallback(
    (params: { name: string; emblem: string; color: string; openJoin: boolean }) => {
      send({ type: 'team:create', ...params });
    },
    [send],
  );

  const requestJoinTeam = useCallback(
    (teamId: string) => {
      send({ type: 'team:request_join', teamId });
    },
    [send],
  );

  const acceptJoinRequest = useCallback(
    (teamId: string, playerId: string) => {
      send({ type: 'team:accept_request', teamId, playerId });
    },
    [send],
  );

  const rejectJoinRequest = useCallback(
    (teamId: string, playerId: string) => {
      send({ type: 'team:reject_request', teamId, playerId });
    },
    [send],
  );

  const kickMember = useCallback(
    (teamId: string, playerId: string) => {
      send({ type: 'team:kick', teamId, playerId });
    },
    [send],
  );

  const promoteHelper = useCallback(
    (teamId: string, playerId: string) => {
      send({ type: 'team:promote_helper', teamId, playerId });
    },
    [send],
  );

  const transferCaptain = useCallback(
    (teamId: string, playerId: string) => {
      send({ type: 'team:transfer_captain', teamId, playerId });
    },
    [send],
  );

  const leaveTeam = useCallback(
    (teamId: string) => {
      send({ type: 'team:leave', teamId });
    },
    [send],
  );

  const launchBlock = useCallback(
    (block: PlacedBlock3D) => {
      send({ type: 'block:launch', block });
    },
    [send],
  );

  const syncBlocks = useCallback(
    (teamId: string, blocks: PlacedBlock3D[]) => {
      if (blocks.length > 0) {
        send({ type: 'block:sync', teamId, blocks });
      }
    },
    [send],
  );

  const reclaimFallenBlock = useCallback(
    (teamId: string, blockId: string) => {
      send({ type: 'block:reclaim_fallen', teamId, blockId });
    },
    [send],
  );

  const completeHouse = useCallback(
    (teamId: string) => {
      send({ type: 'team:complete_house', teamId });
    },
    [send],
  );

  const toggleLikeTeam = useCallback(
    (teamId: string) => {
      send({ type: 'team:like', teamId });
    },
    [send],
  );

  const voteBestTeam = useCallback(
    (teamId: string) => {
      send({ type: 'team:vote', teamId });
    },
    [send],
  );

  const setTargetHouses = useCallback(
    (targetHouses: number) => {
      send({ type: 'city:set_target', targetHouses });
    },
    [send],
  );

  const sendChat = useCallback(
    (channel: 'city' | 'team', text: string, teamId?: string) => {
      send({ type: 'chat:send', channel, text, teamId });
    },
    [send],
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
