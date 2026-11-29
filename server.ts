import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import type {
  ChatMessage,
  CityState,
  PlacedBlock3D,
  PlayerProfile,
  TeamData,
} from './shared/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

function sanitizeText(input: unknown, maxLen: number): string {
  if (typeof input !== 'string') return '';
  return input.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

function createInitialCityState(): CityState {
  const seedTeams: TeamData[] = [
    {
      id: 'team-solaris',
      name: 'Солнечный Квартал',
      emblem: 'home',
      color: '#FFB83D',
      captainId: 'seed-1',
      openJoin: true,
      plotIndex: 0,
      score: 0,
      level: 1,
      completedHouse: false,
      likes: [],
      votes: [],
      createdAt: Date.now() - 3600000,
      joinRequests: [],
      members: [
        {
          id: 'seed-1',
          name: 'Алина',
          avatarId: 'artist',
          color: '#FFB83D',
          role: 'captain',
          score: 0,
          blocksLaunched: 0,
          blocksOnPlot: 0,
          online: true,
        },
        {
          id: 'seed-1b',
          name: 'Максим',
          avatarId: 'engineer',
          color: '#7548E8',
          role: 'helper',
          score: 0,
          blocksLaunched: 0,
          blocksOnPlot: 0,
          online: true,
        },
      ],
      blocks: [],
    },
    {
      id: 'team-skyline',
      name: 'Высотники',
      emblem: 'tower',
      color: '#48C9D8',
      captainId: 'seed-2',
      openJoin: true,
      plotIndex: 1,
      score: 0,
      level: 1,
      completedHouse: false,
      likes: [],
      votes: [],
      createdAt: Date.now() - 2400000,
      joinRequests: [],
      members: [
        {
          id: 'seed-2',
          name: 'Даня',
          avatarId: 'pilot',
          color: '#48C9D8',
          role: 'captain',
          score: 0,
          blocksLaunched: 0,
          blocksOnPlot: 0,
          online: true,
        },
      ],
      blocks: [],
    },
    {
      id: 'team-craft',
      name: 'Артель Дуб',
      emblem: 'hammer',
      color: '#B7F542',
      captainId: 'seed-3',
      openJoin: true,
      plotIndex: 2,
      score: 0,
      level: 1,
      completedHouse: false,
      likes: [],
      votes: [],
      createdAt: Date.now() - 1200000,
      joinRequests: [],
      members: [
        {
          id: 'seed-3',
          name: 'Соня',
          avatarId: 'captain',
          color: '#B7F542',
          role: 'captain',
          score: 0,
          blocksLaunched: 0,
          blocksOnPlot: 0,
          online: false,
        },
      ],
      blocks: [],
    },
  ];

  return {
    teams: seedTeams,
    targetHouses: 10,
    cityChat: [
      {
        id: 'city-welcome',
        channel: 'city',
        playerId: 'system',
        playerName: 'Город',
        playerColor: '#7548E8',
        avatarId: 'architect',
        text: 'Добро пожаловать в Общий Город! Все участки чистые — запустите первый блок с рогатки и постройте дом с нуля.',
        timestamp: Date.now(),
        kind: 'system',
      },
    ],
    teamChats: {
      'team-solaris': [
        {
          id: 'ts-1',
          channel: 'team',
          teamId: 'team-solaris',
          playerId: 'seed-1',
          playerName: 'Алина',
          playerColor: '#FFB83D',
          avatarId: 'artist',
          text: 'Площадка пустая и готова! Запустите первый блок из рогатки слева, чтобы начать стройку.',
          timestamp: Date.now() - 30000,
          kind: 'chat',
        },
      ],
    },
    onlinePlayers: [],
  };
}

const cityState: CityState = createInitialCityState();

interface ClientMeta {
  ws: WebSocket;
  player: PlayerProfile | null;
}

const clients = new Set<ClientMeta>();

function syncOnlinePlayers() {
  const map = new Map<
    string,
    { id: string; name: string; avatarId: string; color: string; teamId: string | null }
  >();
  for (const c of clients) {
    if (!c.player) continue;
    const team = cityState.teams.find((t) =>
      t.members.some((m) => m.id === c.player!.id),
    );
    map.set(c.player.id, {
      id: c.player.id,
      name: c.player.name,
      avatarId: c.player.avatarId,
      color: c.player.color,
      teamId: team ? team.id : null,
    });
  }
  cityState.onlinePlayers = Array.from(map.values());
  for (const team of cityState.teams) {
    for (const m of team.members) {
      if (!m.id.startsWith('seed-')) {
        m.online = map.has(m.id);
      }
    }
  }
}

function broadcastAll(payload: unknown, excludeWs?: WebSocket) {
  const msg = JSON.stringify(payload);
  for (const c of clients) {
    if (c.ws !== excludeWs && c.ws.readyState === WebSocket.OPEN) {
      c.ws.send(msg);
    }
  }
}

function sendJson(ws: WebSocket, payload: unknown) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastCityUpdate(excludeWs?: WebSocket) {
  syncOnlinePlayers();
  broadcastAll({ type: 'city:state', city: cityState }, excludeWs);
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      teams: cityState.teams.length,
      clients: clients.size,
    });
  });

  app.get('/api/city', (_req, res) => {
    syncOnlinePlayers();
    res.json({ city: cityState });
  });

  // Backwards-compatible room list endpoint for legacy callers
  app.get('/api/rooms', (_req, res) => {
    res.json({
      rooms: cityState.teams.map((t) => ({
        code: t.id,
        name: t.name,
        mode: 'team',
        playerCount: t.members.length,
        maxPlayers: 12,
        hostName: t.members.find((m) => m.role === 'captain')?.name ?? 'Капитан',
      })),
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    const meta: ClientMeta = { ws, player: null };
    clients.add(meta);

    ws.on('message', (raw) => {
      let data: any;
      try {
        data = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (!data || typeof data.type !== 'string') return;

      if (data.type === 'player:hello') {
        const p = data.player;
        if (!p || typeof p.id !== 'string') return;
        meta.player = {
          id: sanitizeText(p.id, 48),
          name: sanitizeText(p.name, 24) || 'Строитель',
          avatarId: sanitizeText(p.avatarId, 24) || 'architect',
          color: sanitizeText(p.color, 16) || '#7548E8',
          level: Number(p.level) || 1,
          xp: Number(p.xp) || 0,
          coins: Number(p.coins) || 1250,
        };
        // Update member profile info if in any team
        for (const team of cityState.teams) {
          const m = team.members.find((mem) => mem.id === meta.player!.id);
          if (m) {
            m.name = meta.player.name;
            m.avatarId = meta.player.avatarId;
            m.color = meta.player.color;
            m.online = true;
          }
        }
        syncOnlinePlayers();
        sendJson(ws, { type: 'city:state', city: cityState });
        broadcastAll({ type: 'city:state', city: cityState }, ws);
        return;
      }

      if (!meta.player) return;
      const callerId = meta.player.id;

      switch (data.type) {
        case 'team:create': {
          const name = sanitizeText(data.name, 32);
          if (!name) return;
          const emblem = sanitizeText(data.emblem, 20) || 'home';
          const color = sanitizeText(data.color, 16) || '#7548E8';
          const openJoin = data.openJoin !== false;

          // Remove player from previous team if any
          for (const t of cityState.teams) {
            t.members = t.members.filter((m) => m.id !== callerId);
          }

          const usedPlots = new Set(cityState.teams.map((t) => t.plotIndex));
          let nextPlot = 0;
          while (usedPlots.has(nextPlot)) nextPlot += 1;

          const newTeam: TeamData = {
            id: `team-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
            name,
            emblem,
            color,
            captainId: callerId,
            openJoin,
            plotIndex: nextPlot,
            score: 0,
            level: 1,
            members: [
              {
                id: callerId,
                name: meta.player.name,
                avatarId: meta.player.avatarId,
                color: meta.player.color,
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
          cityState.teams.push(newTeam);
          cityState.teamChats[newTeam.id] = [
            {
              id: `tc-init-${Date.now()}`,
              channel: 'team',
              teamId: newTeam.id,
              playerId: 'system',
              playerName: newTeam.name,
              playerColor: newTeam.color,
              avatarId: 'architect',
              text: `Команда «${newTeam.name}» получила участок #${nextPlot + 1}. Запускайте элементы из рогатки!`,
              timestamp: Date.now(),
              kind: 'system',
            },
          ];
          broadcastCityUpdate();
          break;
        }

        case 'team:request_join': {
          const teamId = sanitizeText(data.teamId, 64);
          const team = cityState.teams.find((t) => t.id === teamId);
          if (!team) return;
          if (team.members.some((m) => m.id === callerId)) return;

          if (team.openJoin) {
            for (const t of cityState.teams) {
              t.members = t.members.filter((m) => m.id !== callerId);
              t.joinRequests = t.joinRequests.filter((r) => r.playerId !== callerId);
            }
            team.members.push({
              id: callerId,
              name: meta.player.name,
              avatarId: meta.player.avatarId,
              color: meta.player.color,
              role: 'member',
              score: 0,
              blocksLaunched: 0,
              blocksOnPlot: 0,
              online: true,
            });
          } else {
            if (!team.joinRequests.some((r) => r.playerId === callerId)) {
              team.joinRequests.push({
                playerId: callerId,
                playerName: meta.player.name,
                avatarId: meta.player.avatarId,
                color: meta.player.color,
                timestamp: Date.now(),
              });
            }
          }
          broadcastCityUpdate();
          break;
        }

        case 'team:accept_request': {
          const teamId = sanitizeText(data.teamId, 64);
          const targetId = sanitizeText(data.playerId, 48);
          const team = cityState.teams.find((t) => t.id === teamId);
          if (!team) return;
          const caller = team.members.find((m) => m.id === callerId);
          if (!caller || (caller.role !== 'captain' && caller.role !== 'helper')) return;

          const req = team.joinRequests.find((r) => r.playerId === targetId);
          if (!req) return;
          team.joinRequests = team.joinRequests.filter((r) => r.playerId !== targetId);

          for (const t of cityState.teams) {
            t.members = t.members.filter((m) => m.id !== targetId);
          }

          team.members.push({
            id: req.playerId,
            name: req.playerName,
            avatarId: req.avatarId,
            color: req.color,
            role: 'member',
            score: 0,
            blocksLaunched: 0,
            blocksOnPlot: 0,
            online: cityState.onlinePlayers.some((op) => op.id === req.playerId),
          });
          broadcastCityUpdate();
          break;
        }

        case 'team:reject_request': {
          const teamId = sanitizeText(data.teamId, 64);
          const targetId = sanitizeText(data.playerId, 48);
          const team = cityState.teams.find((t) => t.id === teamId);
          if (!team) return;
          const caller = team.members.find((m) => m.id === callerId);
          if (!caller || (caller.role !== 'captain' && caller.role !== 'helper')) return;

          team.joinRequests = team.joinRequests.filter((r) => r.playerId !== targetId);
          broadcastCityUpdate();
          break;
        }

        case 'team:kick': {
          const teamId = sanitizeText(data.teamId, 64);
          const targetId = sanitizeText(data.playerId, 48);
          const team = cityState.teams.find((t) => t.id === teamId);
          if (!team || team.captainId !== callerId || targetId === callerId) return;

          // IMPORTANT: Keep all blocks placed by the kicked player as team property!
          team.members = team.members.filter((m) => m.id !== targetId);
          broadcastCityUpdate();
          break;
        }

        case 'team:promote_helper': {
          const teamId = sanitizeText(data.teamId, 64);
          const targetId = sanitizeText(data.playerId, 48);
          const team = cityState.teams.find((t) => t.id === teamId);
          if (!team || team.captainId !== callerId) return;
          const target = team.members.find((m) => m.id === targetId);
          if (!target || target.role === 'captain') return;
          target.role = target.role === 'helper' ? 'member' : 'helper';
          broadcastCityUpdate();
          break;
        }

        case 'team:transfer_captain': {
          const teamId = sanitizeText(data.teamId, 64);
          const targetId = sanitizeText(data.playerId, 48);
          const team = cityState.teams.find((t) => t.id === teamId);
          if (!team || team.captainId !== callerId || targetId === callerId) return;
          const target = team.members.find((m) => m.id === targetId);
          const oldCap = team.members.find((m) => m.id === callerId);
          if (!target || !oldCap) return;
          oldCap.role = 'helper';
          target.role = 'captain';
          team.captainId = target.id;
          broadcastCityUpdate();
          break;
        }

        case 'team:leave': {
          const teamId = sanitizeText(data.teamId, 64);
          const team = cityState.teams.find((t) => t.id === teamId);
          if (!team) return;
          team.members = team.members.filter((m) => m.id !== callerId);
          if (team.captainId === callerId && team.members.length > 0) {
            const nextCap =
              team.members.find((m) => m.role === 'helper') ?? team.members[0];
            nextCap.role = 'captain';
            team.captainId = nextCap.id;
          }
          broadcastCityUpdate();
          break;
        }

        case 'block:launch': {
          const block = data.block as PlacedBlock3D | undefined;
          if (!block || typeof block.id !== 'string') return;
          const team = cityState.teams.find((t) => t.id === block.teamId);
          if (!team) return;
          const member = team.members.find((m) => m.id === callerId);
          if (!member) return;
          if (team.blocks.some((b) => b.id === block.id)) return;

          const sanitizedBlock: PlacedBlock3D = {
            ...block,
            ownerId: callerId,
            ownerName: meta.player.name,
            ownerColor: meta.player.color,
            createdAt: Date.now(),
          };
          team.blocks.push(sanitizedBlock);
          member.blocksLaunched += 1;
          member.score += 15;
          team.score += 15;
          team.level = 1 + Math.floor(team.score / 250);

          broadcastAll(
            { type: 'block:launched', block: sanitizedBlock, teamId: team.id },
            ws,
          );
          broadcastCityUpdate(ws);
          break;
        }

        case 'block:sync': {
          const teamId = sanitizeText(data.teamId, 64);
          const updates = Array.isArray(data.blocks)
            ? (data.blocks as PlacedBlock3D[])
            : [];
          const team = cityState.teams.find((t) => t.id === teamId);
          if (!team || updates.length === 0) return;
          if (!team.members.some((m) => m.id === callerId)) return;

          const byId = new Map(updates.map((u) => [u.id, u]));
          let addedPlotBonus = 0;
          for (const existing of team.blocks) {
            const u = byId.get(existing.id);
            if (!u) continue;
            if (!existing.onPlot && u.onPlot) {
              addedPlotBonus += 25;
              const owner = team.members.find((m) => m.id === existing.ownerId);
              if (owner) {
                owner.blocksOnPlot += 1;
                owner.score += 25;
              }
            }
            existing.position = u.position;
            existing.quaternion = u.quaternion;
            existing.settled = u.settled;
            existing.onPlot = u.onPlot;
            if (Array.isArray(u.magnetLinks)) {
              existing.magnetLinks = u.magnetLinks.slice(0, 8).map((id) => sanitizeText(id, 64));
            }
          }
          if (addedPlotBonus > 0) {
            team.score += addedPlotBonus;
            team.level = 1 + Math.floor(team.score / 250);
          }

          broadcastAll(
            { type: 'team:blocks_synced', teamId: team.id, blocks: updates },
            ws,
          );
          if (addedPlotBonus > 0) {
            broadcastCityUpdate();
          }
          break;
        }

        case 'block:reclaim_fallen': {
          const teamId = sanitizeText(data.teamId, 64);
          const blockId = sanitizeText(data.blockId, 64);
          const team = cityState.teams.find((t) => t.id === teamId);
          if (!team) return;
          if (!team.members.some((m) => m.id === callerId)) return;
          const target = team.blocks.find((b) => b.id === blockId);
          if (!target || target.onPlot) return;
          team.blocks = team.blocks.filter((b) => b.id !== blockId);
          broadcastAll({ type: 'block:reclaimed', teamId: team.id, blockId }, ws);
          broadcastCityUpdate();
          break;
        }

        case 'team:complete_house': {
          const teamId = sanitizeText(data.teamId, 64);
          const team = cityState.teams.find((t) => t.id === teamId);
          if (!team || !team.members.some((m) => m.id === callerId)) return;
          if (!team.completedHouse) {
            team.completedHouse = true;
            team.score += 200;
            team.level = 1 + Math.floor(team.score / 250);
          }
          broadcastCityUpdate();
          break;
        }

        case 'team:like': {
          const teamId = sanitizeText(data.teamId, 64);
          const team = cityState.teams.find((t) => t.id === teamId);
          if (!team) return;
          if (team.likes.includes(callerId)) {
            team.likes = team.likes.filter((id) => id !== callerId);
          } else {
            team.likes.push(callerId);
            team.score += 10;
          }
          broadcastCityUpdate();
          break;
        }

        case 'team:vote': {
          const teamId = sanitizeText(data.teamId, 64);
          const team = cityState.teams.find((t) => t.id === teamId);
          if (!team) return;
          // One vote per player across city (switchable)
          for (const t of cityState.teams) {
            t.votes = t.votes.filter((id) => id !== callerId);
          }
          team.votes.push(callerId);
          team.score += 15;
          broadcastCityUpdate();
          break;
        }

        case 'city:set_target': {
          const val = Number(data.targetHouses);
          if ([10, 30, 60, 100].includes(val)) {
            cityState.targetHouses = val;
            broadcastCityUpdate();
          }
          break;
        }

        case 'chat:send': {
          const channel = data.channel === 'team' ? 'team' : 'city';
          const teamId = sanitizeText(data.teamId, 64);
          const text = sanitizeText(data.text, 240);
          if (!text) return;

          const msg: ChatMessage = {
            id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            channel,
            teamId: channel === 'team' ? teamId : undefined,
            playerId: callerId,
            playerName: meta.player.name,
            playerColor: meta.player.color,
            avatarId: meta.player.avatarId,
            text,
            timestamp: Date.now(),
            kind: 'chat',
          };

          if (channel === 'team' && teamId) {
            if (!cityState.teamChats[teamId]) cityState.teamChats[teamId] = [];
            cityState.teamChats[teamId].push(msg);
            if (cityState.teamChats[teamId].length > 80) {
              cityState.teamChats[teamId] = cityState.teamChats[teamId].slice(-80);
            }
          } else {
            cityState.cityChat.push(msg);
            if (cityState.cityChat.length > 80) {
              cityState.cityChat = cityState.cityChat.slice(-80);
            }
          }
          broadcastAll({ type: 'chat:message', message: msg });
          break;
        }
      }
    });

    ws.on('close', () => {
      clients.delete(meta);
      broadcastCityUpdate();
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`БАШНЯ Slingshot City Builder running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
