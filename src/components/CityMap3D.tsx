import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  ArrowLeft,
  Building2,
  Eye,
  Heart,
  Hammer,
  ThumbsUp,
  Trophy,
  Users,
} from 'lucide-react';
import { CITY_MILESTONES } from '../../shared/catalog.ts';
import type { CityState, PlayerProfile, TeamData } from '../../shared/types.ts';
import { createElementMesh3D, createMaterialBank } from '../utils/blocks3d.ts';

interface CityMap3DProps {
  city: CityState;
  player: PlayerProfile;
  myTeamId: string | null;
  onVisitTeam: (teamId: string) => void;
  onLikeTeam: (teamId: string) => void;
  onVoteTeam: (teamId: string) => void;
  onSetTargetHouses: (target: number) => void;
  onOpenTeams: () => void;
  onOpenLeaderboard: () => void;
  onBackToMenu: () => void;
}

function getPlotCoordinates(plotIndex: number): [number, number] {
  const cols = 4;
  const spacingX = 14;
  const spacingZ = 13;
  const col = plotIndex % cols;
  const row = Math.floor(plotIndex / cols);
  const x = (col - 1.5) * spacingX;
  const z = (row - 0.5) * spacingZ;
  return [x, z];
}

export const CityMap3D: React.FC<CityMap3DProps> = ({
  city,
  player,
  myTeamId,
  onVisitTeam,
  onLikeTeam,
  onVoteTeam,
  onSetTargetHouses,
  onOpenTeams,
  onOpenLeaderboard,
  onBackToMenu,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);
  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(
    myTeamId ?? city.teams[0]?.id ?? null,
  );

  const selectedTeam: TeamData | undefined =
    city.teams.find((t) => t.id === selectedTeamId) ?? city.teams[0];

  const completedHousesCount = city.teams.filter(
    (t) => t.completedHouse || t.blocks.filter((b) => b.onPlot).length >= 5,
  ).length;
  const progressPct = Math.min(
    100,
    Math.round((completedHousesCount / Math.max(1, city.targetHouses)) * 100),
  );
  const currentMilestone =
    [...CITY_MILESTONES].reverse().find((m) => completedHousesCount >= m.houses) ??
    { houses: city.targetHouses, label: 'Растущий квартал' };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas');
        const gl = probe.getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2),
    );
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(container.clientWidth, container.clientHeight);
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglFailed(true);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#7CC8FA');
    scene.fog = new THREE.Fog('#B3E3FD', 45, 130);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(
      46,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.2,
      220,
    );
    camera.position.set(0, 26, 36);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.maxPolarAngle = Math.PI / 2 - 0.08;
    controls.minDistance = 12;
    controls.maxDistance = 75;
    controls.target.set(0, 1, 0);

    // Lighting
    scene.add(new THREE.HemisphereLight('#E0F4FF', '#4D8E3E', 0.88));
    const sun = new THREE.DirectionalLight('#FFF3D6', 1.75);
    sun.position.set(24, 38, 26);
    sun.castShadow = !isSoftwareGl;
    sun.shadow.mapSize.width = 1024;
    sun.shadow.mapSize.height = 1024;
    sun.shadow.camera.near = 4;
    sun.shadow.camera.far = 95;
    sun.shadow.camera.left = -35;
    sun.shadow.camera.right = 35;
    sun.shadow.camera.top = 35;
    sun.shadow.camera.bottom = -35;
    scene.add(sun);

    const bank = createMaterialBank(renderer.capabilities.getMaxAnisotropy());

    // Grass City Ground & Roads
    const grass = new THREE.Mesh(
      new THREE.PlaneGeometry(200, 200),
      new THREE.MeshStandardMaterial({ color: '#58BA48', roughness: 0.9 }),
    );
    grass.rotation.x = -Math.PI / 2;
    grass.receiveShadow = true;
    scene.add(grass);

    const roadMat = new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.85 });
    const stripeMat = new THREE.MeshStandardMaterial({ color: '#F5E8D0', roughness: 0.7 });

    // Horizontal & Vertical City Avenues
    const mainRoadX = new THREE.Mesh(new THREE.BoxGeometry(72, 0.06, 4.2), roadMat);
    mainRoadX.position.set(0, 0.03, 0);
    mainRoadX.receiveShadow = true;
    scene.add(mainRoadX);

    const mainRoadZ = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.06, 56), roadMat);
    mainRoadZ.position.set(0, 0.03, 0);
    mainRoadZ.receiveShadow = true;
    scene.add(mainRoadZ);

    // Central Plaza Monument
    const plaza = new THREE.Mesh(
      new THREE.CylinderGeometry(4.4, 4.8, 0.22, 24),
      new THREE.MeshStandardMaterial({ color: '#F5E8D0', roughness: 0.7 }),
    );
    plaza.position.set(0, 0.11, 0);
    plaza.receiveShadow = true;
    scene.add(plaza);

    const monument = new THREE.Mesh(
      new THREE.OctahedronGeometry(1.1, 0),
      new THREE.MeshStandardMaterial({ color: '#7548E8', roughness: 0.3, metalness: 0.4 }),
    );
    monument.position.set(0, 1.9, 0);
    monument.castShadow = true;
    scene.add(monument);

    // Park Trees around perimeter
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#A96D43', roughness: 0.8 });
    const leafMat = new THREE.MeshStandardMaterial({ color: '#2F8F3D', roughness: 0.85 });
    const treeCoords = [
      [-26, -12],
      [26, -12],
      [-26, 12],
      [26, 12],
      [-12, -20],
      [12, -20],
      [-12, 20],
      [12, 20],
    ];
    for (const [tx, tz] of treeCoords) {
      const tg = new THREE.Group();
      tg.position.set(tx, 0, tz);
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.36, 1.8, 8), trunkMat);
      trunk.position.y = 0.9;
      trunk.castShadow = true;
      const crown = new THREE.Mesh(new THREE.ConeGeometry(1.4, 2.8, 10), leafMat);
      crown.position.y = 2.7;
      crown.castShadow = true;
      tg.add(trunk, crown);
      scene.add(tg);
    }

    // Team Plots & Built Houses!
    const clickablePlots: THREE.Object3D[] = [];
    const totalPlotsToShow = Math.max(8, city.teams.length + 2);

    for (let idx = 0; idx < totalPlotsToShow; idx++) {
      const [px, pz] = getPlotCoordinates(idx);
      // Offset away from central plaza
      const worldX = px + (px >= 0 ? 3 : -3);
      const worldZ = pz + (pz >= 0 ? 4 : -4);

      const team = city.teams.find((t) => t.plotIndex === idx);
      const plotGroup = new THREE.Group();
      plotGroup.position.set(worldX, 0, worldZ);

      const pad = new THREE.Mesh(
        new THREE.BoxGeometry(9.4, 0.3, 7.4),
        new THREE.MeshStandardMaterial({
          color: team ? '#E5E0D8' : '#CBD5E1',
          roughness: 0.85,
        }),
      );
      pad.position.y = 0.15;
      pad.receiveShadow = true;
      pad.userData.teamId = team?.id;
      plotGroup.add(pad);
      if (team) clickablePlots.push(pad);

      const border = new THREE.Mesh(
        new THREE.BoxGeometry(9.8, 0.14, 7.8),
        new THREE.MeshStandardMaterial({
          color: team ? team.color : '#94A3B8',
          roughness: 0.5,
        }),
      );
      border.position.y = 0.07;
      plotGroup.add(border);

      // Render every team's real 3D blocks onto their city plot!
      if (team) {
        for (const blk of team.blocks) {
          if (!blk.onPlot) continue;
          const mesh = createElementMesh3D(
            blk.shapeId,
            blk.materialId,
            bank,
            blk.ownerColor,
          );
          mesh.position.set(
            blk.position[0],
            Math.max(0.3, blk.position[1]),
            blk.position[2],
          );
          mesh.quaternion.set(...blk.quaternion);
          mesh.userData.teamId = team.id;
          plotGroup.add(mesh);
          clickablePlots.push(mesh);
        }
      }

      scene.add(plotGroup);
    }

    // Raycast click to select team plot in 3D
    const raycaster = new THREE.Raycaster();
    const mouse = new THREE.Vector2();
    let downPos = { x: 0, y: 0 };

    const onPointerDown = (e: PointerEvent) => {
      downPos = { x: e.clientX, y: e.clientY };
    };
    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(mouse, camera);
      const hits = raycaster.intersectObjects(clickablePlots, true);
      if (hits.length > 0) {
        let obj: THREE.Object3D | null = hits[0].object;
        while (obj && !obj.userData.teamId) obj = obj.parent;
        if (obj?.userData.teamId) {
          setSelectedTeamId(obj.userData.teamId);
        }
      }
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    if (!isSoftwareGl) renderer.compile(scene, camera);

    const onResize = () => {
      if (!container) return;
      camera.aspect = container.clientWidth / Math.max(1, container.clientHeight);
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
    };
    window.addEventListener('resize', onResize);

    let frameId = 0;
    let disposed = false;
    const clock = new THREE.Clock();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext | null;
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 50);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const tick = () => {
      if (disposed) return;
      const dt = Math.min(0.05, clock.getDelta());
      monument.rotation.y += dt * 0.7;
      controls.update();
      renderer.render(scene, camera);

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      controls.dispose();
      bank.dispose();
      envTex.dispose();
      stripeMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [city.teams]);

  if (webglFailed) {
    return (
      <div className="min-h-screen w-full bg-gradient-to-b from-[#7CC8FA] to-[#58BA48] flex items-center justify-center p-6">
        <div className="bg-[#F5E8D0] border-4 border-white rounded-3xl p-6 max-w-md w-full text-center shadow-[0_10px_0_#542DC2] space-y-4">
          <h2 className="font-display text-xl font-black text-[#2E1065]">
            3D-карта города недоступна
          </h2>
          <p className="text-sm text-slate-700">
            Ваш браузер не смог инициализировать WebGL для карты города.
          </p>
          <button
            onClick={onBackToMenu}
            className="px-6 py-3 rounded-2xl bg-[#B7F542] text-[#7548E8] font-display font-black text-sm shadow-[0_4px_0_#7EB81B] cursor-pointer"
          >
            Вернуться в меню
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-screen w-screen overflow-hidden select-none">
      {/* Full 3D City Viewport */}
      <div ref={mountRef} className="absolute inset-0 z-0" />

      {/* Top City Progress HUD */}
      <header className="relative z-10 px-3 sm:px-5 pt-3 flex flex-wrap items-center justify-between gap-3 pointer-events-none">
        <div className="flex items-center gap-2 pointer-events-auto">
          <button
            onClick={onBackToMenu}
            className="h-10 px-3 rounded-2xl bg-[#F5E8D0]/[0.94] border-2 border-white text-[#7548E8] font-display font-extrabold text-xs flex items-center gap-1.5 shadow-[0_4px_0_rgba(117,72,232,0.2)] cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Меню</span>
          </button>

          <div className="bg-[#F5E8D0]/[0.94] border-2 border-white rounded-2xl px-3.5 py-2 shadow-[0_4px_0_rgba(117,72,232,0.2)] flex items-center gap-3">
            <Building2 className="w-5 h-5 text-[#7548E8]" />
            <div>
              <div className="font-display text-xs font-black text-[#2E1065] leading-tight">
                Общий город · {currentMilestone.label}
              </div>
              <div className="flex items-center gap-2 mt-0.5">
                <div className="w-24 h-2 bg-white rounded-full overflow-hidden border border-[#7548E8]/20">
                  <div
                    className="h-full bg-[#B7F542]"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <span className="font-mono text-[11px] font-extrabold text-[#7548E8] tabular-nums">
                  {completedHousesCount}/{city.targetHouses} домов
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 pointer-events-auto">
          {/* Configurable City Target */}
          <div className="hidden md:flex items-center gap-1 bg-[#F5E8D0]/[0.94] border-2 border-white rounded-2xl p-1 shadow-[0_4px_0_rgba(117,72,232,0.18)]">
            <span className="text-[11px] font-bold text-slate-600 px-2">Цель:</span>
            {[10, 30, 60, 100].map((t) => (
              <button
                key={t}
                onClick={() => onSetTargetHouses(t)}
                className={`px-2 py-1 rounded-xl font-mono text-[11px] font-extrabold cursor-pointer ${
                  city.targetHouses === t
                    ? 'bg-[#7548E8] text-white'
                    : 'text-[#2E1065] hover:bg-white/70'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          <button
            onClick={onOpenTeams}
            className="h-10 px-3.5 rounded-2xl bg-[#FFB83D] border-2 border-white text-[#3B1805] font-display font-extrabold text-xs flex items-center gap-1.5 shadow-[0_4px_0_#C97C10] cursor-pointer"
          >
            <Users className="w-4 h-4" />
            <span>Команды ({city.teams.length})</span>
          </button>

          <button
            onClick={onOpenLeaderboard}
            className="h-10 px-3.5 rounded-2xl bg-[#7548E8] border-2 border-white text-white font-display font-extrabold text-xs flex items-center gap-1.5 shadow-[0_4px_0_#4C24B5] cursor-pointer"
          >
            <Trophy className="w-4 h-4 text-[#B7F542]" />
            <span>Рейтинг</span>
          </button>
        </div>
      </header>

      {/* Bottom Selected Plot Inspection Card + Quick Team Switcher */}
      <div className="fixed bottom-4 inset-x-4 z-20 flex flex-col items-center gap-2.5 pointer-events-none">
        {city.teams.length === 0 && (
          <div className="max-w-md w-full bg-[#F5E8D0]/[0.96] border-2 border-white rounded-3xl p-4 text-center shadow-[0_6px_0_rgba(117,72,232,0.22)] pointer-events-auto space-y-2">
            <div className="font-display font-black text-sm text-[#2E1065]">
              Участки города ждут первых строителей!
            </div>
            <button
              onClick={onOpenTeams}
              className="px-4 py-2 rounded-xl bg-[#B7F542] text-[#7548E8] font-display font-black text-xs shadow-[0_3px_0_#7EB81B] cursor-pointer"
            >
              Создать команду и занять участок
            </button>
          </div>
        )}
        {selectedTeam && (
          <div className="max-w-xl w-full bg-[#F5E8D0]/[0.96] border-2 border-white rounded-3xl p-4 shadow-[0_6px_0_rgba(117,72,232,0.22)] flex flex-wrap items-center justify-between gap-3 pointer-events-auto">
            <div className="flex items-center gap-3 min-w-0">
              <span
                className="w-5 h-5 rounded-full shrink-0 border-2 border-white shadow-xs"
                style={{ backgroundColor: selectedTeam.color }}
              />
              <div className="min-w-0">
                <div className="font-display font-black text-base text-[#2E1065] truncate">
                  {selectedTeam.name}
                </div>
                <div className="text-xs font-semibold text-slate-600 tabular-nums">
                  Участок #{selectedTeam.plotIndex + 1} · {selectedTeam.blocks.filter((b) => b.onPlot).length} бл. · {selectedTeam.score} очк. · Ур. {selectedTeam.level}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => onLikeTeam(selectedTeam.id)}
                className={`px-3 py-2 rounded-xl font-display font-extrabold text-xs flex items-center gap-1.5 cursor-pointer ${
                  selectedTeam.likes.includes(player.id)
                    ? 'bg-[#D95B4D] text-white'
                    : 'bg-white text-[#D95B4D]'
                }`}
              >
                <Heart className="w-3.5 h-3.5" />
                <span>{selectedTeam.likes.length}</span>
              </button>
              <button
                onClick={() => onVoteTeam(selectedTeam.id)}
                className={`px-3 py-2 rounded-xl font-display font-extrabold text-xs flex items-center gap-1.5 cursor-pointer ${
                  selectedTeam.votes.includes(player.id)
                    ? 'bg-[#7548E8] text-white'
                    : 'bg-white text-[#7548E8]'
                }`}
              >
                <ThumbsUp className="w-3.5 h-3.5" />
                <span>{selectedTeam.votes.length}</span>
              </button>
              <button
                onClick={() => onVisitTeam(selectedTeam.id)}
                className="px-4 py-2 rounded-xl bg-[#B7F542] hover:bg-[#CAFA66] text-[#7548E8] font-display font-black text-xs shadow-[0_3px_0_#7EB81B] flex items-center gap-1.5 cursor-pointer"
              >
                {selectedTeam.id === myTeamId ? (
                  <>
                    <Hammer className="w-3.5 h-3.5" />
                    <span>Строить!</span>
                  </>
                ) : (
                  <>
                    <Eye className="w-3.5 h-3.5" />
                    <span>Посетить дом</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {/* Quick Team Plots Strip */}
        <div className="max-w-3xl w-full flex items-center gap-2 overflow-x-auto thin-scroll pb-1 pointer-events-auto justify-center">
          {city.teams.map((t) => (
            <button
              key={t.id}
              onClick={() => setSelectedTeamId(t.id)}
              className={`px-3 py-1.5 rounded-2xl border-2 font-display text-xs font-extrabold flex items-center gap-2 shrink-0 cursor-pointer ${
                selectedTeam?.id === t.id
                  ? 'bg-[#7548E8] border-white text-white'
                  : 'bg-[#F5E8D0]/[0.94] border-white text-[#2E1065]'
              }`}
            >
              <span
                className="w-2.5 h-2.5 rounded-full"
                style={{ backgroundColor: t.color }}
              />
              <span>{t.name}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
