import { useEffect, useMemo, useRef, useState } from 'react';
import { CityMap3D } from './components/CityMap3D.tsx';
import { HomeScreen } from './components/HomeScreen.tsx';
import { SlingshotArena3D } from './components/SlingshotArena3D.tsx';
import { TeamHubView } from './components/TeamHubView.tsx';
import { useCitySync } from './hooks/useCitySync.ts';
import type { PlacedBlock3D, PlayerProfile, ScreenView } from '../shared/types.ts';

const PROFILE_STORAGE_KEY = 'bashnya_city_profile_v2';

function loadOrCreateProfile(): PlayerProfile {
  try {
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
      localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
    } catch {
      // ignore
    }
  }, [profile]);

  const myTeam = useMemo(() => {
    if (!citySync.city) return null;
    return (
      citySync.city.teams.find((t) =>
        t.members.some((m) => m.id === profile.id),
      ) ?? null
    );
  }, [citySync.city, profile.id]);

  // Ensure a player jumping right into Play or Sandbox gets a team plot immediately
  const handlePlaySlingshot = () => {
    if (myTeam) {
      setActiveArenaTeamId(myTeam.id);
      setScreen('arena');
      return;
    }
    if (citySync.city && citySync.city.teams.length > 0) {
      // Auto-join open starter team or open team selector if preferred—create personal/team plot smoothly!
      const openTeam = citySync.city.teams.find((t) => t.openJoin);
      if (openTeam) {
        citySync.requestJoinTeam(openTeam.id);
        setActiveArenaTeamId(openTeam.id);
        setScreen('arena');
        return;
      }
    }
    setTeamHubTab('create');
    setScreen('teams');
  };

  const handleQuickSandbox = () => {
    if (myTeam) {
      setActiveArenaTeamId(myTeam.id);
      setScreen('arena');
      return;
    }
    citySync.createTeam({
      name: `Участок ${profile.name}`,
      emblem: 'tower',
      color: profile.color,
      openJoin: true,
    });
    setActiveArenaTeamId(null);
    setScreen('arena');
  };

  // Resolve which team is open in Arena
  const arenaTeam = useMemo(() => {
    if (!citySync.city) return null;
    if (activeArenaTeamId) {
      return citySync.city.teams.find((t) => t.id === activeArenaTeamId) ?? myTeam ?? citySync.city.teams[0] ?? null;
    }
    return myTeam ?? citySync.city.teams[0] ?? null;
  }, [citySync.city, activeArenaTeamId, myTeam]);

  if (screen === 'arena' && arenaTeam && citySync.city) {
    const isSpectating = !arenaTeam.members.some((m) => m.id === profile.id);
    return (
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
        registerRemoteHandlers={(h) => {
          remoteHandlersRef.current = h;
        }}
      />
    );
  }

  if (screen === 'city' && citySync.city) {
    return (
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
  }

  if ((screen === 'teams' || screen === 'leaderboard') && citySync.city) {
    return (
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
  }

  return (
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
