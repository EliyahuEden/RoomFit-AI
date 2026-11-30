"use client";

import { Canvas, useThree } from "@react-three/fiber";
import { Component, useEffect, useMemo, useState, type ReactNode } from "react";
import { BoxGeometry, DoubleSide, EdgesGeometry, PerspectiveCamera, Shape, Vector3 } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

import { roomBounds, walls } from "@/lib/scene/footprint";
import { onWall, wallInfos } from "@/lib/scene/openings";
import type { Item, Obstacle, Room, Scene } from "@/lib/scene/types";
import { framingDistance, furnitureParts, itemTransform, MM, type Part } from "@/lib/three/model";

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
};

export default function RoomView3D({ scene, selectedId, conflictIds, onSelect }: Props) {
  // Changing the key remounts the camera and controls at their starting pose.
  const [cameraKey, setCameraKey] = useState(0);
  const box = roomBounds(scene.room);
  const width = (box.maxX - box.minX) * MM;
  const depth = (box.maxY - box.minY) * MM;
  const height = scene.room.ceiling_height_mm * MM;
  const centre: [number, number, number] = [
    ((box.minX + box.maxX) / 2) * MM,
    height * 0.2,
    ((box.minY + box.maxY) / 2) * MM,
  ];
  const reach = Math.max(width, depth, 3);
  // Radius of the sphere around the floor plan and the lower walls, with a little air.
  const radius = Math.hypot(width, depth, height * 0.5) * 0.5;

  return (
    <WebGLBoundary>
      <div className="relative h-full w-full">
        <Canvas
          key={cameraKey}
          frameloop="demand"
          dpr={[1, 2]}
          camera={{ fov: FOV, near: 0.05, far: 1000 }}
          onPointerMissed={() => onSelect(null)}
          aria-label="3D view of the room. Drag to orbit, scroll to zoom."
          role="img"
        >
          <color attach="background" args={["#ece8de"]} />
          <hemisphereLight args={["#ffffff", "#b9b2a2", 1.9]} />
          <directionalLight position={[reach, reach * 2, reach * 0.6]} intensity={1.1} />
          <Controls target={centre} radius={radius} />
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
              selected={item.id === selectedId}
              conflicted={conflictIds.has(item.id)}
              onSelect={onSelect}
            />
          ))}
        </Canvas>
        <button
          type="button"
          className="btn absolute end-3 bottom-3"
          onClick={() => setCameraKey((key) => key + 1)}
        >
          Reset view
        </button>
      </div>
    </WebGLBoundary>
  );
}

const FOV = 40;
/** Starting direction from the room's centre: above and in front, slightly to the right. */
const VIEW_DIRECTION = new Vector3(0.32, 0.82, 0.78).normalize();

function Controls({ target, radius }: { target: [number, number, number]; radius: number }) {
  const camera = useThree((state) => state.camera);
  const canvas = useThree((state) => state.gl.domElement);
  const invalidate = useThree((state) => state.invalidate);
  const [x, y, z] = target;

  const get = useThree((state) => state.get);

  useEffect(() => {
    // Read the size once: resizing later must not undo the user's own orbit.
    const { width, height } = get().size;
    const aspect = width > 0 && height > 0 ? width / height : 1;
    const distance = framingDistance(radius, (camera as PerspectiveCamera).fov, aspect);
    camera.position.copy(VIEW_DIRECTION).multiplyScalar(distance).add(new Vector3(x, y, z));
    const controls = new OrbitControls(camera, canvas);
    controls.target.set(x, y, z);
    controls.maxPolarAngle = Math.PI / 2 - 0.04; // stay above the floor
    controls.minDistance = 1;
    controls.maxDistance = Math.max(150, distance * 2);
    const redraw = () => invalidate();
    controls.addEventListener("change", redraw);
    controls.update();
    invalidate();
    return () => {
      controls.removeEventListener("change", redraw);
      controls.dispose();
    };
  }, [camera, canvas, invalidate, get, radius, x, y, z]);

  return null;
}

/** Floor and walls. Walls face inward only, so the near ones vanish and you can see in. */
function RoomShell({ room }: { room: Room }) {
  const floor = useMemo(() => {
    const shape = new Shape();
    room.vertices.forEach((p, i) =>
      i === 0 ? shape.moveTo(p.x_mm * MM, p.y_mm * MM) : shape.lineTo(p.x_mm * MM, p.y_mm * MM),
    );
    return shape;
  }, [room.vertices]);
  const height = room.ceiling_height_mm * MM;

  return (
    <group>
      {/* Rotating +90° about X maps the shape's (x, y) onto the world's (x, z). */}
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, -0.001, 0]}>
        <shapeGeometry args={[floor]} />
        <meshStandardMaterial color="#d9cdb6" side={DoubleSide} />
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
        >
          <planeGeometry args={[wall.lengthMm * MM, height]} />
          <meshStandardMaterial color="#f7f4ec" />
        </mesh>
      ))}
    </group>
  );
}

/** Flat panels on the walls. They face inward, so they hide with their wall. */
function WallOpenings({ room, conflictIds }: { room: Room; conflictIds: Set<string> }) {
  const infos = wallInfos(room);
  return (
    <group>
      {room.openings.map((opening) => {
        const wall = infos[opening.wall_index]!;
        const [x, z] = onWall(wall, opening.offset_mm + opening.width_mm / 2, 4);
        const bottom = opening.kind === "window" ? opening.sill_height_mm : 0;
        const colour = conflictIds.has(opening.id)
          ? CONFLICT_COLOR
          : opening.kind === "window" ? WINDOW_COLOR : DOOR_COLOR;
        return (
          <mesh key={opening.id}
            position={[x * MM, (bottom + opening.height_mm / 2) * MM, z * MM]}
            rotation={[0, Math.atan2(wall.inward[0], wall.inward[1]), 0]}
            raycast={() => null}>
            <planeGeometry args={[opening.width_mm * MM, opening.height_mm * MM]} />
            <meshStandardMaterial color={colour} roughness={0.7} />
          </mesh>
        );
      })}
    </group>
  );
}

function FixedObstacle({ obstacle, conflicted }: { obstacle: Obstacle; conflicted: boolean }) {
  const { position, rotationY } = itemTransform(obstacle);
  const [part] = furnitureParts("other", obstacle.width_mm, obstacle.depth_mm, obstacle.height_mm);
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <Block part={part!} color={conflicted ? CONFLICT_COLOR : OBSTACLE_COLOR} edge={EDGE_COLOR}
        highlighted={false} />
    </group>
  );
}

function Furniture({
  item,
  selected,
  conflicted,
  onSelect,
}: {
  item: Item;
  selected: boolean;
  conflicted: boolean;
  onSelect: (id: string) => void;
}) {
  const parts = useMemo(
    () => furnitureParts(item.kind, item.width_mm, item.depth_mm, item.height_mm),
    [item.kind, item.width_mm, item.depth_mm, item.height_mm],
  );
  const { position, rotationY } = itemTransform(item);

  return (
    <group
      position={position}
      rotation={[0, rotationY, 0]}
      onClick={(event) => {
        event.stopPropagation();
        // A drag that ends on an item was an orbit, not a selection.
        if (event.delta <= 4) onSelect(item.id);
      }}
    >
      {parts.map((part, index) => (
        <Block
          key={index}
          part={part}
          color={conflicted ? CONFLICT_COLOR : ITEM_FILLS[item.kind]}
          edge={selected ? ACCENT_COLOR : EDGE_COLOR}
          highlighted={selected}
        />
      ))}
    </group>
  );
}

function Block({
  part,
  color,
  edge,
  highlighted,
}: {
  part: Part;
  color: string;
  edge: string;
  highlighted: boolean;
}) {
  const [w, h, d] = part.size;
  const edges = useMemo(() => {
    const box = new BoxGeometry(w, h, d);
    const result = new EdgesGeometry(box);
    box.dispose();
    return result;
  }, [w, h, d]);
  useEffect(() => () => edges.dispose(), [edges]);

  return (
    <group position={part.center}>
      <mesh>
        <boxGeometry args={part.size} />
        <meshStandardMaterial
          color={color}
          emissive={ACCENT_COLOR}
          emissiveIntensity={highlighted ? 0.22 : 0}
          roughness={0.85}
        />
      </mesh>
      <lineSegments geometry={edges} raycast={() => null}>
        <lineBasicMaterial color={edge} transparent opacity={highlighted ? 1 : 0.35} />
      </lineSegments>
    </group>
  );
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
