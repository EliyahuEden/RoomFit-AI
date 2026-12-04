"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Component, useEffect, useMemo, useRef, useState, type Dispatch, type MutableRefObject, type ReactNode, type RefObject } from "react";
import {
  BoxGeometry,
  BufferGeometry,
  CylinderGeometry,
  DoubleSide,
  EdgesGeometry,
  LineBasicMaterial,
  LineDashedMaterial,
  LineLoop,
  type Mesh,
  MeshStandardMaterial,
  NeutralToneMapping,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  Shape,
  ShapeGeometry,
  Vector2,
  Vector3,
  type DirectionalLight,
  type Texture,
} from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

import { finishOf, type Catalog } from "@/lib/catalog";
import { footprint, roomBounds, walls, type Corner } from "@/lib/scene/footprint";
import { onWall, wallInfos } from "@/lib/scene/openings";
import type { Action } from "@/lib/scene/store";
import { slotTagLines } from "@/lib/scene/slotReason";
import type { Issue, Item, Obstacle, Room, Scene } from "@/lib/scene/types";
import { surfaceOf, type Surface } from "@/lib/three/materials";
import { builtParts } from "@/lib/three/built";
import { framingDistance, furnitureParts, itemTransform, MM, type Part, type Tone } from "@/lib/three/model";
import {
  CONTACT_REACH_M,
  conflictHatch,
  contactShadow,
  fabricWeave,
  metreUVs,
  oakFloor,
  plasterBump,
  strawMats,
  strawMatsBump,
  wallShade,
  woodGrain,
} from "@/lib/three/textures";
import { step, walkable, walkStart, type Walkable } from "@/lib/three/walk";

import { ArrowDownIcon, ArrowLeftIcon, ArrowRightIcon, ArrowUpIcon } from "@/components/icons";

import { useCatalog } from "../catalog/useCatalog";
import {
  ACCENT_COLOR,
  CONFLICT_COLOR,
  DOOR_COLOR,
  EDGE_COLOR,
  GIZMO_COLORS,
  ITEM_FILLS,
  OBSTACLE_COLOR,
  WINDOW_COLOR,
} from "./colors";
import { GlbLook } from "./GlbLook";
import { loadSurface, tiled } from "@/lib/three/surface";

type Props = {
  scene: Scene;
  selectedId: string | null;
  conflictIds: Set<string>;
  /**
   * The fit check's problems, when known: their regions are hatched on the
   * floor and each conflicted piece carries a tag with the reason. Without
   * them a conflicted piece's own footprint is hatched.
   */
  conflicts?: Issue[];
  onSelect: (id: string | null) => void;
  /** When given, the selected piece can be moved and turned with a gizmo. */
  dispatch?: Dispatch<Action>;
  /** The floor finish: oak boards, or the landing page's straw mats. */
  floor?: FloorFinish;
  /**
   * Where a surface texture made from the room's photos can be loaded. Left
   * out where the viewer can't load them (shared links): the room's chosen
   * colours are drawn instead.
   */
  surfaceUrl?: (textureId: string) => string;
  /** The field behind the room: limestone in the studio, graphite on the landing's stage. */
  stage?: "light" | "night";
};

export type FloorFinish = "oak" | "mats";

type GizmoMode = "translate" | "rotate";

export type CameraPreset = "overview" | "above" | "eye" | "walk";

const PRESETS: { value: CameraPreset; label: string }[] = [
  { value: "overview", label: "Overview" },
  { value: "above", label: "From above" },
  { value: "eye", label: "Eye level" },
  { value: "walk", label: "Walk" },
];

/** What the walker is asked to do: keys held, on-screen buttons held, single taps. */
type WalkInput = {
  keys: Set<string>;
  pad: { forward: number; turn: number };
  nudge: { forward: number; turn: number };
};

export default function RoomView3D({ scene, selectedId, conflictIds, conflicts = [], onSelect, dispatch, floor = "oak", surfaceUrl, stage = "light" }: Props) {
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
  const hatched = useMemo(() => conflictAreas(scene, conflictIds, conflicts), [scene, conflictIds, conflicts]);
  const tags = useMemo(() => conflictTags(scene, conflicts), [scene, conflicts]);
  const tagHost = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<GizmoMode>("translate");
  /** True while the gizmo has the pointer, so that press doesn't count as a click on empty space. */
  const gizmoBusy = useRef(false);
  const selected = scene.items.find((item) => item.id === selectedId) ?? null;
  const movable = dispatch && selected && !selected.locked ? selected : null;
  const walking = camera.preset === "walk";
  const world = useMemo(() => walkable(scene.room, scene.items, scene.obstacles),
    [scene.room, scene.items, scene.obstacles]);
  const canWalk = useMemo(() => walkStart(world, scene.room) !== null, [world, scene.room]);
  const walkInput = useRef<WalkInput>({ keys: new Set(), pad: { forward: 0, turn: 0 }, nudge: { forward: 0, turn: 0 } });
  const setPad = (forward: number, turn: number) => {
    walkInput.current.pad = { forward, turn };
  };
  const nudge = (forward: number, turn: number) => {
    walkInput.current.nudge = { forward: forward * 500, turn: turn * ROTATION_SNAP };
  };
  const walkKeys = walking ? {
    tabIndex: 0,
    onKeyDown: (event: React.KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (WALK_KEYS.has(key)) {
        event.preventDefault();
        walkInput.current.keys.add(key);
      }
    },
    onKeyUp: (event: React.KeyboardEvent) => { walkInput.current.keys.delete(event.key.toLowerCase()); },
    onBlur: () => walkInput.current.keys.clear(),
    onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => event.currentTarget.focus({ preventScroll: true }),
  } : {};

  return (
    <WebGLBoundary>
      <div className="relative h-full w-full outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset"
        aria-label={walking ? "Walking through the room. Arrow keys or W, A, S, D to walk and turn." : undefined}
        role={walking ? "application" : undefined}
        {...walkKeys}>
        <Canvas
          // Walking swaps the controls and lens; the orbit presets glide instead.
          key={walking ? "walk" : "orbit"}
          frameloop="demand"
          dpr={[1, 2]}
          shadows
          // Neutral keeps the finishes' own colours; the default filmic curve washes pale woods out.
          gl={{ toneMapping: NeutralToneMapping, toneMappingExposure: 0.92 }}
          camera={{ fov: walking ? EYE_FOV : FOV, near: 0.05, far: 1000 }}
          onPointerMissed={() => {
            if (!gizmoBusy.current) onSelect(null);
          }}
          aria-label={walking
            ? "3D view of the room at eye height. Drag to look around."
            : "3D view of the room. Drag to orbit, scroll to zoom. Select a piece to move or turn it with the handles."}
          role="img"
        >
          <color attach="background" args={[stage === "night" ? NIGHT_STAGE_COLOR : STAGE_COLOR]} />
          <Daylight />
          <hemisphereLight args={["#fff9ef", "#b8a990", 0.55]} />
          <Sun middle={middle} reach={reach} height={height} />
          {walking ? (
            <WalkControls world={world} room={scene.room} input={walkInput} />
          ) : (
          <Controls
            preset={camera.preset}
            request={camera.n}
            middle={middle}
            width={width}
            depth={depth}
            height={height}
            box={box}
          />
          )}
          <RoomShell room={scene.room} floor={floor} surfaceUrl={surfaceUrl} />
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
          <ConflictHatch areas={hatched} />
          <TagProjector host={tagHost} layout={tags.map((tag) => tag.id + tag.at.join()).join("|")} />
          {movable && dispatch && (
            <ItemGizmo key={`${movable.id}-${mode}`} item={movable} mode={mode} dispatch={dispatch}
              busy={gizmoBusy} />
          )}
        </Canvas>
        {/* Each conflicted piece's tag, as on the plan, placed over the piece every frame. */}
        <div ref={tagHost} className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
          {tags.map((tag) => (
            <div key={tag.id} data-testid="slot-tag-3d" data-x={tag.at[0]} data-y={tag.at[1]} data-z={tag.at[2]}
              style={{ visibility: "hidden" }}
              className="band absolute left-0 top-0 rounded-sm px-2 py-1 text-center text-[11px] leading-tight whitespace-nowrap shadow-float">
              <div className="font-semibold">{tag.lines[0]}</div>
              <div>{tag.lines[1]}</div>
            </div>
          ))}
        </div>
        {dispatch && selected && (
          <div className="veil absolute start-3 top-3 inline-flex animate-rise items-center gap-0.5 rounded-sm p-1"
            role="group" aria-label="3D handles">
            {selected.locked ? (
              <span className="px-2 py-1 text-xs text-muted">{selected.name} is locked in place</span>
            ) : (
              ([["translate", "Move"], ["rotate", "Turn"]] as const).map(([value, label]) => (
                <button key={value} type="button" className="segment segment-dark" aria-pressed={mode === value}
                  onClick={() => setMode(value)}>
                  {label}
                </button>
              ))
            )}
          </div>
        )}
        {walking && (
          <>
            <p className="veil absolute end-3 top-16 max-w-56 rounded-sm px-2.5 py-1.5 text-xs text-muted">
              {canWalk
                ? "Drag to look around. Arrow keys or W A S D to walk."
                : "There is nowhere free to stand in this room."}
            </p>
            {canWalk && (
              <div className="veil absolute end-3 bottom-20 grid grid-cols-3 gap-0.5 rounded-sm p-1"
                role="group" aria-label="Walk">
                <span />
                <WalkButton onHold={setPad} onTap={nudge} forward={1} turn={0} label="Walk forward"><ArrowUpIcon /></WalkButton>
                <span />
                <WalkButton onHold={setPad} onTap={nudge} forward={0} turn={-1} label="Turn left"><ArrowLeftIcon /></WalkButton>
                <WalkButton onHold={setPad} onTap={nudge} forward={-1} turn={0} label="Walk back"><ArrowDownIcon /></WalkButton>
                <WalkButton onHold={setPad} onTap={nudge} forward={0} turn={1} label="Turn right"><ArrowRightIcon /></WalkButton>
              </div>
            )}
          </>
        )}
        <div className="veil absolute end-3 top-3 inline-flex rounded-sm p-1 whitespace-nowrap"
          role="group" aria-label="Camera">
          {PRESETS.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              className="segment segment-dark"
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
/** The stage behind the room: limestone, lit. */
const STAGE_COLOR = "#e9e3d8";
/** The landing's screening field: graphite, a shade lifted from the page so the room's edge reads. */
const NIGHT_STAGE_COLOR = "#232826";
/** Overview direction from the room's centre: above and in front, slightly to the right. */
const VIEW_DIRECTION = new Vector3(0.32, 0.82, 0.78).normalize();
const EYE_HEIGHT = 1.6;
const EYE_FOV = 62;

/** Hold to keep walking or turning; a tap, a click or Enter takes one step or a 15° turn. */
function WalkButton({ onHold, onTap, forward, turn, label, children }: {
  onHold: (forward: number, turn: number) => void;
  onTap: (forward: number, turn: number) => void;
  forward: number;
  turn: number;
  label: string;
  children: ReactNode;
}) {
  const pressedAt = useRef(0);
  const release = () => onHold(0, 0);
  return (
    <button type="button" className="segment touch-none" aria-label={label}
      onPointerDown={() => {
        pressedAt.current = performance.now();
        onHold(forward, turn);
      }}
      onPointerUp={release}
      onPointerLeave={release}
      onPointerCancel={release}
      onClick={() => {
        // Keyboard clicks have no press; short presses are taps. A long hold already walked.
        if (pressedAt.current === 0 || performance.now() - pressedAt.current < 250) {
          onTap(forward, turn);
        }
        pressedAt.current = 0;
      }}>
      {children}
    </button>
  );
}

const WALK_KEYS = new Set(["arrowup", "arrowdown", "arrowleft", "arrowright", "w", "a", "s", "d"]);
const WALK_SPEED_MM = 1300; // per second: an easy indoor pace
const TURN_SPEED = 1.5; // radians per second

/**
 * First-person walking at eye height. The camera's place is plan millimetres
 * moved by `step`, which never lets it through a wall or into furniture.
 * Drag to look; keys and the on-screen buttons walk and turn.
 */
function WalkControls({ world, room, input }: {
  world: Walkable;
  room: Room;
  input: MutableRefObject<WalkInput>;
}) {
  const get = useThree((state) => state.get);
  const canvas = useThree((state) => state.gl.domElement);
  const invalidate = useThree((state) => state.invalidate);
  const worldRef = useRef(world);
  useEffect(() => {
    worldRef.current = world;
  }, [world]);
  const eye = Math.min(EYE_HEIGHT, room.ceiling_height_mm * MM - 0.1);

  useEffect(() => {
    const camera = get().camera;
    const start = walkStart(worldRef.current, room);
    const box = roomBounds(room);
    const pose = {
      at: start?.at ?? ([(box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2] as Corner),
      heading: start?.heading ?? -Math.PI / 2,
      pitch: -0.08,
    };
    camera.rotation.order = "YXZ";
    const apply = () => {
      camera.position.set(pose.at[0] * MM, eye, pose.at[1] * MM);
      // Plan heading 0 looks along +x; a camera at yaw 0 looks along -z.
      camera.rotation.set(pose.pitch, -(pose.heading + Math.PI / 2), 0);
      canvas.setAttribute("data-walk", `${Math.round(pose.at[0])},${Math.round(pose.at[1])}`);
      invalidate();
    };
    apply();

    let looking: { x: number; y: number } | null = null;
    const down = (event: PointerEvent) => {
      looking = { x: event.clientX, y: event.clientY };
    };
    const move = (event: PointerEvent) => {
      if (!looking) return;
      pose.heading += (event.clientX - looking.x) * 0.005;
      pose.pitch = Math.max(-0.9, Math.min(0.9, pose.pitch - (event.clientY - looking.y) * 0.004));
      looking = { x: event.clientX, y: event.clientY };
      apply();
    };
    const up = () => {
      looking = null;
    };
    canvas.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);

    let last = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const { keys, pad, nudge } = input.current;
      const held = (...names: string[]) => (names.some((name) => keys.has(name)) ? 1 : 0);
      const forward = held("w", "arrowup") - held("s", "arrowdown") + pad.forward;
      const strafe = held("d") - held("a");
      const turn = held("arrowright") - held("arrowleft") + pad.turn;
      let distance = Math.sign(forward) * WALK_SPEED_MM * dt;
      const side = Math.sign(strafe) * WALK_SPEED_MM * dt;
      let turning = Math.sign(turn) * TURN_SPEED * dt;
      if (nudge.forward || nudge.turn) {
        distance += nudge.forward;
        turning += nudge.turn;
        input.current.nudge = { forward: 0, turn: 0 };
      }
      if (distance || side || turning) {
        pose.heading += turning;
        const h = pose.heading;
        const to: Corner = [
          pose.at[0] + Math.cos(h) * distance + Math.cos(h + Math.PI / 2) * side,
          pose.at[1] + Math.sin(h) * distance + Math.sin(h + Math.PI / 2) * side,
        ];
        pose.at = step(worldRef.current, pose.at, to);
        apply();
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      canvas.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      canvas.removeAttribute("data-walk");
      camera.rotation.order = "XYZ";
    };
    // The walk starts once per entry into the mode; later edits only change what blocks it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [get, canvas, invalidate, eye, input]);

  return null;
}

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
      intensity={2.1}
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
  request,
  middle,
  width,
  depth,
  height,
  box,
}: {
  preset: CameraPreset;
  /** Counts preset choices, so choosing the same one again reframes the room. */
  request: number;
  middle: { x: number; z: number };
  width: number;
  depth: number;
  height: number;
  box: { minX: number; maxX: number; minY: number; maxY: number };
}) {
  const camera = useThree((state) => state.camera) as PerspectiveCamera;
  const canvas = useThree((state) => state.gl.domElement);
  const invalidate = useThree((state) => state.invalidate);
  const get = useThree((state) => state.get);
  const set = useThree((state) => state.set);
  const controlsRef = useRef<OrbitControls | null>(null);
  const framed = useRef(false);

  // One set of orbit controls for the life of the view.
  useEffect(() => {
    const controls = new OrbitControls(camera, canvas);
    controls.maxPolarAngle = Math.PI / 2 - 0.04; // stay above the floor
    controls.enableDamping = false;
    const redraw = () => invalidate();
    controls.addEventListener("change", redraw);
    controlsRef.current = controls;
    // Shared through the store so the gizmo can pause orbiting while it drags.
    set({ controls });
    return () => {
      controls.removeEventListener("change", redraw);
      controls.dispose();
      controlsRef.current = null;
      set({ controls: null });
    };
  }, [camera, canvas, invalidate, set]);

  // Each preset is a pose; the camera glides to it, or jumps under reduced motion.
  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    // The live camera, read from the store: moving it is imperative work.
    const camera = get().camera as PerspectiveCamera;
    // Read the size now: resizing later must not undo the user's own orbit.
    const { width: px, height: py } = get().size;
    const aspect = px > 0 && py > 0 ? px / py : 1;
    const fov = preset === "eye" ? EYE_FOV : FOV;
    const target = new Vector3(middle.x, height * 0.2, middle.z);
    const position = new Vector3();
    if (preset === "above") {
      // Straight down, with the plan's top edge at the top of the view.
      const radius = Math.hypot(width, depth) * 0.5;
      target.set(middle.x, 0, middle.z);
      position.set(middle.x, framingDistance(radius, fov, aspect), middle.z + 0.001);
    } else if (preset === "eye") {
      // Standing in the front-left corner, looking across the room's diagonal
      // with a wider lens, as a person in the doorway would.
      target.set(middle.x, 0.9, middle.z);
      position.set(box.minX * MM + 0.35, Math.min(EYE_HEIGHT, height - 0.1), box.maxY * MM - 0.35);
    } else {
      // Radius of the sphere around the floor plan and the lower walls, with a little air.
      const radius = Math.hypot(width, depth, height * 0.5) * 0.5;
      position.copy(VIEW_DIRECTION).multiplyScalar(framingDistance(radius, fov, aspect)).add(target);
    }
    const settle = () => {
      controls.minDistance = preset === "eye" ? 0.2 : 1;
      controls.maxDistance = Math.max(150, position.distanceTo(target) * 2);
      controls.enabled = true;
      controls.update();
      invalidate();
    };
    const instant = !framed.current || prefersReducedMotion();
    framed.current = true;
    if (instant) {
      camera.position.copy(position);
      camera.fov = fov;
      camera.updateProjectionMatrix();
      controls.target.copy(target);
      settle();
      return;
    }
    const from = { position: camera.position.clone(), target: controls.target.clone(), fov: camera.fov };
    const started = performance.now();
    let frame = 0;
    controls.enabled = false;
    const step = (now: number) => {
      const t = Math.min(1, (now - started) / GLIDE_MS);
      const k = 1 - Math.pow(2, -10 * t); // exponential ease-out
      camera.position.lerpVectors(from.position, position, k);
      controls.target.lerpVectors(from.target, target, k);
      camera.fov = from.fov + (fov - from.fov) * k;
      camera.updateProjectionMatrix();
      camera.lookAt(controls.target);
      invalidate();
      if (t < 1) frame = requestAnimationFrame(step);
      else settle();
    };
    frame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(frame);
      controls.enabled = true;
    };
  }, [invalidate, get, preset, request, middle.x, middle.z, width, depth, height, box.minX, box.maxY]);

  return null;
}

const GLIDE_MS = 700;

function prefersReducedMotion() {
  return typeof window !== "undefined" && (
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
    || document.documentElement.dataset.motion === "reduce"
  );
}

/**
 * Soft light from every direction, as a room with pale walls and a bright
 * window gives: it fills the shadows and lets satin and wood surfaces show.
 * Built once from three's own RoomEnvironment, no image to download.
 */
function Daylight() {
  const gl = useThree((state) => state.gl);
  const get = useThree((state) => state.get);
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => {
    const scene = get().scene;
    const pmrem = new PMREMGenerator(gl);
    const room = new RoomEnvironment();
    const environment = pmrem.fromScene(room, 0.04).texture;
    scene.environment = environment;
    scene.environmentIntensity = 0.42;
    invalidate();
    return () => {
      scene.environment = null;
      environment.dispose();
      room.dispose();
      pmrem.dispose();
    };
  }, [gl, get, invalidate]);
  return null;
}

const SKIRTING_M = 0.07;

/**
 * Floor, walls and skirting. Walls face inward only, so the near ones vanish
 * and you can see in; the skirting is a single inward face for the same reason.
 */
function RoomShell({ room, floor: finish, surfaceUrl }: {
  room: Room;
  floor: FloorFinish;
  surfaceUrl?: (textureId: string) => string;
}) {
  const floor = useMemo(() => {
    const shape = new Shape();
    room.vertices.forEach((p, i) =>
      i === 0 ? shape.moveTo(p.x_mm * MM, p.y_mm * MM) : shape.lineTo(p.x_mm * MM, p.y_mm * MM),
    );
    return shape;
  }, [room.vertices]);
  const box = roomBounds(room);
  const look = room.look;
  const floorTexture = useSurface(look?.floor ?? null, surfaceUrl, box);
  const wallTexture = useSurface(look?.walls ?? null, surfaceUrl, null);
  // A plain chosen colour replaces the built-in boards; a texture replaces both.
  const plainFloor = Boolean(look?.floor?.color) || Boolean(floorTexture);
  // Made for this view and released with it.
  const textures = useMemo(() => {
    const mats = finish === "mats";
    const map = plainFloor ? null : mats ? strawMats() : oakFloor();
    const bump = plainFloor ? null : mats ? strawMatsBump() : null;
    // Shape UVs are plan metres: start the mat lattice at the room's corner.
    for (const texture of [map, bump]) {
      texture?.offset.set(-box.minX * MM * texture.repeat.x, -box.minY * MM * texture.repeat.y);
    }
    return { map, bump, plaster: plasterBump() };
  }, [finish, plainFloor, box.minX, box.minY]);
  useEffect(() => () => Object.values(textures).forEach((texture) => texture?.dispose()), [textures]);
  const { map, bump, plaster } = textures;
  const height = room.ceiling_height_mm * MM;
  const floorMap = floorTexture ?? map;
  const floorColor = floorTexture ? "#ffffff" : look?.floor?.color ?? (map ? "#ffffff" : "#d9cdb6");

  return (
    <group>
      {/* Rotating +90° about X maps the shape's (x, y) onto the world's (x, z). */}
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, -0.001, 0]} receiveShadow>
        <shapeGeometry args={[floor]} />
        <meshStandardMaterial key={floorMap?.uuid ?? "plain"} color={floorColor} map={floorMap}
          bumpMap={bump} bumpScale={0.6} roughness={finish === "mats" ? 0.88 : floorTexture ? 0.7 : 0.55}
          side={DoubleSide} />
      </mesh>
      {walls(room).map((wall, index) => (
        <Wall key={index} lengthM={wall.lengthMm * MM} heightM={height} plaster={plaster}
          color={wallTexture ? "#ffffff" : look?.walls?.color ?? "#f3eee5"} map={wallTexture}
          position={[((wall.a.x_mm + wall.b.x_mm) / 2) * MM, height / 2, ((wall.a.y_mm + wall.b.y_mm) / 2) * MM]}
          yaw={Math.atan2(wall.inward[0], wall.inward[1])} />
      ))}
      <Skirting room={room} />
      <WallShade room={room} />
    </group>
  );
}

type SurfaceLook = NonNullable<NonNullable<Room["look"]>["floor"]>;

/**
 * The photo texture of a floor or walls, once loaded; null until then, when
 * there is none, or when it can't be loaded (the chosen colour shows instead).
 */
function useSurface(
  surface: SurfaceLook | null,
  surfaceUrl: ((textureId: string) => string) | undefined,
  box: { minX: number; minY: number } | null,
): Texture | null {
  const invalidate = useThree((state) => state.invalidate);
  const id = surface?.texture_id ?? null;
  const w = surface?.tile_width_mm ?? 0;
  const h = surface?.tile_height_mm ?? 0;
  const url = id && surfaceUrl ? surfaceUrl(id) : null;
  const [loaded, setLoaded] = useState<{ url: string; texture: Texture } | null>(null);
  useEffect(() => {
    if (!url) return;
    let active = true;
    loadSurface(url).then(
      (texture) => {
        if (active) setLoaded((now) => (now?.url === url && now.texture === texture ? now : { url, texture }));
      },
      () => {
        if (active) setLoaded(null);
      },
    );
    return () => {
      active = false;
    };
  }, [url]);
  const minX = box?.minX ?? 0;
  const minY = box?.minY ?? 0;
  const texture = useMemo(() => {
    if (!url || !loaded || loaded.url !== url || w <= 0 || h <= 0) return null;
    const made = tiled(loaded.texture, w, h);
    made.offset.set(-minX * MM * made.repeat.x, -minY * MM * made.repeat.y);
    return made;
  }, [url, loaded, w, h, minX, minY]);
  useEffect(() => {
    invalidate();
    return () => texture?.dispose();
  }, [texture, invalidate]);
  return texture;
}

function Wall({ lengthM, heightM, plaster, color, map, position, yaw }: {
  lengthM: number;
  heightM: number;
  plaster: Texture | null;
  color: string;
  map: Texture | null;
  position: [number, number, number];
  yaw: number;
}) {
  const geometry = useMemo(() => metreUVs(new PlaneGeometry(lengthM, heightM)), [lengthM, heightM]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh geometry={geometry} position={position} rotation={[0, yaw, 0]} raycast={() => null} receiveShadow>
      <meshStandardMaterial key={map?.uuid ?? "plain"} color={color} map={map} roughness={0.92}
        bumpMap={map ? null : plaster} bumpScale={0.35} />
    </mesh>
  );
}

/** How far the shade where floor meets wall reaches into the room, in metres. */
const WALL_SHADE_M = 0.42;

/**
 * The darker floor along each wall's foot, as the corner of a real room has.
 * Each strip shows only while its wall does: a wall seen from behind is left
 * out of the view, and its shade goes with it.
 */
function WallShade({ room }: { room: Room }) {
  const texture = useMemo(() => wallShade(), []);
  useEffect(() => () => texture?.dispose(), [texture]);
  const strips = useRef<(Mesh | null)[]>([]);
  const runs = walls(room).map((wall) => ({
    x: ((wall.a.x_mm + wall.b.x_mm) / 2) * MM,
    z: ((wall.a.y_mm + wall.b.y_mm) / 2) * MM,
    inward: wall.inward,
    length: wall.lengthMm * MM,
  }));
  useFrame(({ camera }) => {
    runs.forEach((run, index) => {
      const strip = strips.current[index];
      if (strip) {
        strip.visible = (camera.position.x - run.x) * run.inward[0] + (camera.position.z - run.z) * run.inward[1] > 0;
      }
    });
  });
  if (!texture) return null;
  return (
    <group>
      {runs.map((run, index) => (
        <group key={index} position={[run.x, 0, run.z]} rotation={[0, Math.atan2(run.inward[0], run.inward[1]), 0]}>
          {/* Laid flat: the strip's top edge (the dark one) against the wall. */}
          <mesh ref={(node) => {
            strips.current[index] = node;
          }} geometry={UNIT_PLANE} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.002, WALL_SHADE_M / 2]}
            scale={[run.length, WALL_SHADE_M, 1]} raycast={() => null}>
            <meshBasicMaterial map={texture} color="#2a2219" transparent opacity={0.5} depthWrite={false}
              toneMapped={false} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/** A painted skirting board along every wall, broken where a door stands. */
function Skirting({ room }: { room: Room }) {
  const infos = wallInfos(room);
  const runs: { key: string; x: number; z: number; yaw: number; length: number }[] = [];
  infos.forEach((wall) => {
    const doors = room.openings
      .filter((o) => o.kind === "door" && o.wall_index === wall.index)
      .map((o) => [o.offset_mm, o.offset_mm + o.width_mm] as const)
      .sort((a, b) => a[0] - b[0]);
    let from = 0;
    const cuts = [...doors, [wall.lengthMm, wall.lengthMm] as const];
    for (const [a, b] of cuts) {
      if (a - from > 20) {
        const [x, z] = onWall(wall, (from + a) / 2, 12);
        runs.push({ key: `${wall.index}-${from}`, x, z, yaw: Math.atan2(wall.inward[0], wall.inward[1]),
          length: (a - from) * MM });
      }
      from = Math.max(from, b);
    }
  });
  return (
    <group>
      {runs.map((run) => (
        <mesh key={run.key} position={[run.x * MM, SKIRTING_M / 2, run.z * MM]} rotation={[0, run.yaw, 0]}
          raycast={() => null} receiveShadow>
          <planeGeometry args={[run.length, SKIRTING_M]} />
          <meshStandardMaterial color="#e9e2d5" roughness={0.45} />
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
              <meshStandardMaterial color={conflicted ? CONFLICT_COLOR : DOOR_COLOR} roughness={0.55} />
            </mesh>
            <DoorHandle wall={wall} rotation={rotation}
              along={opening.hinge === "near" ? opening.offset_mm + opening.width_mm - 90 : opening.offset_mm + 90} />
          </group>
        );
      })}
    </group>
  );
}

/** A slim lever on the latch side, on the door's face so it hides with the wall. */
function DoorHandle({ wall, along, rotation }: {
  wall: ReturnType<typeof wallInfos>[number];
  along: number;
  rotation: [number, number, number];
}) {
  const [x, z] = onWall(wall, along, 7);
  return (
    <mesh position={[x * MM, 1.02, z * MM]} rotation={rotation} raycast={() => null}>
      <planeGeometry args={[0.13, 0.022]} />
      <meshStandardMaterial color="#3a3b38" roughness={0.35} metalness={0.7} />
    </mesh>
  );
}

function FixedObstacle({ obstacle, conflicted }: { obstacle: Obstacle; conflicted: boolean }) {
  const { position, rotationY } = itemTransform(obstacle);
  const [part] = furnitureParts("other", obstacle.width_mm, obstacle.depth_mm, obstacle.height_mm);
  const surface = surfaceOf("main", OBSTACLE_COLOR, null, conflicted ? CONFLICT_COLOR : null);
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <Solid part={part!} surface={surface} grain={null} edge={EDGE_COLOR} highlighted={false} shadows />
      {!(obstacle.elevation_mm > 0) && <ContactShadow widthMm={obstacle.width_mm} depthMm={obstacle.depth_mm} />}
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
  const look = item.appearance?.model ?? null;
  const built = look?.kind === "built" ? look.params ?? null : null;
  const parts = useMemo(
    () => built
      ? builtParts(built, item.width_mm, item.depth_mm, item.height_mm)
      : furnitureParts(item.kind, item.width_mm, item.depth_mm, item.height_mm, shape),
    [built, item.kind, item.width_mm, item.depth_mm, item.height_mm, shape],
  );
  const { position, rotationY } = itemTransform(item);
  const base = finish?.color ?? ITEM_FILLS[item.kind];
  const material = finish?.material ?? null;
  const conflict = conflicted ? CONFLICT_COLOR : null;
  const [hovered, setHovered] = useState(false);
  useEffect(() => () => {
    if (hovered) document.body.style.cursor = "";
  }, [hovered]);

  const solids = parts.map((part, index) => (
    <Solid
      key={index}
      part={part}
      surface={surfaceOf(part.tone, part.color ?? base, material, conflict, built ? null : item.appearance?.accent_color ?? null)}
      grain={grainOf(part.tone, material, item.kind)}
      edge={selected ? ACCENT_COLOR : EDGE_COLOR}
      highlighted={selected}
      hovered={hovered && !selected}
      shadows={item.kind !== "rug"}
    />
  ));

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
      {look?.kind === "glb" ? (
        <>
          <GlbLook assetId={look.asset_id} frontDeg={look.front_deg} widthMm={item.width_mm}
            depthMm={item.depth_mm} heightMm={item.height_mm} conflict={conflict} fallback={solids} />
          {selected && (
            <lineSegments geometry={UNIT_EDGES} material={lineFor(ACCENT_COLOR, true)}
              position={[0, (item.height_mm * MM) / 2, 0]}
              scale={[item.width_mm * MM, item.height_mm * MM, item.depth_mm * MM]} raycast={() => null} />
          )}
        </>
      ) : solids}
      {/* A conflicted piece is outlined in the conflict colour; the selected outline wins. */}
      {conflicted && !selected && (
        <lineSegments geometry={UNIT_EDGES} material={lineFor(CONFLICT_COLOR, true)}
          position={[0, (item.height_mm * MM) / 2, 0]}
          scale={[item.width_mm * MM + 0.012, item.height_mm * MM + 0.006, item.depth_mm * MM + 0.012]}
          raycast={() => null} />
      )}
      {/* Rugs lie flat, and a raised piece (a wall shelf) doesn't touch the floor. */}
      {item.kind !== "rug" && !(item.elevation_mm > 0) && (
        <ContactShadow widthMm={item.width_mm} depthMm={item.depth_mm} />
      )}
    </group>
  );
}

type Area = { x_mm: number; y_mm: number }[];

/**
 * Where the floor is hatched: each problem's regions, and the footprint of a
 * conflicted piece no region covers (a piece being dragged into trouble, say).
 */
function conflictAreas(scene: Scene, conflictIds: Set<string>, conflicts: Issue[]): Area[] {
  const areas: Area[] = conflicts.flatMap((issue) => issue.regions);
  const covered = new Set(conflicts.filter((issue) => issue.regions.length > 0).flatMap((issue) => issue.item_ids));
  for (const item of scene.items) {
    if (!conflictIds.has(item.id) || covered.has(item.id)) continue;
    areas.push(footprint(item).map(([x, y]) => ({ x_mm: x, y_mm: y })));
  }
  return areas;
}

/** A tag over each conflicted piece: two lines, anchored a little above its top. */
function conflictTags(scene: Scene, conflicts: Issue[]) {
  return scene.items.flatMap((item) => {
    const lines = slotTagLines(item.name,
      conflicts.filter((issue) => issue.item_ids.includes(item.id)).map((issue) => issue.message));
    if (!lines) return [];
    const top = ((item.elevation_mm ?? 0) + item.height_mm) * MM + 0.08;
    return [{ id: item.id, lines, at: [item.x_mm * MM, top, item.y_mm * MM] as const }];
  });
}

let hatchTexture: Texture | null | undefined;
function hatchMap() {
  if (hatchTexture === undefined) hatchTexture = conflictHatch(CONFLICT_COLOR);
  return hatchTexture;
}
const hatchEdge = new LineDashedMaterial({ color: CONFLICT_COLOR, dashSize: 0.06, gapSize: 0.04 });

/** The hatched areas on the floor, each with a dashed edge: the plan's hatch, in the room. */
function ConflictHatch({ areas }: { areas: Area[] }) {
  const map = hatchMap();
  const drawn = useMemo(() => areas.filter((area) => area.length >= 3).map((area) => {
    // Plan y runs into the room; the shape lies in x/y and is turned flat, so y is flipped.
    const shape = new Shape(area.map((p) => new Vector2(p.x_mm * MM, -p.y_mm * MM)));
    const fill = new ShapeGeometry(shape);
    const edge = new LineLoop(
      new BufferGeometry().setFromPoints(area.map((p) => new Vector3(p.x_mm * MM, 0.006, p.y_mm * MM))),
      hatchEdge,
    );
    edge.computeLineDistances();
    edge.raycast = () => undefined;
    return { fill, edge };
  }), [areas]);
  useEffect(() => () => {
    for (const { fill, edge } of drawn) {
      fill.dispose();
      edge.geometry.dispose();
    }
  }, [drawn]);
  return (
    <group>
      {drawn.map(({ fill, edge }, index) => (
        <group key={index}>
          {map && (
            <mesh geometry={fill} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.005, 0]} raycast={() => null}>
              <meshBasicMaterial map={map} transparent opacity={0.85} depthWrite={false}
                polygonOffset polygonOffsetFactor={-2} toneMapped={false} />
            </mesh>
          )}
          <primitive object={edge} />
        </group>
      ))}
    </group>
  );
}

/**
 * Moves each tag in `host` over its anchor (its data-x/y/z, in metres) on
 * every frame the view draws, and hides it when the anchor is behind the
 * camera or off screen. `layout` changes when tags come or go or move.
 */
function TagProjector({ host, layout }: { host: RefObject<HTMLDivElement | null>; layout: string }) {
  const point = useMemo(() => new Vector3(), []);
  const invalidate = useThree((state) => state.invalidate);
  // The tags are drawn by the page's own tree, which may commit after this one: draw once they're there.
  useEffect(() => {
    const frame = requestAnimationFrame(() => invalidate());
    return () => cancelAnimationFrame(frame);
  }, [layout, invalidate]);
  useFrame(({ camera, size }) => {
    const root = host.current;
    if (!root) return;
    for (const tag of Array.from(root.children) as HTMLElement[]) {
      point.set(Number(tag.dataset.x), Number(tag.dataset.y), Number(tag.dataset.z)).project(camera);
      const shown = point.z < 1 && Math.abs(point.x) <= 1.05 && Math.abs(point.y) <= 1.05;
      tag.style.visibility = shown ? "visible" : "hidden";
      if (!shown) continue;
      const x = ((point.x + 1) / 2) * size.width;
      const y = ((1 - point.y) / 2) * size.height;
      tag.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
    }
  });
  return null;
}

/** Contact shadow textures, shared by footprint size to 2 cm; the oldest go past 64. */
const contactShadows = new Map<string, Texture | null>();
function contactShadowFor(widthM: number, depthM: number): Texture | null {
  const w = Math.round(widthM * 50) / 50;
  const d = Math.round(depthM * 50) / 50;
  const key = `${w}:${d}`;
  if (!contactShadows.has(key)) {
    if (contactShadows.size >= 64) {
      const [oldest, texture] = contactShadows.entries().next().value!;
      texture?.dispose();
      contactShadows.delete(oldest);
    }
    contactShadows.set(key, contactShadow(w, d));
  }
  return contactShadows.get(key) ?? null;
}

/**
 * The soft dark pool right under a piece, which grounds it on the floor in any
 * light; the sun's shadow alone leaves pieces floating where it falls away.
 */
function ContactShadow({ widthMm, depthMm }: { widthMm: number; depthMm: number }) {
  const w = widthMm * MM;
  const d = depthMm * MM;
  const map = contactShadowFor(w, d);
  if (!map) return null;
  return (
    <mesh geometry={UNIT_PLANE} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.003, 0]}
      scale={[w + CONTACT_REACH_M * 2, d + CONTACT_REACH_M * 2, 1]} raycast={() => null}>
      <meshBasicMaterial map={map} color="#1f1a14" transparent opacity={0.7} depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

/** Which surface detail a part gets: wood grain, a fabric weave, or none. */
type Grain = "wood" | "fabric" | null;

function grainOf(tone: Tone | undefined, material: string | null, kind: Item["kind"]): Grain {
  if (tone === "bedding" || tone === "lampshade") return "fabric";
  if (tone === "metal") return null;
  if (material === "wood") return "wood";
  if (material === "fabric") return "fabric";
  // Without a finish, upholstered kinds still read as cloth.
  if (!material && (kind === "sofa" || kind === "rug")) return "fabric";
  return null;
}

// Shared unit geometries for highlights and cylinders, scaled per part.
const UNIT_BOX = new BoxGeometry(1, 1, 1);
const UNIT_EDGES = new EdgesGeometry(UNIT_BOX);
const UNIT_CYLINDER = new CylinderGeometry(0.5, 0.5, 1, 28);
const UNIT_PLANE = new PlaneGeometry(1, 1);

/**
 * Boxes get softly rounded edges, so light catches them as it does real
 * furniture. Rounding can't be scaled from one unit box without distorting, so
 * geometries are shared by size (to the millimetre): a room of identical
 * chairs still builds each part once. Texture UVs are plan metres.
 */
const roundedBoxes = new Map<string, BufferGeometry>();
function boxGeometry([sx, sy, sz]: [number, number, number]): BufferGeometry {
  const key = `${sx.toFixed(3)}|${sy.toFixed(3)}|${sz.toFixed(3)}`;
  let geometry = roundedBoxes.get(key);
  if (!geometry) {
    const smallest = Math.min(sx, sy, sz);
    const radius = Math.min(0.012, smallest * 0.22);
    geometry = metreUVs(radius < 0.002
      ? new BoxGeometry(sx, sy, sz)
      : new RoundedBoxGeometry(sx, sy, sz, 2, radius));
    roundedBoxes.set(key, geometry);
  }
  return geometry;
}

let grainTextures: { wood: Texture | null; fabric: Texture | null } | null = null;
function grainTexture(grain: Exclude<Grain, null>): Texture | null {
  grainTextures ??= { wood: woodGrain(), fabric: fabricWeave() };
  return grainTextures[grain];
}

// Materials are shared by look, so a room of identical chairs uses one.
const materials = new Map<string, MeshStandardMaterial>();
function materialFor(surface: Surface, grain: Grain, highlighted: boolean, hovered = false): MeshStandardMaterial {
  const key = `${surface.color}|${surface.roughness}|${surface.metalness}|${grain}|${highlighted}|${hovered}`;
  let material = materials.get(key);
  if (!material) {
    material = new MeshStandardMaterial({
      color: surface.color,
      roughness: surface.roughness,
      metalness: surface.metalness,
      emissive: highlighted || hovered ? ACCENT_COLOR : "#000000",
      emissiveIntensity: highlighted ? 0.25 : hovered ? 0.1 : 0,
    });
    if (grain === "wood") material.map = grainTexture("wood");
    if (grain === "fabric") {
      material.bumpMap = grainTexture("fabric");
      material.bumpScale = 0.8;
    }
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
  grain,
  edge,
  highlighted,
  hovered = false,
  shadows,
}: {
  part: Part;
  surface: Surface;
  grain: Grain;
  edge: string;
  highlighted: boolean;
  hovered?: boolean;
  shadows: boolean;
}) {
  const material = materialFor(surface, grain, highlighted, hovered);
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
    <group position={part.center}>
      <mesh geometry={boxGeometry(part.size)} material={material} castShadow={shadows} receiveShadow />
      {/* Only the selected item is outlined: edges on everything double the draw calls. */}
      {highlighted && (
        <lineSegments geometry={UNIT_EDGES} material={lineFor(edge, highlighted)} scale={part.size}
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
    // Frames run before the renderer refreshes the camera's matrices; a camera
    // that just moved (a preset glide, a resize) would be projected stale.
    view.updateMatrixWorld();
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
    controls.setColors(GIZMO_COLORS.x, GIZMO_COLORS.y, GIZMO_COLORS.z, GIZMO_COLORS.active);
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
