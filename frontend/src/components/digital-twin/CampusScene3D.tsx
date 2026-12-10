import React, { Component, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Html, OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import { Camera, Compass, Layers, Maximize2 } from "lucide-react";
import { useTheme } from "../../context/ThemeContext";
import { usePrefersReducedMotion } from "../../hooks/useMotion";
import {
  BuildingRecord,
  CampusZone,
  getHeatmapColors,
  RoomRecord,
  RoomStatus,
  STATUS_META,
} from "./types";

interface SceneProps {
  buildings: BuildingRecord[];
  campusZones: CampusZone[];
  rooms: RoomRecord[];
  selectedBuilding: string;
  selectedFloor: number;
  selectedRoomId: number | null;
  viewOverlay: "status" | "heatmap";
  geometryNotice: string;
  onSelectBuilding: (buildingName: string) => void;
  onSelectFloor: (floorNum: number) => void;
  onSelectRoom: (roomId: number) => void;
  onWebGLFallback: (reason: string) => void;
}

function detectWebGLAvailable(): boolean {
  try {
    const canvas = document.createElement("canvas");
    return !!(
      window.WebGLRenderingContext &&
      (canvas.getContext("webgl2") || canvas.getContext("webgl") || canvas.getContext("experimental-webgl"))
    );
  } catch {
    return false;
  }
}

class WebGLErrorBoundary extends Component<
  { onError: (reason: string) => void; children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error) {
    this.props.onError(error.message || "3D rendering context failed");
  }
  render() {
    if (this.state.failed) return null;
    return this.props.children;
  }
}

/** Instanced trees & palms placed strictly along estimated green zones (2 draw calls per type). */
const InstancedCampusFoliage: React.FC<{ sharedGeos: any; sharedMats: any }> = ({
  sharedGeos,
  sharedMats,
}) => {
  const treeCoords = useMemo(
    () => [
      // West & East garden buffers
      [-37, -10], [-36, -3], [-38, 5], [-36, 13], [-34, 21],
      [35, -10], [36, -2], [35, 6], [37, 14], [36, 22],
      // South perimeter park
      [-28, 28], [-19, 27], [-10, 29], [0, 28], [10, 27], [19, 29], [28, 28],
      // North drive tree line
      [-30, -28], [-15, -28], [15, -28], [30, -28],
      // Courtyard accents
      [-9, 3], [9, 3], [-20, 12], [11, 20],
    ],
    []
  );

  const palmCoords = useMemo(
    () => [
      [-11, -3], [-7, -3], [7, -3], [11, -3],
      [-32, -8], [-32, 8], [31, -8], [31, 8],
      [-4, 7], [4, 7], [-25, 25], [25, 25],
    ],
    []
  );

  const trunkRef = useRef<THREE.InstancedMesh>(null);
  const canopyRef = useRef<THREE.InstancedMesh>(null);
  const palmTrunkRef = useRef<THREE.InstancedMesh>(null);
  const palmCrownRef = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    const dummy = new THREE.Object3D();
    treeCoords.forEach(([x, z], i) => {
      const scale = 0.85 + ((i * 17) % 5) * 0.08;
      dummy.position.set(x, 1.0 * scale, z);
      dummy.scale.set(scale, scale, scale);
      dummy.updateMatrix();
      trunkRef.current?.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x, 2.4 * scale, z);
      dummy.scale.set(scale, scale * 1.05, scale);
      dummy.updateMatrix();
      canopyRef.current?.setMatrixAt(i, dummy.matrix);
    });
    if (trunkRef.current) trunkRef.current.instanceMatrix.needsUpdate = true;
    if (canopyRef.current) canopyRef.current.instanceMatrix.needsUpdate = true;

    palmCoords.forEach(([x, z], i) => {
      const h = 0.9 + (i % 3) * 0.14;
      dummy.position.set(x, 1.8 * h, z);
      dummy.scale.set(1, h, 1);
      dummy.updateMatrix();
      palmTrunkRef.current?.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x, 3.6 * h, z);
      dummy.scale.set(1.1, 0.55, 1.1);
      dummy.updateMatrix();
      palmCrownRef.current?.setMatrixAt(i, dummy.matrix);
    });
    if (palmTrunkRef.current) palmTrunkRef.current.instanceMatrix.needsUpdate = true;
    if (palmCrownRef.current) palmCrownRef.current.instanceMatrix.needsUpdate = true;
  }, [treeCoords, palmCoords]);

  return (
    <group name="campus-foliage">
      <instancedMesh
        ref={trunkRef}
        args={[sharedGeos.trunk, sharedMats.bark, treeCoords.length]}
        castShadow
      />
      <instancedMesh
        ref={canopyRef}
        args={[sharedGeos.canopy, sharedMats.foliage, treeCoords.length]}
        castShadow
      />
      <instancedMesh
        ref={palmTrunkRef}
        args={[sharedGeos.palmTrunk, sharedMats.bark, palmCoords.length]}
        castShadow
      />
      <instancedMesh
        ref={palmCrownRef}
        args={[sharedGeos.palmCrown, sharedMats.palmLeaf, palmCoords.length]}
        castShadow
      />
    </group>
  );
};

/** Camera preset controller synchronizing OrbitControls smoothly on demand via bounded lerp. */
const CameraController: React.FC<{
  targetPos: [number, number, number];
  lookAt: [number, number, number];
  presetTick: number;
}> = ({ targetPos, lookAt, presetTick }) => {
  const { camera, invalidate } = useThree();
  const controlsRef = useRef<any>(null);
  const prefersReduced = usePrefersReducedMotion();
  const desiredPos = useRef(new THREE.Vector3(targetPos[0], targetPos[1], targetPos[2]));
  const desiredTarget = useRef(new THREE.Vector3(lookAt[0], lookAt[1], lookAt[2]));
  const isTransitioning = useRef(false);
  const firstMount = useRef(true);

  useEffect(() => {
    desiredPos.current.set(targetPos[0], targetPos[1], targetPos[2]);
    desiredTarget.current.set(lookAt[0], lookAt[1], lookAt[2]);

    if (firstMount.current || prefersReduced) {
      firstMount.current = false;
      camera.position.copy(desiredPos.current);
      if (controlsRef.current) {
        controlsRef.current.target.copy(desiredTarget.current);
        controlsRef.current.update();
      }
      isTransitioning.current = false;
      invalidate();
      return;
    }

    isTransitioning.current = true;
    invalidate();
  }, [
    presetTick,
    targetPos[0],
    targetPos[1],
    targetPos[2],
    lookAt[0],
    lookAt[1],
    lookAt[2],
    prefersReduced,
    camera,
    invalidate,
  ]);

  useFrame((_, delta) => {
    if (!isTransitioning.current) return;
    const alpha = Math.min(1, delta * 5.2);
    camera.position.lerp(desiredPos.current, alpha);
    if (controlsRef.current) {
      controlsRef.current.target.lerp(desiredTarget.current, alpha);
      controlsRef.current.update();
    }

    const posDist = camera.position.distanceTo(desiredPos.current);
    const tgtDist = controlsRef.current
      ? controlsRef.current.target.distanceTo(desiredTarget.current)
      : 0;

    if (posDist < 0.06 && tgtDist < 0.06) {
      camera.position.copy(desiredPos.current);
      if (controlsRef.current) {
        controlsRef.current.target.copy(desiredTarget.current);
        controlsRef.current.update();
      }
      isTransitioning.current = false;
    }
    invalidate();
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping={false}
      minDistance={10}
      maxDistance={92}
      maxPolarAngle={Math.PI / 2 - 0.08}
      onStart={() => {
        isTransitioning.current = false;
      }}
      onChange={() => invalidate()}
    />
  );
};

/** Procedural multi-storey architectural block with floor cutaway + interactive 3D rooms. */
const ArchitecturalBuilding: React.FC<{
  building: BuildingRecord;
  rooms: RoomRecord[];
  isSelectedBuilding: boolean;
  isHoveredBuilding: boolean;
  isolatedFloor: number;
  selectedRoomId: number | null;
  viewOverlay: "status" | "heatmap";
  hoveredRoomId: number | null;
  onHoverBuilding: (name: string | null) => void;
  onHoverRoom: (id: number | null) => void;
  onSelectBuilding: (name: string) => void;
  onSelectRoom: (id: number) => void;
}> = ({
  building,
  rooms,
  isSelectedBuilding,
  isHoveredBuilding,
  isolatedFloor,
  selectedRoomId,
  viewOverlay,
  hoveredRoomId,
  onHoverBuilding,
  onHoverRoom,
  onSelectBuilding,
  onSelectRoom,
}) => {
  const { invalidate } = useThree();
  const w = Math.max(8, building.footprint_w || 18);
  const d = Math.max(6, building.footprint_d || 11);
  const fh = Math.max(2.6, building.floor_height || 3.4);
  const storeys = Math.max(1, building.schematic_floors || 3);

  const cutawayActive =
    isolatedFloor !== -1 && (isSelectedBuilding || selectedRoomId !== null || isolatedFloor > 0);
  const visibleStoreys = cutawayActive ? Math.min(storeys, isolatedFloor) : storeys;

  // Arrange rooms belonging to the visible cutaway floor cleanly inside the building footprint
  const cutawayFloorRooms = useMemo(() => {
    if (!cutawayActive) return [];
    const onFloor = rooms.filter((r) => r.floor === isolatedFloor);
    const cols = Math.max(2, Math.ceil(onFloor.length / 2));
    const rows = Math.max(1, Math.ceil(onFloor.length / cols));
    const cellW = (w - 2.4) / cols;
    const cellD = (d - 3.0) / Math.max(1, rows);
    return onFloor.map((room, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const rx = -w / 2 + 1.2 + cellW * (col + 0.5);
      const rz = -d / 2 + 1.5 + cellD * (row + 0.5) + (rows > 1 && row === 0 ? -0.35 : 0.35);
      return {
        room,
        x: rx,
        z: rz,
        w: Math.max(1.8, cellW - 0.55),
        d: Math.max(1.8, cellD - 0.7),
      };
    });
  }, [cutawayActive, rooms, isolatedFloor, w, d]);

  const wallColor = building.facade_color || "#F3EFE6";
  const roofColor = building.roof_color || "#A6523B";
  const windowBays = Math.max(3, building.window_density || 6);

  return (
    <group position={[building.site_x, 0, building.site_z]}>
      {/* Stepped stone foundation plinth with selection/hover feedback */}
      <mesh
        position={[0, 0.2, 0]}
        receiveShadow
        castShadow
        onClick={(e) => {
          e.stopPropagation();
          onSelectBuilding(building.name);
        }}
        onPointerOver={(e) => {
          e.stopPropagation();
          document.body.style.cursor = "pointer";
          onHoverBuilding(building.name);
          invalidate();
        }}
        onPointerOut={() => {
          document.body.style.cursor = "default";
          onHoverBuilding(null);
          invalidate();
        }}
      >
        <boxGeometry args={[w + 1.2, 0.4, d + 1.2]} />
        <meshStandardMaterial
          color={isSelectedBuilding ? "#A6D6BC" : isHoveredBuilding ? "#C6E3D2" : "#CED6D0"}
          emissive={isSelectedBuilding || isHoveredBuilding ? "#1C9564" : "#000000"}
          emissiveIntensity={isSelectedBuilding ? 0.14 : isHoveredBuilding ? 0.09 : 0}
          roughness={0.8}
        />
      </mesh>

      {/* Architectural Glazed Stairwell / Lift Core Tower (attached right wing for multi-storey blocks) */}
      {visibleStoreys >= 2 && (
        <group position={[w / 2 + 0.85, 0.4, 0]}>
          <mesh position={[0, (visibleStoreys * fh) / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[1.65, visibleStoreys * fh + 0.35, Math.min(3.6, d * 0.42)]} />
            <meshStandardMaterial color="#E6ECE8" roughness={0.75} />
          </mesh>
          <mesh position={[0.84, (visibleStoreys * fh) / 2, 0]}>
            <boxGeometry args={[0.06, visibleStoreys * fh - 0.6, Math.min(2.2, d * 0.24)]} />
            <meshStandardMaterial color="#345F57" metalness={0.25} roughness={0.22} />
          </mesh>
          {!cutawayActive && (
            <mesh position={[0, visibleStoreys * fh + 0.36, 0]} castShadow>
              <boxGeometry args={[1.85, 0.35, Math.min(3.8, d * 0.46)]} />
              <meshStandardMaterial color={isSelectedBuilding ? "#145C3B" : roofColor} roughness={0.7} />
            </mesh>
          )}
        </group>
      )}

      {/* Entrance Portico & Glazed Double Doors (front +Z facade) */}
      <group position={[0, 0.4, d / 2 + 0.55]}>
        <mesh position={[0, 1.4, 0]} castShadow>
          <boxGeometry args={[4.4, 2.8, 1.3]} />
          <meshStandardMaterial color="#E6ECE8" roughness={0.7} />
        </mesh>
        <mesh position={[0, 2.85, 0.15]} castShadow>
          <boxGeometry args={[5.0, 0.32, 1.9]} />
          <meshStandardMaterial color={isSelectedBuilding ? "#0F5132" : roofColor} roughness={0.65} />
        </mesh>
        <mesh position={[0, 1.15, 0.68]}>
          <boxGeometry args={[2.2, 2.0, 0.08]} />
          <meshStandardMaterial color="#27473D" metalness={0.25} roughness={0.3} />
        </mesh>
      </group>

      {/* Multi-storey architectural blocks */}
      {Array.from({ length: visibleStoreys }).map((_, idx) => {
        const floorNum = idx + 1;
        const yBottom = 0.4 + idx * fh;
        const isCutFloor = cutawayActive && floorNum === isolatedFloor;

        return (
          <group key={floorNum} position={[0, yBottom, 0]}>
            {/* Floor slab string course */}
            <mesh position={[0, 0.12, 0]} receiveShadow castShadow>
              <boxGeometry args={[w + 0.35, 0.24, d + 0.35]} />
              <meshStandardMaterial
                color={isSelectedBuilding ? "#D7E6DD" : "#E1E7E3"}
                roughness={0.8}
              />
            </mesh>

            {isCutFloor ? (
              /* Floor Cutaway: low perimeter glass/wall rim + live 3D interactive Room Volumes */
              <group>
                {/* Floor deck */}
                <mesh position={[0, 0.26, 0]} receiveShadow>
                  <boxGeometry args={[w - 0.4, 0.08, d - 0.4]} />
                  <meshStandardMaterial color="#F7F9F7" roughness={0.9} />
                </mesh>
                {/* Central corridor runner */}
                <mesh position={[0, 0.31, 0]}>
                  <boxGeometry args={[w - 1.2, 0.02, 1.0]} />
                  <meshStandardMaterial color="#DDE6E0" roughness={0.9} />
                </mesh>
                {/* Low perimeter wall frame */}
                <mesh position={[0, 0.65, -d / 2 + 0.15]}>
                  <boxGeometry args={[w, 0.75, 0.25]} />
                  <meshStandardMaterial color={wallColor} roughness={0.7} />
                </mesh>
                <mesh position={[-w / 2 + 0.15, 0.65, 0]}>
                  <boxGeometry args={[0.25, 0.75, d]} />
                  <meshStandardMaterial color={wallColor} roughness={0.7} />
                </mesh>
                <mesh position={[w / 2 - 0.15, 0.65, 0]}>
                  <boxGeometry args={[0.25, 0.75, d]} />
                  <meshStandardMaterial color={wallColor} roughness={0.7} />
                </mesh>

                {/* Extruded Room Volumes */}
                {cutawayFloorRooms.map(({ room, x, z, w: rw, d: rd }) => {
                  const isSel = room.id === selectedRoomId;
                  const isHov = room.id === hoveredRoomId;
                  const colorHex =
                    viewOverlay === "heatmap"
                      ? getHeatmapColors(room.utilization_pct).hex3d
                      : (STATUS_META[room.status as RoomStatus] || STATUS_META.available).hex3d;

                  return (
                    <group key={room.id} position={[x, 0.35, z]}>
                      <mesh
                        position={[0, isSel ? 0.95 : 0.75, 0]}
                        castShadow
                        receiveShadow
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectRoom(room.id);
                          invalidate();
                        }}
                        onPointerOver={(e) => {
                          e.stopPropagation();
                          document.body.style.cursor = "pointer";
                          onHoverRoom(room.id);
                          invalidate();
                        }}
                        onPointerOut={() => {
                          document.body.style.cursor = "default";
                          onHoverRoom(null);
                          invalidate();
                        }}
                      >
                        <boxGeometry args={[rw, isSel ? 1.85 : 1.45, rd]} />
                        <meshStandardMaterial
                          color={colorHex}
                          emissive={isSel || isHov ? "#0F5132" : "#000000"}
                          emissiveIntensity={isSel ? 0.35 : isHov ? 0.2 : 0}
                          roughness={0.45}
                        />
                      </mesh>
                      {(isSel || isHov) && (
                        <Html position={[0, 2.2, 0]} center distanceFactor={28} zIndexRange={[15, 0]}>
                          <div className="px-2 py-1 rounded-md bg-[#17211C] text-white text-[10px] font-semibold whitespace-nowrap shadow-md pointer-events-none">
                            {room.room_code} • {room.status.toUpperCase()} ({room.capacity} cap)
                          </div>
                        </Html>
                      )}
                    </group>
                  );
                })}
              </group>
            ) : (
              /* Solid Architectural Storey with recessed window bands */
              <group
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectBuilding(building.name);
                  invalidate();
                }}
              >
                <mesh position={[0, fh / 2 + 0.12, 0]} castShadow receiveShadow>
                  <boxGeometry args={[w, fh - 0.26, d]} />
                  <meshStandardMaterial
                    color={isSelectedBuilding ? "#FCFBF7" : wallColor}
                    roughness={0.78}
                  />
                </mesh>

                {/* Front & Back Window Glazing Bays */}
                {Array.from({ length: windowBays }).map((_, wi) => {
                  const spacing = (w - 2.4) / Math.max(1, windowBays - 1);
                  const wx = -w / 2 + 1.2 + wi * spacing;
                  const winW = Math.min(1.5, (w - 3.0) / (windowBays * 1.4));
                  return (
                    <React.Fragment key={wi}>
                      <mesh position={[wx, fh * 0.54, d / 2 + 0.03]}>
                        <boxGeometry args={[winW, fh * 0.44, 0.06]} />
                        <meshStandardMaterial color="#47666E" roughness={0.25} metalness={0.2} />
                      </mesh>
                      <mesh position={[wx, fh * 0.54, -d / 2 - 0.03]}>
                        <boxGeometry args={[winW, fh * 0.44, 0.06]} />
                        <meshStandardMaterial color="#47666E" roughness={0.25} metalness={0.2} />
                      </mesh>
                    </React.Fragment>
                  );
                })}

                {/* Side architectural window accents */}
                {[-d * 0.25, d * 0.25].map((wz, si) => (
                  <React.Fragment key={si}>
                    <mesh position={[-w / 2 - 0.03, fh * 0.54, wz]}>
                      <boxGeometry args={[0.06, fh * 0.44, d * 0.26]} />
                      <meshStandardMaterial color="#47666E" roughness={0.25} metalness={0.2} />
                    </mesh>
                    <mesh position={[w / 2 + 0.03, fh * 0.54, wz]}>
                      <boxGeometry args={[0.06, fh * 0.44, d * 0.26]} />
                      <meshStandardMaterial color="#47666E" roughness={0.25} metalness={0.2} />
                    </mesh>
                  </React.Fragment>
                ))}
              </group>
            )}
          </group>
        );
      })}

      {/* Roof Structure (shown when not sliced in cutaway mode) */}
      {!cutawayActive && (
        <group position={[0, 0.4 + storeys * fh, 0]}>
          {/* Top cornice slab */}
          <mesh position={[0, 0.14, 0]} castShadow receiveShadow>
            <boxGeometry args={[w + 0.65, 0.28, d + 0.65]} />
            <meshStandardMaterial color="#DCE4DE" roughness={0.75} />
          </mesh>

          {building.roof_type === "parapet" ? (
            <group>
              <mesh position={[0, 0.55, 0]} castShadow>
                <boxGeometry args={[w + 0.2, 0.6, d + 0.2]} />
                <meshStandardMaterial color={roofColor} roughness={0.75} />
              </mesh>
              <mesh position={[0, 0.9, 0]}>
                <boxGeometry args={[w - 1.4, 0.15, d - 1.4]} />
                <meshStandardMaterial color="#7B8C85" roughness={0.85} />
              </mesh>
            </group>
          ) : (
            /* Hipped Terracotta Architectural Roof */
            <mesh position={[0, 1.25, 0]} rotation={[0, Math.PI / 4, 0]} castShadow>
              <coneGeometry args={[Math.hypot(w, d) * 0.52, 2.1, 4]} />
              <meshStandardMaterial color={roofColor} roughness={0.68} />
            </mesh>
          )}

          {/* Outage warning beacon on building corner if any room is in maintenance */}
          {building.stats.unavailable > 0 && (
            <mesh position={[w / 2 - 1.1, 1.35, d / 2 - 1.1]}>
              <sphereGeometry args={[0.55, 16, 16]} />
              <meshStandardMaterial color="#C93B3B" emissive="#C93B3B" emissiveIntensity={0.65} />
            </mesh>
          )}
        </group>
      )}

      {/* Clean Floating Building Title Chip */}
      <Html
        position={[0, 0.4 + visibleStoreys * fh + (cutawayActive ? 2.4 : 2.9), 0]}
        center
        distanceFactor={38}
        zIndexRange={[15, 0]}
      >
        <button
          type="button"
          onClick={() => onSelectBuilding(building.name)}
          className={`px-2.5 py-1 rounded-full text-[10px] font-bold tracking-tight shadow-md border whitespace-nowrap transition-transform hover:scale-105 ${
            isSelectedBuilding
              ? "bg-[#0F5132] text-white border-[#0F5132]"
              : building.stats.unavailable > 0
              ? "bg-[#FEF0F0] dark:bg-[#34191B] text-[#991B1B] dark:text-[#FCA5A5] border-[#F5B7B7] dark:border-[#5E292C]"
              : "bg-white/95 dark:bg-[#17211B]/95 text-[#17211C] dark:text-[#F0F5F1] border-[#DCE4DE] dark:border-[#2A3A30]"
          }`}
        >
          {building.short_name} • {building.stats.occupied}/{building.stats.total} live
          {building.stats.unavailable > 0 ? ` • ${building.stats.unavailable} down` : ""}
        </button>
      </Html>
    </group>
  );
};

export const CampusScene3D: React.FC<SceneProps> = ({
  buildings,
  campusZones,
  rooms,
  selectedBuilding,
  selectedFloor,
  selectedRoomId,
  viewOverlay,
  geometryNotice,
  onSelectBuilding,
  onSelectFloor,
  onSelectRoom,
  onWebGLFallback,
}) => {
  const { isDark } = useTheme();
  const [hoveredRoomId, setHoveredRoomId] = useState<number | null>(null);
  const [hoveredBuildingName, setHoveredBuildingName] = useState<string | null>(null);
  const [presetMode, setPresetMode] = useState<"overview" | "building" | "floor" | "room">("overview");
  const [presetTick, setPresetTick] = useState(0);
  const [measuredFps, setMeasuredFps] = useState<number | null>(null);
  const [showTelemetryHud, setShowTelemetryHud] = useState(false);
  const [isHidden, setIsHidden] = useState(
    typeof document !== "undefined" ? document.visibilityState === "hidden" : false
  );

  useEffect(() => {
    if (!detectWebGLAvailable()) {
      onWebGLFallback("WebGL rendering context is not supported on this device or browser");
    }
  }, [onWebGLFallback]);

  useEffect(() => {
    const onVis = () => setIsHidden(document.visibilityState === "hidden");
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  // Real requestAnimationFrame FPS telemetry counter when HUD enabled
  useEffect(() => {
    if (!showTelemetryHud || typeof window === "undefined") return;
    let rafId = 0;
    let frames = 0;
    let lastTs = performance.now();
    const tick = (now: number) => {
      frames += 1;
      if (now - lastTs >= 1000) {
        setMeasuredFps(Math.round((frames * 1000) / (now - lastTs)));
        frames = 0;
        lastTs = now;
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [showTelemetryHud]);

  // Switch preset cleanly when building, floor, or room selection changes
  useEffect(() => {
    if (selectedRoomId !== null) {
      setPresetMode("room");
    } else if (selectedFloor !== -1) {
      setPresetMode("floor");
    } else if (selectedBuilding !== "ALL") {
      setPresetMode("building");
    } else {
      setPresetMode("overview");
    }
    setPresetTick((t) => t + 1);
  }, [selectedBuilding, selectedFloor, selectedRoomId]);

  // Shared instanced geometries & materials with explicit unmount disposal
  const shared = useMemo(() => {
    const geos = {
      trunk: new THREE.CylinderGeometry(0.18, 0.28, 2.0, 7),
      canopy: new THREE.DodecahedronGeometry(1.15, 0),
      palmTrunk: new THREE.CylinderGeometry(0.12, 0.22, 3.6, 6),
      palmCrown: new THREE.ConeGeometry(1.45, 1.3, 6),
    };
    const mats = {
      bark: new THREE.MeshStandardMaterial({ color: "#6E5544", roughness: 0.9 }),
      foliage: new THREE.MeshStandardMaterial({ color: "#2D704C", roughness: 0.85 }),
      palmLeaf: new THREE.MeshStandardMaterial({ color: "#1E8458", roughness: 0.78 }),
    };
    return { geos, mats };
  }, []);

  useEffect(() => {
    return () => {
      Object.values(shared.geos).forEach((g) => g.dispose());
      Object.values(shared.mats).forEach((m) => m.dispose());
    };
  }, [shared]);

  const activeRoomObj = rooms.find((r) => r.id === selectedRoomId) || null;
  const activeB =
    (activeRoomObj ? buildings.find((b) => b.name === activeRoomObj.building) : null) ||
    buildings.find((b) => b.name === selectedBuilding) ||
    buildings[0];
  const cameraSpec = useMemo(() => {
    if (presetMode === "room" && activeRoomObj && activeB) {
      const targetY = Math.max(0, activeRoomObj.floor - 1) * (activeB.floor_height || 3.4);
      const wingZOffset = activeRoomObj.wing === "south" ? 2.5 : -2.5;
      return {
        pos: [activeB.site_x + 8, targetY + 7.5, activeB.site_z + wingZOffset + 10] as [number, number, number],
        lookAt: [activeB.site_x, targetY + 1.2, activeB.site_z + wingZOffset] as [number, number, number],
      };
    }
    if (presetMode === "floor" && activeB) {
      const targetY = Math.max(1, selectedFloor > 0 ? selectedFloor - 1 : 0) * (activeB.floor_height || 3.4);
      return {
        pos: [activeB.site_x + 12, targetY + 19, activeB.site_z + 18] as [number, number, number],
        lookAt: [activeB.site_x, targetY + 0.5, activeB.site_z] as [number, number, number],
      };
    }
    if (presetMode === "building" && activeB) {
      return {
        pos: [activeB.site_x + 20, 17, activeB.site_z + 24] as [number, number, number],
        lookAt: [activeB.site_x, 3, activeB.site_z] as [number, number, number],
      };
    }
    return {
      pos: [38, 29, 44] as [number, number, number],
      lookAt: [0, 2, 0] as [number, number, number],
    };
  }, [presetMode, activeB, activeRoomObj, selectedFloor]);

  return (
    <div className="relative rounded-xl border border-[#DCE4DE] bg-[#E9EFEA] overflow-hidden shadow-card">
      {/* Top Floating Viewport HUD */}
      <div className="absolute top-3 left-3 right-3 z-10 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        <div className="pointer-events-auto inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white/92 backdrop-blur-sm border border-[#DCE4DE] shadow-sm text-[11px] font-medium text-[#17211C]">
          <Compass className="w-3.5 h-3.5 text-[#0F5132]" />
          <span>{geometryNotice}</span>
        </div>

        <div className="pointer-events-auto flex items-center gap-1 bg-white/92 backdrop-blur-sm p-1 rounded-lg border border-[#DCE4DE] shadow-sm">
          <button
            type="button"
            onClick={() => {
              onSelectBuilding("ALL");
              onSelectFloor(-1);
              setPresetMode("overview");
              setPresetTick((t) => t + 1);
            }}
            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 ${
              presetMode === "overview" ? "bg-[#0F5132] text-white" : "text-[#586962] hover:bg-[#F3F6F4]"
            }`}
          >
            <Maximize2 className="w-3 h-3" /> Campus Aerial
          </button>
          <button
            type="button"
            onClick={() => {
              if (selectedBuilding === "ALL" && buildings[0]) {
                onSelectBuilding(buildings[0].name);
              }
              onSelectFloor(-1);
              setPresetMode("building");
              setPresetTick((t) => t + 1);
            }}
            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 ${
              presetMode === "building" ? "bg-[#0F5132] text-white" : "text-[#586962] hover:bg-[#F3F6F4]"
            }`}
          >
            <Camera className="w-3 h-3" /> Focus Block
          </button>
          <button
            type="button"
            onClick={() => {
              if (selectedBuilding === "ALL" && buildings[0]) {
                onSelectBuilding(buildings[0].name);
              }
              if (selectedFloor === -1) {
                onSelectFloor(1);
              }
              setPresetMode("floor");
              setPresetTick((t) => t + 1);
            }}
            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 ${
              presetMode === "floor" ? "bg-[#0F5132] text-white" : "text-[#586962] hover:bg-[#F3F6F4]"
            }`}
          >
            <Layers className="w-3 h-3" /> Floor Cutaway
          </button>
          {activeRoomObj && (
            <button
              type="button"
              onClick={() => {
                setPresetMode("room");
                setPresetTick((t) => t + 1);
              }}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 ${
                presetMode === "room" ? "bg-[#0F5132] text-white" : "text-[#586962] hover:bg-[#F3F6F4]"
              }`}
            >
              Focus {activeRoomObj.room_code}
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowTelemetryHud((s) => !s)}
            className={`px-2 py-1 rounded-md text-[10px] font-semibold border ${
              showTelemetryHud ? "bg-[#17211C] text-[#C8F169] border-[#17211C]" : "text-[#586962] border-transparent hover:bg-[#F3F6F4]"
            }`}
            title="Toggle real requestAnimationFrame FPS telemetry"
          >
            {showTelemetryHud ? (measuredFps !== null ? `${measuredFps} FPS` : "FPS...") : "FPS HUD"}
          </button>
        </div>
      </div>

      {/* Bottom Interaction Hint */}
      <div className="absolute bottom-3 left-3 z-10 pointer-events-none hidden sm:flex items-center gap-2 px-2.5 py-1 rounded-md bg-white/88 border border-[#DCE4DE] text-[10px] text-[#586962]">
        <span>Drag to orbit • Scroll to zoom • Click a block or choose Floor Cutaway to click individual 3D rooms</span>
      </div>

      <div className="w-full h-[460px] sm:h-[540px]">
        <WebGLErrorBoundary onError={onWebGLFallback}>
          <Canvas
            shadows
            dpr={[1, 1.75]}
            frameloop={isHidden ? "never" : "demand"}
            camera={{ position: [38, 29, 44], fov: 40, near: 0.5, far: 240 }}
            onCreated={({ gl }) => {
              const dom = gl.domElement;
              const onLost = (e: Event) => {
                e.preventDefault();
                onWebGLFallback("WebGL graphics context was interrupted");
              };
              dom.addEventListener("webglcontextlost", onLost, false);
            }}
          >
            <color attach="background" args={[isDark ? "#101713" : "#EDF2EE"]} />
            <fog attach="fog" args={[isDark ? "#101713" : "#EDF2EE", 85, 165]} />

            {/* Soft Ambient + Bounded Directional Sun */}
            <ambientLight intensity={isDark ? 0.56 : 0.78} />
            <hemisphereLight args={[isDark ? "#8BC4A8" : "#FFFFFF", isDark ? "#17211B" : "#C9D6CE", isDark ? 0.45 : 0.35]} />
            <directionalLight
              position={[36, 48, 28]}
              intensity={isDark ? 0.88 : 1.05}
              color={isDark ? "#E6F4EC" : "#FFFFFF"}
              castShadow
              shadow-mapSize={[1024, 1024]}
              shadow-camera-left={-46}
              shadow-camera-right={46}
              shadow-camera-top={42}
              shadow-camera-bottom={-42}
              shadow-camera-near={5}
              shadow-camera-far={135}
            />

            <CameraController
              targetPos={cameraSpec.pos}
              lookAt={cameraSpec.lookAt}
              presetTick={presetTick}
            />

            {/* Campus Base Ground Plane */}
            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]} receiveShadow>
              <planeGeometry args={[120, 96]} />
              <meshStandardMaterial color={isDark ? "#17211B" : "#E2E8E2"} roughness={0.95} />
            </mesh>

            {/* Pedestrian Spine Walkways & Service Apron Parking */}
            <group position={[0, 0.015, 0]}>
              <mesh receiveShadow>
                <boxGeometry args={[2.2, 0.03, 52]} />
                <meshStandardMaterial color={isDark ? "#2A3A30" : "#D6DDD8"} roughness={0.9} />
              </mesh>
              <mesh receiveShadow position={[0, 0, -2]}>
                <boxGeometry args={[62, 0.03, 2.0]} />
                <meshStandardMaterial color={isDark ? "#2A3A30" : "#D6DDD8"} roughness={0.9} />
              </mesh>
              {/* North-West Campus Service / EV Parking Apron */}
              <group position={[-27, 0.01, -24]}>
                <mesh receiveShadow>
                  <boxGeometry args={[14, 0.035, 6.2]} />
                  <meshStandardMaterial color={isDark ? "#222E27" : "#6D7A73"} roughness={0.92} />
                </mesh>
                {[-4.5, -1.5, 1.5, 4.5].map((bx) => (
                  <mesh key={bx} position={[bx, 0.025, 0]}>
                    <boxGeometry args={[0.14, 0.01, 4.4]} />
                    <meshStandardMaterial color="#E6ECE8" roughness={0.85} />
                  </mesh>
                ))}
              </group>
            </group>

            {/* Campus Zones (Lawns, Internal Roads, Recreation Court) */}
            {campusZones.map((zone) => {
              const color =
                zone.kind === "road"
                  ? "#6F7B75"
                  : zone.kind === "sports"
                  ? "#D3876E"
                  : "#BBD6C1";
              const yPos = zone.kind === "road" ? 0.03 : 0.02;
              return (
                <group key={zone.id} position={[zone.x, yPos, zone.z]}>
                  <mesh receiveShadow>
                    <boxGeometry args={[zone.w, 0.04, zone.d]} />
                    <meshStandardMaterial color={color} roughness={0.92} />
                  </mesh>
                  {zone.kind === "road" && (
                    <mesh position={[0, 0.03, 0]}>
                      <boxGeometry args={[zone.w - 4, 0.01, 0.16]} />
                      <meshStandardMaterial color="#F3F6F4" roughness={0.8} />
                    </mesh>
                  )}
                  {zone.kind === "sports" && (
                    <mesh position={[0, 0.03, 0]}>
                      <boxGeometry args={[zone.w - 1.8, 0.01, zone.d - 1.8]} />
                      <meshStandardMaterial color="#F8FAF8" roughness={0.8} wireframe />
                    </mesh>
                  )}
                </group>
              );
            })}

            {/* Instanced Campus Landscaping */}
            <InstancedCampusFoliage sharedGeos={shared.geos} sharedMats={shared.mats} />

            {/* Procedural Buildings & Interactive Rooms */}
            {buildings.map((b) => {
              const buildingRooms = rooms.filter((r) => r.building === b.name);
              return (
                <ArchitecturalBuilding
                  key={b.id}
                  building={b}
                  rooms={buildingRooms}
                  isSelectedBuilding={selectedBuilding === b.name}
                  isHoveredBuilding={hoveredBuildingName === b.name}
                  isolatedFloor={selectedFloor}
                  selectedRoomId={selectedRoomId}
                  viewOverlay={viewOverlay}
                  hoveredRoomId={hoveredRoomId}
                  onHoverBuilding={setHoveredBuildingName}
                  onHoverRoom={setHoveredRoomId}
                  onSelectBuilding={(name) => {
                    onSelectBuilding(name);
                    setPresetMode(selectedFloor !== -1 ? "floor" : "building");
                    setPresetTick((t) => t + 1);
                  }}
                  onSelectRoom={onSelectRoom}
                />
              );
            })}
          </Canvas>
        </WebGLErrorBoundary>
      </div>
    </div>
  );
};
