import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CityMap3D } from './components/CityMap3D.tsx';
import { HomeScreen } from './components/HomeScreen.tsx';
import { SlingshotArena3D } from './components/SlingshotArena3D.tsx';
import { TeamHubView } from './components/TeamHubView.tsx';
import { useCitySync } from './hooks/useCitySync.ts';
import type { PlacedBlock3D, PlayerProfile, ScreenView } from '../shared/types.ts';

const PROFILE_STORAGE_KEY = 'bashnya_city_profile_v2';

function loadOrCreateProfile(): PlayerProfile {
  try {
    if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed.id === 'string' && typeof parsed.name === 'string') {
          return {
            ...parsed,
            level: parsed.level ?? 7,
            xp: parsed.xp ?? 680,
            coins: parsed.coins ?? 1250,
          };
        }
      }
    }
  } catch {
    // ignore storage errors
  }
  return {
    id: `pl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name: 'Архитектор',
    avatarId: 'architect',
    color: '#7548E8',
    level: 7,
    xp: 680,
    coins: 1250,
  };
}

interface ErrorBoundaryState {
  hasError: boolean;
}

class GameErrorBoundary extends React.Component<
  { children: React.ReactNode; onReset: () => void },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen w-full bg-gradient-to-b from-[#78C6FA] to-[#5BBF4A] flex items-center justify-center p-6">
          <div className="bg-[#F5E8D0] border-4 border-white rounded-3xl p-6 max-w-md w-full text-center shadow-[0_10px_0_#542DC2] space-y-4">
            <h2 className="font-display text-xl font-black text-[#2E1065]">
              Не удалось загрузить 3D-сцену
            </h2>
            <p className="text-sm text-slate-700">
              Проверьте поддержку WebGL в браузере или вернитесь в главное меню.
            </p>
            <button
              onClick={() => {
                this.setState({ hasError: false });
                this.props.onReset();
              }}
              className="px-6 py-3 rounded-2xl bg-[#B7F542] text-[#7548E8] font-display font-black text-sm shadow-[0_4px_0_#7EB81B] cursor-pointer"
            >
              Вернуться в меню
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const [profile, setProfile] = useState<PlayerProfile>(() => loadOrCreateProfile());
  const [screen, setScreen] = useState<ScreenView>('menu');
  const [teamHubTab, setTeamHubTab] = useState<
    'teams' | 'create' | 'manage' | 'leaderboard'
  >('teams');
  const [activeArenaTeamId, setActiveArenaTeamId] = useState<string | null>(null);

  const remoteHandlersRef = useRef<{
    onRemoteLaunch: (teamId: string, block: PlacedBlock3D) => void;
    onRemoteSync: (teamId: string, blocks: PlacedBlock3D[]) => void;
    onRemoteReclaim: (teamId: string, blockId: string) => void;
  } | null>(null);

  const registerRemoteHandlers = useCallback(
    (handlers: {
      onRemoteLaunch: (teamId: string, block: PlacedBlock3D) => void;
      onRemoteSync: (teamId: string, blocks: PlacedBlock3D[]) => void;
      onRemoteReclaim: (teamId: string, blockId: string) => void;
    }) => {
      remoteHandlersRef.current = handlers;
    },
    [],
  );

  const citySync = useCitySync({
    player: profile,
    onBlockLaunched: (teamId, block) => {
      remoteHandlersRef.current?.onRemoteLaunch(teamId, block);
    },
    onTeamBlocksSynced: (teamId, blocks) => {
      remoteHandlersRef.current?.onRemoteSync(teamId, blocks);
    },
    onBlockReclaimed: (teamId, blockId) => {
      remoteHandlersRef.current?.onRemoteReclaim(teamId, blockId);
    },
  });

  useEffect(() => {
    try {
      if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
        localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
      }
    } catch {
      // ignore
    }
  }, [profile]);

  const myTeam = useMemo(() => {
    return (
      citySync.city.teams.find((t) =>
        t.members.some((m) => m.id === profile.id),
      ) ?? null
    );
  }, [citySync.city.teams, profile.id]);

  // Ensure a player clicking Play jumps straight into the 3D slingshot arena immediately
  const handlePlaySlingshot = () => {
    if (myTeam) {
      setActiveArenaTeamId(myTeam.id);
      setScreen('arena');
      return;
    }
    const openTeam = citySync.city.teams.find((t) => t.openJoin);
    if (openTeam) {
      citySync.requestJoinTeam(openTeam.id);
      setActiveArenaTeamId(openTeam.id);
      setScreen('arena');
      return;
    }
    const createdId = citySync.createTeam({
      name: `Участок ${profile.name}`,
      emblem: 'home',
      color: profile.color,
      openJoin: true,
    });
    setActiveArenaTeamId(createdId);
    setScreen('arena');
  };

  const handleQuickSandbox = () => {
    if (myTeam) {
      setActiveArenaTeamId(myTeam.id);
      setScreen('arena');
      return;
    }
    const createdId = citySync.createTeam({
      name: `Участок ${profile.name}`,
      emblem: 'tower',
      color: profile.color,
      openJoin: true,
    });
    setActiveArenaTeamId(createdId);
    setScreen('arena');
  };

  // Resolve which team is open in Arena
  const arenaTeam = useMemo(() => {
    if (activeArenaTeamId) {
      return (
        citySync.city.teams.find((t) => t.id === activeArenaTeamId) ??
        myTeam ??
        citySync.city.teams[0] ??
        null
      );
    }
    return myTeam ?? citySync.city.teams[0] ?? null;
  }, [citySync.city.teams, activeArenaTeamId, myTeam]);

  let content: React.ReactNode;

  if (screen === 'arena' && arenaTeam) {
    const isSpectating = !arenaTeam.members.some((m) => m.id === profile.id);
    content = (
      <SlingshotArena3D
        team={arenaTeam}
        player={profile}
        isSpectating={isSpectating}
        teamChat={citySync.city.teamChats[arenaTeam.id] ?? []}
        cityChat={citySync.city.cityChat}
        onLaunchBlock={citySync.launchBlock}
        onSyncBlocks={citySync.syncBlocks}
        onReclaimFallen={citySync.reclaimFallenBlock}
        onCompleteHouse={citySync.completeHouse}
        onLikeTeam={citySync.toggleLikeTeam}
        onVoteTeam={citySync.voteBestTeam}
        onSendChat={citySync.sendChat}
        onOpenCityMap={() => setScreen('city')}
        onOpenTeams={() => {
          setTeamHubTab(myTeam ? 'manage' : 'teams');
          setScreen('teams');
        }}
        onBackToMenu={() => setScreen('menu')}
        registerRemoteHandlers={registerRemoteHandlers}
      />
    );
  } else if (screen === 'city') {
    content = (
      <CityMap3D
        city={citySync.city}
        player={profile}
        myTeamId={myTeam?.id ?? null}
        onVisitTeam={(teamId) => {
          setActiveArenaTeamId(teamId);
          setScreen('arena');
        }}
        onLikeTeam={citySync.toggleLikeTeam}
        onVoteTeam={citySync.voteBestTeam}
        onSetTargetHouses={citySync.setTargetHouses}
        onOpenTeams={() => {
          setTeamHubTab(myTeam ? 'manage' : 'teams');
          setScreen('teams');
        }}
        onOpenLeaderboard={() => {
          setTeamHubTab('leaderboard');
          setScreen('teams');
        }}
        onBackToMenu={() => setScreen('menu')}
      />
    );
  } else if (screen === 'teams' || screen === 'leaderboard') {
    content = (
      <TeamHubView
        initialTab={screen === 'leaderboard' ? 'leaderboard' : teamHubTab}
        city={citySync.city}
        player={profile}
        myTeam={myTeam}
        onCreateTeam={citySync.createTeam}
        onRequestJoin={citySync.requestJoinTeam}
        onAcceptRequest={citySync.acceptJoinRequest}
        onRejectRequest={citySync.rejectJoinRequest}
        onKickMember={citySync.kickMember}
        onPromoteHelper={citySync.promoteHelper}
        onTransferCaptain={citySync.transferCaptain}
        onLeaveTeam={citySync.leaveTeam}
        onEnterArena={(teamId) => {
          setActiveArenaTeamId(teamId);
          setScreen('arena');
        }}
        onOpenCityMap={() => setScreen('city')}
        onBackToMenu={() => setScreen('menu')}
      />
    );
  } else {
    content = (
      <HomeScreen
        profile={profile}
        city={citySync.city}
        myTeam={myTeam}
        onUpdateProfile={setProfile}
        onPlaySlingshot={handlePlaySlingshot}
        onQuickSandbox={handleQuickSandbox}
        onOpenTeams={(tab) => {
          setTeamHubTab(tab);
          setScreen('teams');
        }}
        onOpenCityMap={() => setScreen('city')}
      />
    );
  }

  return (
    <GameErrorBoundary onReset={() => setScreen('menu')}>
      {content}
    </GameErrorBoundary>
  );
}
