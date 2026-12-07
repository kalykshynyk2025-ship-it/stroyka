import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CityMap3D } from './components/CityMap3D.tsx';
import { HomeScreen } from './components/HomeScreen.tsx';
import { SlingshotArena3D } from './components/SlingshotArena3D.tsx';
import { TeamHubView } from './components/TeamHubView.tsx';
import { useCitySync } from './hooks/useCitySync.ts';
import type { PlacedBlock3D, ScreenView } from '../shared/types.ts';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class GameErrorBoundary extends React.Component<
  { children: React.ReactNode; onReset: () => void },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(err: Error): ErrorBoundaryState {
    return { hasError: true, message: err?.message ?? '' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen w-full bg-gradient-to-b from-[#78C6FA] to-[#5BBF4A] flex items-center justify-center p-6">
          <div className="bg-[#F5E8D0] border-4 border-white rounded-3xl p-6 max-w-md w-full text-center shadow-[0_10px_0_#542DC2] space-y-4">
            <h2 className="font-display text-xl font-black text-[#2E1065]">
              Произошла ошибка загрузки
            </h2>
            <p className="text-sm text-slate-700">
              Проверьте подключение или вернитесь в главное меню.
            </p>
            <button
              onClick={() => {
                this.setState({ hasError: false, message: '' });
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
  const [screen, setScreen] = useState<ScreenView>('menu');
  const [teamHubTab, setTeamHubTab] = useState<
    'teams' | 'create' | 'manage' | 'leaderboard'
  >('teams');
  const [activeArenaTeamId, setActiveArenaTeamId] = useState<string | null>(null);
  const [arenaBusy, setArenaBusy] = useState<boolean>(false);
  const [appError, setAppError] = useState<string>('');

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
    activeTeamId: activeArenaTeamId,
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

  const profile = citySync.profile;

  useEffect(() => {
    if (citySync.authReady && !citySync.authUser) {
      setActiveArenaTeamId(null);
      setScreen('menu');
      setAppError('');
    }
  }, [citySync.authReady, citySync.authUser]);

  const myTeam = useMemo(() => {
    if (!profile) return null;
    return (
      citySync.city.teams.find((t) =>
        t.members.some((m) => m.id === profile.id),
      ) ?? null
    );
  }, [citySync.city.teams, profile]);

  const handlePlaySlingshot = async () => {
    if (!profile || arenaBusy) return;
    setAppError('');
    setArenaBusy(true);
    try {
      const existingId = myTeam?.id ?? (await citySync.resolveExistingTeamId());
      if (existingId) {
        setActiveArenaTeamId(existingId);
        setScreen('arena');
        return;
      }
      const openTeam = citySync.city.teams.find(
        (t) =>
          t.members.length > 0 &&
          t.openJoin &&
          t.slingshotSlots.some((s) => !s.playerId),
      );
      if (openTeam) {
        const joinNote = await citySync.requestJoinTeam(openTeam.id);
        if (!joinNote) {
          setActiveArenaTeamId(openTeam.id);
          setScreen('arena');
          return;
        }
      }
      const createdId = await citySync.createTeam({
        name: `Участок ${profile.name}`.slice(0, 32),
        emblem: 'home',
        color: profile.color,
        openJoin: true,
        blueprintId: 'cottage',
        buildMode: 'free',
      });
      setActiveArenaTeamId(createdId);
      setScreen('arena');
    } catch (err) {
      setAppError(
        err instanceof Error && err.message
          ? 'Не удалось открыть площадку: проверьте подключение и права Firestore.'
          : 'Не удалось запустить игру. Попробуйте снова.',
      );
    } finally {
      setArenaBusy(false);
    }
  };

  const handleQuickSandbox = async () => {
    if (!profile || arenaBusy) return;
    setAppError('');
    setArenaBusy(true);
    try {
      const existingId = myTeam?.id ?? (await citySync.resolveExistingTeamId());
      if (existingId) {
        setActiveArenaTeamId(existingId);
        setScreen('arena');
        return;
      }
      const createdId = await citySync.createTeam({
        name: `Участок ${profile.name}`.slice(0, 32),
        emblem: 'tower',
        color: profile.color,
        openJoin: true,
        blueprintId: 'free',
        buildMode: 'free',
      });
      setActiveArenaTeamId(createdId);
      setScreen('arena');
    } catch {
      setAppError('Не удалось создать свободную площадку. Попробуйте снова.');
    } finally {
      setArenaBusy(false);
    }
  };

  const arenaTeam = useMemo(() => {
    if (activeArenaTeamId) {
      return (
        citySync.city.teams.find((t) => t.id === activeArenaTeamId) ??
        null
      );
    }
    return myTeam ?? citySync.city.teams[0] ?? null;
  }, [citySync.city.teams, activeArenaTeamId, myTeam]);

  const isPasswordAccount = Boolean(
    citySync.authUser?.providerData?.some((pd) => pd.providerId === 'password'),
  );

  let content: React.ReactNode;

  if (profile && screen === 'arena' && !arenaTeam) {
    const stillHydrating = !citySync.teamsHydrated;
    content = (
      <div className="min-h-[100dvh] w-full bg-gradient-to-b from-[#78C6FA] to-[#5BBF4A] flex items-center justify-center p-6">
        <div className="bg-[#F5E8D0] border-4 border-white rounded-3xl p-6 max-w-md w-full text-center shadow-[0_10px_0_#542DC2] space-y-4">
          <h2 className="font-display text-xl font-black text-[#2E1065]">
            {stillHydrating
              ? 'Подключение к стройплощадке...'
              : 'Площадка не найдена или удалена'}
          </h2>
          <p className="text-sm text-slate-700">
            {stillHydrating
              ? 'Синхронизируем команду, участников и сохранённые блоки с сервером.'
              : 'Возможно, капитан распустил команду или участок ещё синхронизируется с сервером.'}
          </p>
          <div className="flex flex-wrap justify-center gap-2.5">
            <button
              onClick={() => {
                setActiveArenaTeamId(null);
                setTeamHubTab('teams');
                setScreen('teams');
              }}
              className="px-5 py-2.5 rounded-2xl bg-[#7548E8] text-white font-display font-black text-sm cursor-pointer"
            >
              К списку команд
            </button>
            <button
              onClick={() => {
                setActiveArenaTeamId(null);
                setScreen('menu');
              }}
              className="px-5 py-2.5 rounded-2xl bg-[#B7F542] text-[#7548E8] font-display font-black text-sm shadow-[0_4px_0_#7EB81B] cursor-pointer"
            >
              В меню
            </button>
          </div>
        </div>
      </div>
    );
  } else if (profile && screen === 'arena' && arenaTeam && !citySync.blocksHydratedByTeam[arenaTeam.id]) {
    content = (
      <div className="min-h-[100dvh] w-full bg-gradient-to-b from-[#78C6FA] to-[#5BBF4A] flex items-center justify-center p-6">
        <div className="bg-[#F5E8D0] border-4 border-white rounded-3xl p-6 max-w-md w-full text-center shadow-[0_10px_0_#542DC2] space-y-3">
          <h2 className="font-display text-xl font-black text-[#2E1065]">
            Загружаем постройку «{arenaTeam.name}»...
          </h2>
          <p className="text-sm text-slate-700">
            Получаем актуальный снимок установленных блоков и позиций команды с сервера.
          </p>
        </div>
      </div>
    );
  } else if (profile && screen === 'arena' && arenaTeam) {
    const isSpectating = !arenaTeam.members.some((m) => m.id === profile.id);
    content = (
      <SlingshotArena3D
        key={arenaTeam.id}
        team={arenaTeam}
        player={profile}
        isSpectating={isSpectating}
        connectionState={citySync.connectionState}
        isReconnecting={citySync.isReconnecting}
        onReconnect={() => citySync.reconnectAndResync(arenaTeam.id)}
        onPublishPresence={citySync.publishTeamPresence}
        teamChat={citySync.city.teamChats[arenaTeam.id] ?? []}
        cityChat={citySync.city.cityChat}
        onLaunchBlock={citySync.launchBlock}
        onSyncBlocks={citySync.syncBlocks}
        onReclaimFallen={citySync.reclaimFallenBlock}
        onAcquireDynamiteLock={citySync.acquireDynamiteLock}
        onClearDynamiteLock={citySync.clearDynamiteLock}
        onDetonateDynamiteArea={citySync.detonateDynamiteArea}
        onResetProject={citySync.resetTeamProject}
        onDeleteTeam={async (teamId) => {
          await citySync.deleteTeam(teamId);
          setActiveArenaTeamId(null);
          setTeamHubTab('teams');
          setScreen('teams');
        }}
        onBuyMaterial={citySync.buyMaterialPack}
        onClaimMilestoneReward={citySync.claimMilestoneMaterialReward}
        onSetBuildMode={citySync.setBuildMode}
        onSetBlueprint={citySync.setBlueprintId}
        onSaveCustomBlueprint={citySync.saveCustomBlueprint}
        onDeleteCustomBlueprint={citySync.deleteCustomBlueprint}
        onStartTimer={(tId, label, stage, sec) =>
          citySync.startBuildTimer(tId, label, stage, sec)
        }
        onResolveTimer={citySync.resolveBuildTimer}
        onCastCaptainVote={citySync.castCaptainVote}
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
  } else if (profile && screen === 'city') {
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
  } else if (profile && (screen === 'teams' || screen === 'leaderboard')) {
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
        onAddSlingshotSlot={citySync.addSlingshotSlot}
        onInvitePlayer={citySync.sendTeamInvite}
        onSetBuildMode={citySync.setBuildMode}
        onSetBlueprint={citySync.setBlueprintId}
        onSaveCustomBlueprint={citySync.saveCustomBlueprint}
        onDeleteCustomBlueprint={citySync.deleteCustomBlueprint}
        onSendChat={citySync.sendChat}
        onResetProject={citySync.resetTeamProject}
        onDeleteTeam={async (teamId) => {
          await citySync.deleteTeam(teamId);
          if (activeArenaTeamId === teamId) setActiveArenaTeamId(null);
        }}
        onBuyMaterial={citySync.buyMaterialPack}
        onClaimMilestoneReward={citySync.claimMilestoneMaterialReward}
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
        authReady={citySync.authReady}
        isAuthenticated={Boolean(citySync.authUser && profile)}
        needsProfileSetup={citySync.needsProfileSetup}
        authBusy={citySync.authBusy}
        authError={citySync.authError}
        onClearAuthError={() => citySync.setAuthError('')}
        profile={profile}
        city={citySync.city}
        myTeam={myTeam}
        incomingInvites={citySync.incomingInvites}
        onCheckNickname={citySync.checkNicknameAvailability}
        onRegisterEmail={citySync.registerWithEmail}
        onLoginEmail={citySync.loginWithEmail}
        onSendPasswordReset={citySync.sendPasswordReset}
        onResendVerification={citySync.resendVerificationEmail}
        onRefreshVerification={citySync.refreshEmailVerification}
        onLoginGoogle={citySync.loginWithGoogle}
        onCompleteGoogleProfile={citySync.completeGoogleProfile}
        onLogout={citySync.logout}
        onDeleteAccount={citySync.deleteMyAccountAndData}
        isPasswordAccount={isPasswordAccount}
        onUpdateProfile={citySync.updateProfile}
        onInvitePlayer={citySync.sendTeamInvite}
        onRespondInvite={citySync.respondToInvite}
        onPlaySlingshot={() => void handlePlaySlingshot()}
        onQuickSandbox={() => void handleQuickSandbox()}
        arenaBusy={arenaBusy}
        appError={appError}
        onClearAppError={() => setAppError('')}
        onOpenTeams={(tab) => {
          setTeamHubTab(tab);
          setScreen('teams');
        }}
        onOpenCityMap={() => setScreen('city')}
        onBuyMaterial={citySync.buyMaterialPack}
        onClaimMilestoneReward={citySync.claimMilestoneMaterialReward}
        authEmailHint={citySync.authUser?.email ?? ''}
        authNameHint={citySync.authUser?.displayName ?? ''}
      />
    );
  }

  return (
    <GameErrorBoundary onReset={() => setScreen('menu')}>
      {content}
    </GameErrorBoundary>
  );
}
