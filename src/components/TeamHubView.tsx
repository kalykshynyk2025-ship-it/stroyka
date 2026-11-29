import React, { useState } from 'react';
import {
  ArrowLeft,
  Award,
  Check,
  Crown,
  Heart,
  LogOut,
  Map as MapIcon,
  Plus,
  Shield,
  ThumbsUp,
  Trophy,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { PLAYER_COLORS, TEAM_EMBLEMS } from '../../shared/catalog.ts';
import type { CityState, PlayerProfile, TeamData } from '../../shared/types.ts';
import { PlayerAvatar } from './GameIcons.tsx';

interface TeamHubViewProps {
  initialTab: 'teams' | 'create' | 'manage' | 'leaderboard';
  city: CityState;
  player: PlayerProfile;
  myTeam: TeamData | null;
  onCreateTeam: (params: {
    name: string;
    emblem: string;
    color: string;
    openJoin: boolean;
  }) => void;
  onRequestJoin: (teamId: string) => void;
  onAcceptRequest: (teamId: string, playerId: string) => void;
  onRejectRequest: (teamId: string, playerId: string) => void;
  onKickMember: (teamId: string, playerId: string) => void;
  onPromoteHelper: (teamId: string, playerId: string) => void;
  onTransferCaptain: (teamId: string, playerId: string) => void;
  onLeaveTeam: (teamId: string) => void;
  onEnterArena: (teamId: string) => void;
  onOpenCityMap: () => void;
  onBackToMenu: () => void;
}

export const TeamHubView: React.FC<TeamHubViewProps> = ({
  initialTab,
  city,
  player,
  myTeam,
  onCreateTeam,
  onRequestJoin,
  onAcceptRequest,
  onRejectRequest,
  onKickMember,
  onPromoteHelper,
  onTransferCaptain,
  onLeaveTeam,
  onEnterArena,
  onOpenCityMap,
  onBackToMenu,
}) => {
  const [tab, setTab] = useState<'teams' | 'create' | 'manage' | 'leaderboard'>(
    initialTab === 'manage' && !myTeam ? 'teams' : initialTab,
  );
  const [teamName, setTeamName] = useState('СтройОтряд');
  const [emblem, setEmblem] = useState('home');
  const [color, setColor] = useState(PLAYER_COLORS[0]);
  const [openJoin, setOpenJoin] = useState(true);
  const [kickConfirm, setKickConfirm] = useState<{
    playerId: string;
    name: string;
  } | null>(null);

  const isCaptain = myTeam?.captainId === player.id;
  const myMember = myTeam?.members.find((m) => m.id === player.id);
  const canAccept = isCaptain || myMember?.role === 'helper';

  const sortedTeams = [...city.teams].sort((a, b) => b.score - a.score);

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!teamName.trim()) return;
    onCreateTeam({ name: teamName.trim(), emblem, color, openJoin });
    setTab('manage');
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-[#75C5FA] via-[#B4E3FC] to-[#5AB949] p-4 sm:p-6 flex flex-col">
      {/* Top Bar */}
      <header className="max-w-[1160px] w-full mx-auto flex flex-wrap items-center justify-between gap-3 mb-6">
        <div className="flex items-center gap-2.5">
          <button
            onClick={onBackToMenu}
            className="px-4 py-2.5 rounded-2xl bg-[#F5E8D0] border-2 border-white text-[#7548E8] font-display font-extrabold text-sm flex items-center gap-2 shadow-[0_4px_0_rgba(117,72,232,0.2)] cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Меню</span>
          </button>

          <h1 className="font-display text-2xl sm:text-3xl font-black text-white drop-shadow-[0_3px_0_#4C24B5]">
            Команды и Город
          </h1>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={onOpenCityMap}
            className="px-4 py-2.5 rounded-2xl bg-[#48C9D8] border-2 border-white text-[#161038] font-display font-extrabold text-sm flex items-center gap-2 shadow-[0_4px_0_#208C9B] cursor-pointer"
          >
            <MapIcon className="w-4 h-4" />
            <span>Карта города</span>
          </button>

          {myTeam && (
            <button
              onClick={() => onEnterArena(myTeam.id)}
              className="px-5 py-2.5 rounded-2xl bg-[#B7F542] border-2 border-white text-[#7548E8] font-display font-black text-sm shadow-[0_4px_0_#7EB81B] cursor-pointer"
            >
              К рогатке!
            </button>
          )}
        </div>
      </header>

      {/* Main Milky Container */}
      <main className="max-w-[1160px] w-full mx-auto flex-1 bg-[#F5E8D0]/[0.96] border-4 border-white rounded-3xl shadow-[0_10px_0_#542DC2] overflow-hidden flex flex-col">
        {/* Sub-navigation tabs */}
        <div className="bg-[#7548E8] p-3 flex flex-wrap gap-2">
          <button
            onClick={() => setTab('teams')}
            className={`px-4 py-2 rounded-xl font-display font-extrabold text-xs sm:text-sm cursor-pointer ${
              tab === 'teams' ? 'bg-[#B7F542] text-[#7548E8]' : 'bg-white/15 text-white'
            }`}
          >
            Выбор команды ({city.teams.length})
          </button>
          <button
            onClick={() => setTab('create')}
            className={`px-4 py-2 rounded-xl font-display font-extrabold text-xs sm:text-sm cursor-pointer ${
              tab === 'create' ? 'bg-[#B7F542] text-[#7548E8]' : 'bg-white/15 text-white'
            }`}
          >
            Создать команду
          </button>
          {myTeam && (
            <button
              onClick={() => setTab('manage')}
              className={`px-4 py-2 rounded-xl font-display font-extrabold text-xs sm:text-sm cursor-pointer ${
                tab === 'manage' ? 'bg-[#B7F542] text-[#7548E8]' : 'bg-white/15 text-white'
              }`}
            >
              Моя команда ({myTeam.members.length})
            </button>
          )}
          <button
            onClick={() => setTab('leaderboard')}
            className={`px-4 py-2 rounded-xl font-display font-extrabold text-xs sm:text-sm cursor-pointer ${
              tab === 'leaderboard' ? 'bg-[#B7F542] text-[#7548E8]' : 'bg-white/15 text-white'
            }`}
          >
            Рейтинг города
          </button>
        </div>

        {/* Content Body */}
        <div className="p-5 sm:p-6 flex-1 overflow-y-auto thin-scroll">
          {/* 1. TEAMS BROWSER */}
          {tab === 'teams' && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {city.teams.map((t) => {
                const isMine = myTeam?.id === t.id;
                const requested = t.joinRequests.some((r) => r.playerId === player.id);
                return (
                  <div
                    key={t.id}
                    className={`rounded-2xl border-2 p-4 flex flex-col justify-between gap-4 ${
                      isMine ? 'bg-white border-[#7548E8]' : 'bg-white/80 border-white'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="w-4 h-4 rounded-full shrink-0"
                            style={{ backgroundColor: t.color }}
                          />
                          <h3 className="font-display font-black text-base text-[#2E1065] truncate">
                            {t.name}
                          </h3>
                        </div>
                        <span className="font-mono text-xs font-extrabold text-[#7548E8] tabular-nums">
                          Ур. {t.level}
                        </span>
                      </div>

                      <div className="text-xs text-slate-600 space-y-1 tabular-nums">
                        <div>Участников: {t.members.length} · Участок #{t.plotIndex + 1}</div>
                        <div>Блоков на участке: {t.blocks.filter((b) => b.onPlot).length} · Очков: {t.score}</div>
                        <div>{t.openJoin ? 'Свободный вход' : 'По заявке капитана'}</div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {isMine ? (
                        <button
                          onClick={() => onEnterArena(t.id)}
                          className="flex-1 py-2.5 rounded-xl bg-[#B7F542] text-[#7548E8] font-display font-black text-xs shadow-[0_3px_0_#7EB81B] cursor-pointer"
                        >
                          Перейти к стройке
                        </button>
                      ) : (
                        <button
                          onClick={() => onRequestJoin(t.id)}
                          disabled={requested}
                          className={`flex-1 py-2.5 rounded-xl font-display font-extrabold text-xs cursor-pointer ${
                            requested
                              ? 'bg-slate-200 text-slate-500'
                              : 'bg-[#7548E8] text-white shadow-[0_3px_0_#4C24B5]'
                          }`}
                        >
                          {requested
                            ? 'Заявка отправлена'
                            : t.openJoin
                            ? 'Вступить в команду'
                            : 'Подать заявку'}
                        </button>
                      )}
                      <button
                        onClick={() => onEnterArena(t.id)}
                        className="px-3 py-2.5 rounded-xl bg-[#48C9D8] text-[#161038] font-display font-extrabold text-xs cursor-pointer"
                      >
                        Осмотреть
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* 2. CREATE TEAM */}
          {tab === 'create' && (
            <form onSubmit={handleCreateSubmit} className="max-w-lg mx-auto space-y-4">
              <div>
                <label className="block text-xs font-extrabold text-[#2E1065] mb-1">
                  Название команды
                </label>
                <input
                  type="text"
                  value={teamName}
                  onChange={(e) => setTeamName(e.target.value)}
                  maxLength={32}
                  required
                  className="w-full px-4 py-3 rounded-2xl bg-white border-2 border-[#7548E8]/25 font-bold text-sm focus:outline-none focus:border-[#7548E8]"
                />
              </div>

              <div>
                <span className="block text-xs font-extrabold text-[#2E1065] mb-2">
                  Эмблема команды
                </span>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  {TEAM_EMBLEMS.map((em) => (
                    <button
                      type="button"
                      key={em.id}
                      onClick={() => setEmblem(em.id)}
                      className={`py-2 px-2 rounded-xl border-2 text-xs font-extrabold cursor-pointer ${
                        emblem === em.id
                          ? 'bg-[#B7F542] border-[#7548E8] text-[#7548E8]'
                          : 'bg-white border-white text-slate-700'
                      }`}
                    >
                      {em.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="block text-xs font-extrabold text-[#2E1065] mb-2">
                  Фирменный цвет участка
                </span>
                <div className="flex gap-2.5 flex-wrap">
                  {PLAYER_COLORS.map((clr) => (
                    <button
                      type="button"
                      key={clr}
                      onClick={() => setColor(clr)}
                      className={`w-9 h-9 rounded-full cursor-pointer ${
                        color === clr ? 'ring-3 ring-[#7548E8] ring-offset-2' : ''
                      }`}
                      style={{ backgroundColor: clr }}
                    />
                  ))}
                </div>
              </div>

              <label className="flex items-center gap-2.5 text-sm font-bold text-[#2E1065] cursor-pointer">
                <input
                  type="checkbox"
                  checked={openJoin}
                  onChange={(e) => setOpenJoin(e.target.checked)}
                  className="w-4 h-4 accent-[#7548E8]"
                />
                <span>Открытое вступление (игроки присоединяются сразу без заявки)</span>
              </label>

              <button
                type="submit"
                className="w-full py-3.5 rounded-2xl bg-[#FFB83D] hover:bg-[#FFCA63] text-[#3B1805] font-display font-black text-base shadow-[0_5px_0_#C97C10] flex items-center justify-center gap-2 cursor-pointer"
              >
                <Plus className="w-5 h-5" />
                <span>Создать команду и получить участок</span>
              </button>
            </form>
          )}

          {/* 3. MANAGE MY TEAM & STATS */}
          {tab === 'manage' && myTeam && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 space-y-4">
                <div className="bg-white rounded-2xl p-4 border border-[#7548E8]/15 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display font-black text-xl text-[#2E1065]">
                      {myTeam.name}
                    </h2>
                    <p className="text-xs font-semibold text-slate-600 tabular-nums">
                      Участок #{myTeam.plotIndex + 1} · Уровень {myTeam.level} · {myTeam.score} очков · {myTeam.blocks.filter((b) => b.onPlot).length} блоков
                    </p>
                  </div>
                  <button
                    onClick={() => {
                      onLeaveTeam(myTeam.id);
                      setTab('teams');
                    }}
                    className="px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-[#D95B4D] font-display font-extrabold text-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Покинуть</span>
                  </button>
                </div>

                {/* Members List */}
                <div className="space-y-2.5">
                  <div className="text-xs font-extrabold text-[#7548E8] uppercase">
                    Участники команды ({myTeam.members.length})
                  </div>
                  {myTeam.members.map((m) => (
                    <div
                      key={m.id}
                      className="bg-white/90 rounded-2xl p-3 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <PlayerAvatar avatarId={m.avatarId} color={m.color} size={38} />
                        <div className="min-w-0">
                          <div className="font-display font-extrabold text-sm text-[#2E1065] flex items-center gap-1.5">
                            <span className="truncate">{m.name}</span>
                            {m.role === 'captain' && (
                              <Crown className="w-3.5 h-3.5 text-[#FFB83D] shrink-0" />
                            )}
                            {m.role === 'helper' && (
                              <Shield className="w-3.5 h-3.5 text-[#48C9D8] shrink-0" />
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 tabular-nums">
                            {m.role === 'captain'
                              ? 'Капитан'
                              : m.role === 'helper'
                              ? 'Помощник'
                              : 'Участник'}{' '}
                            · {m.score} очк. · {m.blocksLaunched} бросков
                          </div>
                        </div>
                      </div>

                      {isCaptain && m.id !== player.id && (
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => onPromoteHelper(myTeam.id, m.id)}
                            title="Назначить/снять помощника"
                            className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#7548E8] cursor-pointer"
                          >
                            <Shield className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => onTransferCaptain(myTeam.id, m.id)}
                            title="Передать капитанство"
                            className="p-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-[#C97C10] cursor-pointer"
                          >
                            <Crown className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() =>
                              setKickConfirm({ playerId: m.id, name: m.name })
                            }
                            title="Исключить участника"
                            className="p-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-[#D95B4D] cursor-pointer"
                          >
                            <UserMinus className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Join Requests & Online Players Invite */}
              <div className="lg:col-span-5 space-y-4">
                <div className="bg-white/90 rounded-2xl p-4 space-y-3">
                  <div className="text-xs font-extrabold text-[#7548E8] uppercase">
                    Заявки на вступление ({myTeam.joinRequests.length})
                  </div>
                  {myTeam.joinRequests.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      Новых заявок пока нет.
                    </p>
                  ) : (
                    myTeam.joinRequests.map((req) => (
                      <div
                        key={req.playerId}
                        className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#F5E8D0]/60"
                      >
                        <div className="flex items-center gap-2">
                          <PlayerAvatar
                            avatarId={req.avatarId}
                            color={req.color}
                            size={30}
                          />
                          <span className="font-display font-bold text-xs text-[#2E1065]">
                            {req.playerName}
                          </span>
                        </div>
                        {canAccept && (
                          <div className="flex gap-1.5">
                            <button
                              onClick={() => onAcceptRequest(myTeam.id, req.playerId)}
                              className="p-1.5 rounded-lg bg-[#B7F542] text-[#7548E8] cursor-pointer"
                            >
                              <Check className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => onRejectRequest(myTeam.id, req.playerId)}
                              className="p-1.5 rounded-lg bg-rose-100 text-[#D95B4D] cursor-pointer"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>

                <div className="bg-white/90 rounded-2xl p-4 space-y-2.5">
                  <div className="text-xs font-extrabold text-[#7548E8] uppercase">
                    Игроки онлайн в городе ({city.onlinePlayers.length})
                  </div>
                  {city.onlinePlayers.length === 0 ? (
                    <p className="text-xs text-slate-500">Подключаемся к серверу...</p>
                  ) : (
                    city.onlinePlayers.map((op) => (
                      <div
                        key={op.id}
                        className="flex items-center justify-between text-xs py-1"
                      >
                        <div className="flex items-center gap-2">
                          <PlayerAvatar avatarId={op.avatarId} color={op.color} size={26} />
                          <span className="font-bold text-[#2E1065]">{op.name}</span>
                        </div>
                        <span className="text-[11px] text-slate-500">
                          {op.teamId ? 'В команде' : 'Свободен'}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 4. CITY LEADERBOARD */}
          {tab === 'leaderboard' && (
            <div className="space-y-3">
              {sortedTeams.map((t, idx) => (
                <div
                  key={t.id}
                  className="bg-white/90 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="font-mono font-black text-base text-[#7548E8] w-6 tabular-nums">
                      #{idx + 1}
                    </span>
                    <span
                      className="w-4 h-4 rounded-full shrink-0"
                      style={{ backgroundColor: t.color }}
                    />
                    <div className="min-w-0">
                      <div className="font-display font-black text-base text-[#2E1065] truncate">
                        {t.name}
                      </div>
                      <div className="text-xs text-slate-500 tabular-nums">
                        Ур. {t.level} · {t.blocks.filter((b) => b.onPlot).length} бл. ·{' '}
                        {t.completedHouse ? 'Дом сдан' : 'Идёт стройка'}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 tabular-nums">
                    <span className="text-xs font-bold text-[#D95B4D] flex items-center gap-1">
                      <Heart className="w-3.5 h-3.5" /> {t.likes.length}
                    </span>
                    <span className="text-xs font-bold text-[#7548E8] flex items-center gap-1">
                      <ThumbsUp className="w-3.5 h-3.5" /> {t.votes.length}
                    </span>
                    <span className="font-mono font-black text-sm text-[#2E1065]">
                      {t.score} очк.
                    </span>
                    <button
                      onClick={() => onEnterArena(t.id)}
                      className="px-3.5 py-2 rounded-xl bg-[#48C9D8] text-[#161038] font-display font-extrabold text-xs cursor-pointer"
                    >
                      Посетить
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>

      {/* Kick Confirmation Modal */}
      {kickConfirm && myTeam && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-[#F5E8D0] border-4 border-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <h3 className="font-display font-black text-lg text-[#2E1065]">
              Исключить игрока {kickConfirm.name}?
            </h3>
            <p className="text-sm text-slate-700 leading-relaxed">
              Игрок покинет команду, но все построенные им части дома останутся собственностью команды и сохранятся на участке.
            </p>
            <div className="flex justify-end gap-3">
              <button
                onClick={() => setKickConfirm(null)}
                className="px-4 py-2 rounded-xl bg-white font-display font-bold text-sm text-slate-700 cursor-pointer"
              >
                Отмена
              </button>
              <button
                onClick={() => {
                  onKickMember(myTeam.id, kickConfirm.playerId);
                  setKickConfirm(null);
                }}
                className="px-4 py-2 rounded-xl bg-[#D95B4D] text-white font-display font-extrabold text-sm cursor-pointer"
              >
                Подтвердить исключение
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
