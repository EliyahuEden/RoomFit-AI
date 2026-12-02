"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Component, useEffect, useMemo, useRef, useState, type Dispatch, type MutableRefObject, type ReactNode } from "react";
import {
  BoxGeometry,
  CanvasTexture,
  CylinderGeometry,
  DoubleSide,
  EdgesGeometry,
  LineBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PerspectiveCamera,
  RepeatWrapping,
  Shape,
  SRGBColorSpace,
  Vector3,
  type DirectionalLight,
} from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";

import { finishOf, type Catalog } from "@/lib/catalog";
import { roomBounds, walls } from "@/lib/scene/footprint";
import { onWall, wallInfos } from "@/lib/scene/openings";
import type { Action } from "@/lib/scene/store";
import type { Item, Obstacle, Room, Scene } from "@/lib/scene/types";
import { surfaceOf, type Surface } from "@/lib/three/materials";
import { framingDistance, furnitureParts, itemTransform, MM, type Part } from "@/lib/three/model";

import { useCatalog } from "../catalog/useCatalog";
import {
  ACCENT_COLOR,
  CONFLICT_COLOR,
  DOOR_COLOR,
  EDGE_COLOR,
  ITEM_FILLS,
  OBSTACLE_COLOR,
  WINDOW_COLOR,
} from "./colors";

type Props = {
  scene: Scene;
  selectedId: string | null;
  conflictIds: Set<string>;
  onSelect: (id: string | null) => void;
  /** When given, the selected piece can be moved and turned with a gizmo. */
  dispatch?: Dispatch<Action>;
};

type GizmoMode = "translate" | "rotate";

export type CameraPreset = "overview" | "above" | "eye";

const PRESETS: { value: CameraPreset; label: string }[] = [
  { value: "overview", label: "Overview" },
  { value: "above", label: "From above" },
  { value: "eye", label: "Eye level" },
];

export default function RoomView3D({ scene, selectedId, conflictIds, onSelect, dispatch }: Props) {
  // Changing the key remounts the camera and controls at the chosen pose.
  const [camera, setCamera] = useState<{ preset: CameraPreset; n: number }>({
    preset: "overview",
    n: 0,
  });
  const { catalog } = useCatalog();
  const box = roomBounds(scene.room);
  const width = (box.maxX - box.minX) * MM;
  const depth = (box.maxY - box.minY) * MM;
  const height = scene.room.ceiling_height_mm * MM;
  const middle = { x: ((box.minX + box.maxX) / 2) * MM, z: ((box.minY + box.maxY) / 2) * MM };
  const reach = Math.max(width, depth, 3);
  const [mode, setMode] = useState<GizmoMode>("translate");
  /** True while the gizmo has the pointer, so that press doesn't count as a click on empty space. */
  const gizmoBusy = useRef(false);
  const selected = scene.items.find((item) => item.id === selectedId) ?? null;
  const movable = dispatch && selected && !selected.locked ? selected : null;

  return (
    <WebGLBoundary>
      <div className="relative h-full w-full">
        <Canvas
          key={`${camera.preset}-${camera.n}`}
          frameloop="demand"
          dpr={[1, 2]}
          shadows
          camera={{ fov: camera.preset === "eye" ? EYE_FOV : FOV, near: 0.05, far: 1000 }}
          onPointerMissed={() => {
            if (!gizmoBusy.current) onSelect(null);
          }}
          aria-label="3D view of the room. Drag to orbit, scroll to zoom. Select a piece to move or turn it with the handles."
          role="img"
        >
          <color attach="background" args={["#ebe6db"]} />
          <hemisphereLight args={["#fff9ef", "#b8a990", 1.35]} />
          <Sun middle={middle} reach={reach} height={height} />
          <Controls
            preset={camera.preset}
            middle={middle}
            width={width}
            depth={depth}
            height={height}
            box={box}
          />
          <RoomShell room={scene.room} />
          <WallOpenings room={scene.room} conflictIds={conflictIds} />
          {scene.obstacles.map((obstacle) => (
            <FixedObstacle key={obstacle.id} obstacle={obstacle}
              conflicted={conflictIds.has(obstacle.id)} />
          ))}
          {scene.items.map((item) => (
            <Furniture
              key={item.id}
              item={item}
              catalog={catalog}
              selected={item.id === selectedId}
              conflicted={conflictIds.has(item.id)}
              onSelect={onSelect}
            />
          ))}
          {movable && dispatch && (
            <ItemGizmo key={`${movable.id}-${mode}`} item={movable} mode={mode} dispatch={dispatch}
              busy={gizmoBusy} />
          )}
        </Canvas>
        {dispatch && selected && (
          <div className="absolute start-3 top-3 inline-flex items-center gap-1 rounded-md bg-wash/95 p-0.5 shadow-sm"
            role="group" aria-label="3D handles">
            {selected.locked ? (
              <span className="px-2 py-1 text-xs text-muted">{selected.name} is locked in place</span>
            ) : (
              ([["translate", "Move"], ["rotate", "Turn"]] as const).map(([value, label]) => (
                <button key={value} type="button" className="segment" aria-pressed={mode === value}
                  onClick={() => setMode(value)}>
                  {label}
                </button>
              ))
            )}
          </div>
        )}
        <div className="absolute end-3 bottom-3 inline-flex rounded-md bg-wash/95 p-0.5 shadow-sm"
          role="group" aria-label="Camera">
          {PRESETS.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              className="segment"
              aria-pressed={camera.preset === value}
              onClick={() => setCamera((current) => ({ preset: value, n: current.n + 1 }))}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
    </WebGLBoundary>
  );
}

const FOV = 40;
/** Overview direction from the room's centre: above and in front, slightly to the right. */
const VIEW_DIRECTION = new Vector3(0.32, 0.82, 0.78).normalize();
const EYE_HEIGHT = 1.6;
const EYE_FOV = 62;

/** Warm daylight from high up, casting soft shadows sized to the room. */
function Sun({ middle, reach, height }: { middle: { x: number; z: number }; reach: number; height: number }) {
  const ref = useRef<DirectionalLight>(null);
  const half = reach * 0.8;
  useEffect(() => {
    // The target is not in the scene graph, so its matrix is updated by hand.
    const target = ref.current?.target;
    target?.position.set(middle.x, 0, middle.z);
    target?.updateMatrixWorld();
    // Props set the shadow box; its projection follows only when told to.
    ref.current?.shadow.camera.updateProjectionMatrix();
  }, [middle.x, middle.z, half, reach, height]);
  return (
    <directionalLight
      ref={ref}
      color="#fff0dc"
      intensity={1.9}
      position={[middle.x + reach * 0.55, height + reach * 1.3, middle.z + reach * 0.75]}
      castShadow
      shadow-mapSize={[2048, 2048]}
      shadow-bias={-0.0004}
      shadow-normalBias={0.02}
      shadow-radius={4}
      shadow-camera-left={-half}
      shadow-camera-right={half}
      shadow-camera-top={half}
      shadow-camera-bottom={-half}
      shadow-camera-near={0.1}
      shadow-camera-far={reach * 4 + height}
    />
  );
}

function Controls({
  preset,
  middle,
  width,
  depth,
  height,
  box,
}: {
  preset: CameraPreset;
  middle: { x: number; z: number };
  width: number;
  depth: number;
  height: number;
  box: { minX: number; maxX: number; minY: number; maxY: number };
}) {
  const camera = useThree((state) => state.camera);
  const canvas = useThree((state) => state.gl.domElement);
  const invalidate = useThree((state) => state.invalidate);
  const get = useThree((state) => state.get);
  const set = useThree((state) => state.set);

  useEffect(() => {
    // Read the size once: resizing later must not undo the user's own orbit.
    const { width: px, height: py } = get().size;
    const aspect = px > 0 && py > 0 ? px / py : 1;
    const fov = (camera as PerspectiveCamera).fov;
    const target = new Vector3(middle.x, height * 0.2, middle.z);
    if (preset === "above") {
      // Straight down, with the plan's top edge at the top of the view.
      const radius = Math.hypot(width, depth) * 0.5;
      target.set(middle.x, 0, middle.z);
      camera.position.set(middle.x, framingDistance(radius, fov, aspect), middle.z + 0.001);
    } else if (preset === "eye") {
      // Standing in the front-left corner, looking across the room's diagonal
      // with a wider lens, as a person in the doorway would.
      target.set(middle.x, 0.9, middle.z);
      camera.position.set(box.minX * MM + 0.35, Math.min(EYE_HEIGHT, height - 0.1), box.maxY * MM - 0.35);
    } else {
      // Radius of the sphere around the floor plan and the lower walls, with a little air.
      const radius = Math.hypot(width, depth, height * 0.5) * 0.5;
      camera.position.copy(VIEW_DIRECTION).multiplyScalar(framingDistance(radius, fov, aspect)).add(target);
    }
    const controls = new OrbitControls(camera, canvas);
    controls.target.copy(target);
    controls.maxPolarAngle = Math.PI / 2 - 0.04; // stay above the floor
    controls.minDistance = preset === "eye" ? 0.2 : 1;
    controls.maxDistance = Math.max(150, camera.position.distanceTo(target) * 2);
    controls.enableDamping = false;
    const redraw = () => invalidate();
    controls.addEventListener("change", redraw);
    controls.update();
    // Shared through the store so the gizmo can pause orbiting while it drags.
    set({ controls });
    invalidate();
    return () => {
      controls.removeEventListener("change", redraw);
      controls.dispose();
      set({ controls: null });
    };
  }, [camera, canvas, invalidate, get, set, preset, middle.x, middle.z, width, depth, height, box.minX, box.maxY]);

  return null;
}

/** Oak floorboards drawn once into a canvas: no image files to download. */
function useFloorTexture() {
  const texture = useMemo(() => {
    const size = 512;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const g = canvas.getContext("2d");
    if (!g) return null;
    // A fixed pseudo-random sequence: the floor looks the same on every load.
    let seed = 7;
    const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const rows = 4; // boards across the tile; the tile is 0.72 m, so boards are 180 mm wide
    const rowHeight = size / rows;
    for (let row = 0; row < rows; row++) {
      let x = -random() * size * 0.6;
      while (x < size) {
        const length = size * (0.45 + random() * 0.55);
        const tone = 204 + Math.round(random() * 12);
        g.fillStyle = `rgb(${tone}, ${Math.round(tone * 0.86)}, ${Math.round(tone * 0.7)})`;
        g.fillRect(x, row * rowHeight, length, rowHeight);
        // Fine grain lines along the board.
        g.strokeStyle = `rgba(110, 78, 46, ${0.04 + random() * 0.04})`;
        g.lineWidth = 1;
        for (let line = 0; line < 6; line++) {
          const y = row * rowHeight + random() * rowHeight;
          g.beginPath();
          g.moveTo(x, y);
          g.bezierCurveTo(x + length * 0.3, y + 3, x + length * 0.6, y - 3, x + length, y);
          g.stroke();
        }
        g.fillStyle = "rgba(90, 64, 40, 0.22)";
        g.fillRect(x, row * rowHeight, 2, rowHeight); // board end
        x += length;
      }
      g.fillStyle = "rgba(90, 64, 40, 0.25)";
      g.fillRect(0, row * rowHeight, size, 2); // seam between rows
    }
    const result = new CanvasTexture(canvas);
    result.colorSpace = SRGBColorSpace;
    result.wrapS = result.wrapT = RepeatWrapping;
    result.anisotropy = 4;
    return result;
  }, []);
  useEffect(() => () => texture?.dispose(), [texture]);
  return texture;
}

const FLOOR_TILE_M = 0.72;

/** Floor and walls. Walls face inward only, so the near ones vanish and you can see in. */
function RoomShell({ room }: { room: Room }) {
  const floor = useMemo(() => {
    const shape = new Shape();
    room.vertices.forEach((p, i) =>
      i === 0 ? shape.moveTo(p.x_mm * MM, p.y_mm * MM) : shape.lineTo(p.x_mm * MM, p.y_mm * MM),
    );
    return shape;
  }, [room.vertices]);
  const texture = useFloorTexture();
  const height = room.ceiling_height_mm * MM;

  // Shape UVs are plan metres; scale them so one texture tile is FLOOR_TILE_M.
  useEffect(() => {
    texture?.repeat.set(1 / FLOOR_TILE_M, 1 / FLOOR_TILE_M);
  }, [texture]);

  return (
    <group>
      {/* Rotating +90° about X maps the shape's (x, y) onto the world's (x, z). */}
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, -0.001, 0]} receiveShadow>
        <shapeGeometry args={[floor]} />
        <meshStandardMaterial color={texture ? "#ffffff" : "#d9cdb6"} map={texture} roughness={0.7}
          side={DoubleSide} />
      </mesh>
      {walls(room).map((wall, index) => (
        <mesh
          key={index}
          position={[
            ((wall.a.x_mm + wall.b.x_mm) / 2) * MM,
            height / 2,
            ((wall.a.y_mm + wall.b.y_mm) / 2) * MM,
          ]}
          rotation={[0, Math.atan2(wall.inward[0], wall.inward[1]), 0]}
          raycast={() => null}
          receiveShadow
        >
          <planeGeometry args={[wall.lengthMm * MM, height]} />
          <meshStandardMaterial color="#f3eee5" roughness={0.95} />
        </mesh>
      ))}
    </group>
  );
}

/** Doors and windows: flat panels a few millimetres off the wall, so they hide with it. */
function WallOpenings({ room, conflictIds }: { room: Room; conflictIds: Set<string> }) {
  const infos = wallInfos(room);
  return (
    <group>
      {room.openings.map((opening) => {
        const wall = infos[opening.wall_index]!;
        const rotation: [number, number, number] = [0, Math.atan2(wall.inward[0], wall.inward[1]), 0];
        const at = (offsetFromWall: number) => onWall(wall, opening.offset_mm + opening.width_mm / 2, offsetFromWall);
        const bottom = opening.kind === "window" ? opening.sill_height_mm : 0;
        const y = (bottom + opening.height_mm / 2) * MM;
        const w = opening.width_mm * MM;
        const h = opening.height_mm * MM;
        const conflicted = conflictIds.has(opening.id);
        const frame = Math.min(0.05, w / 6, h / 6);
        const [fx, fz] = at(3);
        const [px, pz] = at(5);
        if (opening.kind === "window") {
          return (
            <group key={opening.id}>
              <mesh position={[fx * MM, y, fz * MM]} rotation={rotation} raycast={() => null}>
                <planeGeometry args={[w, h]} />
                <meshStandardMaterial color={conflicted ? CONFLICT_COLOR : "#f7f4ee"} roughness={0.6} />
              </mesh>
              <mesh position={[px * MM, y, pz * MM]} rotation={rotation} raycast={() => null}>
                <planeGeometry args={[w - 2 * frame, h - 2 * frame]} />
                <meshStandardMaterial color={WINDOW_COLOR} emissive="#dbe9f0" emissiveIntensity={0.55}
                  roughness={0.15} metalness={0.1} />
              </mesh>
            </group>
          );
        }
        return (
          <group key={opening.id}>
            <mesh position={[fx * MM, y, fz * MM]} rotation={rotation} raycast={() => null}>
              <planeGeometry args={[w, h]} />
              <meshStandardMaterial color={conflicted ? CONFLICT_COLOR : "#efe9df"} roughness={0.7} />
            </mesh>
            <mesh position={[px * MM, y - frame / 2, pz * MM]} rotation={rotation} raycast={() => null}>
              <planeGeometry args={[w - 2 * frame, h - frame]} />
              <meshStandardMaterial color={conflicted ? CONFLICT_COLOR : DOOR_COLOR} roughness={0.6} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

function FixedObstacle({ obstacle, conflicted }: { obstacle: Obstacle; conflicted: boolean }) {
  const { position, rotationY } = itemTransform(obstacle);
  const [part] = furnitureParts("other", obstacle.width_mm, obstacle.depth_mm, obstacle.height_mm);
  const surface = surfaceOf("main", OBSTACLE_COLOR, null, conflicted ? CONFLICT_COLOR : null);
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <Solid part={part!} surface={surface} edge={EDGE_COLOR} highlighted={false} shadows />
    </group>
  );
}

function Furniture({
  item,
  catalog,
  selected,
  conflicted,
  onSelect,
}: {
  item: Item;
  catalog: Catalog | null;
  selected: boolean;
  conflicted: boolean;
  onSelect: (id: string) => void;
}) {
  const family = item.appearance
    ? catalog?.families.find((f) => f.id === item.appearance!.family_id)
    : undefined;
  const finish = finishOf(catalog, item.appearance ?? null) ?? undefined;
  const shape = family?.shape ?? null;
  const parts = useMemo(
    () => furnitureParts(item.kind, item.width_mm, item.depth_mm, item.height_mm, shape),
    [item.kind, item.width_mm, item.depth_mm, item.height_mm, shape],
  );
  const { position, rotationY } = itemTransform(item);
  const base = finish?.color ?? ITEM_FILLS[item.kind];
  const material = finish?.material ?? null;
  const conflict = conflicted ? CONFLICT_COLOR : null;
  const [hovered, setHovered] = useState(false);
  useEffect(() => () => {
    if (hovered) document.body.style.cursor = "";
  }, [hovered]);

  return (
    <group
      position={position}
      rotation={[0, rotationY, 0]}
      onPointerOver={(event) => {
        event.stopPropagation();
        setHovered(true);
        document.body.style.cursor = "pointer";
      }}
      onPointerOut={() => {
        setHovered(false);
        document.body.style.cursor = "";
      }}
      onClick={(event) => {
        event.stopPropagation();
        // A drag that ends on an item was an orbit, not a selection.
        if (event.delta <= 4) onSelect(item.id);
      }}
    >
      {parts.map((part, index) => (
        <Solid
          key={index}
          part={part}
          surface={surfaceOf(part.tone, base, material, conflict, item.appearance?.accent_color ?? null)}
          edge={selected ? ACCENT_COLOR : EDGE_COLOR}
          highlighted={selected}
          hovered={hovered && !selected}
          shadows={item.kind !== "rug"}
        />
      ))}
    </group>
  );
}

// Shared unit geometries, scaled per part: hundreds of parts, three geometries.
const UNIT_BOX = new BoxGeometry(1, 1, 1);
const UNIT_EDGES = new EdgesGeometry(UNIT_BOX);
const UNIT_CYLINDER = new CylinderGeometry(0.5, 0.5, 1, 28);

// Materials are shared by look, so a room of identical chairs uses one.
const materials = new Map<string, MeshStandardMaterial>();
function materialFor(surface: Surface, highlighted: boolean, hovered = false): MeshStandardMaterial {
  const key = `${surface.color}|${surface.roughness}|${surface.metalness}|${highlighted}|${hovered}`;
  let material = materials.get(key);
  if (!material) {
    material = new MeshStandardMaterial({
      color: surface.color,
      roughness: surface.roughness,
      metalness: surface.metalness,
      emissive: highlighted || hovered ? ACCENT_COLOR : "#000000",
      emissiveIntensity: highlighted ? 0.25 : hovered ? 0.1 : 0,
    });
    materials.set(key, material);
  }
  return material;
}

const lines = new Map<string, LineBasicMaterial>();
function lineFor(color: string, highlighted: boolean): LineBasicMaterial {
  const key = `${color}|${highlighted}`;
  let material = lines.get(key);
  if (!material) {
    material = new LineBasicMaterial({ color, transparent: true, opacity: highlighted ? 1 : 0.16 });
    lines.set(key, material);
  }
  return material;
}

const AXIS_ROTATION = {
  x: [0, 0, Math.PI / 2],
  y: [0, 0, 0],
  z: [Math.PI / 2, 0, 0],
} as const;

function Solid({
  part,
  surface,
  edge,
  highlighted,
  hovered = false,
  shadows,
}: {
  part: Part;
  surface: Surface;
  edge: string;
  highlighted: boolean;
  hovered?: boolean;
  shadows: boolean;
}) {
  const material = materialFor(surface, highlighted, hovered);
  if (part.form === "cylinder") {
    const axis = part.axis ?? "y";
    const [sx, sy, sz] = part.size;
    // The unit cylinder stands along Y; turn it, then give it the part's size.
    const scale: [number, number, number] =
      axis === "y" ? [sx, sy, sz] : axis === "z" ? [sx, sz, sy] : [sy, sx, sz];
    return (
      <mesh position={part.center} rotation={[...AXIS_ROTATION[axis]]} scale={scale}
        geometry={UNIT_CYLINDER} material={material} castShadow={shadows} receiveShadow />
    );
  }
  return (
    <group position={part.center} scale={part.size}>
      <mesh geometry={UNIT_BOX} material={material} castShadow={shadows} receiveShadow />
      {/* Only the selected item is outlined: edges on everything double the draw calls. */}
      {highlighted && (
        <lineSegments geometry={UNIT_EDGES} material={lineFor(edge, highlighted)}
          raycast={() => null} />
      )}
    </group>
  );
}

const ROTATION_SNAP = (15 * Math.PI) / 180;
const GIZMO_SIZE = 1.15;
const MOVE_SNAP_M = 0.05;
const X_AXIS = new Vector3(1, 0, 0);

/**
 * Move and turn handles on the selected piece. The handles move a stand-in
 * object; every change goes through the same store actions as the plan, so the
 * scene stays the only source of positions and a whole drag is one undo step.
 */
function ItemGizmo({
  item,
  mode,
  dispatch,
  busy,
}: {
  item: Item;
  mode: GizmoMode;
  dispatch: Dispatch<Action>;
  busy: MutableRefObject<boolean>;
}) {
  const camera = useThree((state) => state.camera);
  const canvas = useThree((state) => state.gl.domElement);
  const threeScene = useThree((state) => state.scene);
  const invalidate = useThree((state) => state.invalidate);
  const get = useThree((state) => state.get);
  const proxy = useMemo(() => new Object3D(), []);
  const dragging = useRef(false);
  const itemId = item.id;

  // Where the move arrow and the turn ring are on screen, published on the canvas
  // so automated tests can drag them like a person would. Uses the gizmo's own
  // sizing rule (distance times field of view, times its size, over four).
  useFrame((state) => {
    const view = state.camera as PerspectiveCamera;
    const factor = proxy.position.distanceTo(view.position) *
      Math.min((1.9 * Math.tan((Math.PI * view.fov) / 360)) / view.zoom, 7) * GIZMO_SIZE / 4;
    const toScreen = (point: Vector3) => {
      const p = point.clone().project(view);
      return `${Math.round(((p.x + 1) / 2) * state.size.width)},${Math.round(((1 - p.y) / 2) * state.size.height)}`;
    };
    const arrow = proxy.position.clone().add(new Vector3(factor * 0.35, 0, 0));
    const ring = proxy.position.clone().add(new Vector3(0, 0, factor * 0.5).applyQuaternion(proxy.quaternion));
    state.gl.domElement.setAttribute("data-move-handle", toScreen(arrow));
    state.gl.domElement.setAttribute("data-turn-handle", toScreen(ring));
  });

  // Follow the item whenever it changes from elsewhere (plan, inspector, undo).
  useEffect(() => {
    if (dragging.current) return;
    const { position, rotationY } = itemTransform(item);
    // On top of the piece, so the handles aren't buried inside it.
    proxy.position.set(position[0], position[1] + item.height_mm * MM, position[2]);
    proxy.rotation.set(0, rotationY, 0);
    proxy.updateMatrixWorld();
    invalidate();
  }, [proxy, item, invalidate]);

  useEffect(() => {
    const controls = new TransformControls(camera, canvas);
    const helper = controls.getHelper();
    threeScene.add(proxy);
    threeScene.add(helper);
    controls.attach(proxy);
    controls.setMode(mode);
    controls.setSpace(mode === "rotate" ? "local" : "world");
    controls.setTranslationSnap(MOVE_SNAP_M);
    controls.setRotationSnap(ROTATION_SNAP);
    controls.setSize(GIZMO_SIZE);
    if (mode === "translate") controls.showY = false;
    else {
      controls.showX = false;
      controls.showZ = false;
    }
    const redraw = () => invalidate();
    const onDragging = (event: { value: unknown }) => {
      const active = Boolean(event.value);
      const orbit = get().controls as OrbitControls | null;
      if (orbit) orbit.enabled = !active;
      dragging.current = active;
      if (active) {
        busy.current = true;
        dispatch({ type: "gestureBegin" });
      } else {
        dispatch({ type: "gestureEnd" });
        // The click that ends a drag arrives after this; let it pass first.
        setTimeout(() => {
          busy.current = false;
        }, 0);
      }
    };
    const onDown = () => {
      busy.current = true;
    };
    const onChange = () => {
      if (!dragging.current) return;
      if (mode === "translate") {
        dispatch({
          type: "gestureMove",
          id: itemId,
          x_mm: Math.round((proxy.position.x / MM) * 2) / 2,
          y_mm: Math.round((proxy.position.z / MM) * 2) / 2,
        });
      } else {
        // Read the turn from the stand-in's own x axis: Euler angles flip past 90°.
        const axis = X_AXIS.clone().applyQuaternion(proxy.quaternion);
        const yaw = Math.atan2(-axis.z, axis.x);
        const degrees = Math.round((-yaw * 180) / Math.PI);
        dispatch({ type: "gestureMove", id: itemId, patch: { rotation_deg: ((degrees % 360) + 360) % 360 } });
      }
    };
    controls.addEventListener("change", redraw);
    controls.addEventListener("dragging-changed", onDragging);
    controls.addEventListener("mouseDown", onDown);
    controls.addEventListener("objectChange", onChange);
    invalidate();
    return () => {
      controls.removeEventListener("change", redraw);
      controls.removeEventListener("dragging-changed", onDragging);
      controls.removeEventListener("mouseDown", onDown);
      controls.removeEventListener("objectChange", onChange);
      if (dragging.current) dispatch({ type: "gestureCancel" });
      const orbit = get().controls as OrbitControls | null;
      if (orbit) orbit.enabled = true;
      controls.detach();
      controls.dispose();
      threeScene.remove(helper);
      threeScene.remove(proxy);
      invalidate();
    };
  }, [camera, canvas, threeScene, proxy, mode, dispatch, invalidate, get, busy, itemId]);

  return null;
}

class WebGLBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="flex h-full items-center justify-center p-6 text-center text-sm text-muted">
        The 3D view needs WebGL, which isn’t available here. The floor plan and every fit check
        still work.
      </div>
    );
  }
}
