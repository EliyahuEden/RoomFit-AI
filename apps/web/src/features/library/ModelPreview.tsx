"use client";

import { Canvas, useThree } from "@react-three/fiber";
import { useCallback, useEffect, useMemo, useState } from "react";
import { NeutralToneMapping, PMREMGenerator, type Object3D } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

import type { BuiltParams } from "@/lib/api";
import { builtParts } from "@/lib/three/built";
import { fitted, loadModel, type Extent } from "@/lib/three/glb";
import { MM } from "@/lib/three/model";

type Props = {
  source: { kind: "glb"; assetId: string } | { kind: "built"; params: BuiltParams };
  frontDeg: number;
  widthMm: number;
  depthMm: number;
  heightMm: number;
  label: string;
  /** The model's own box once turned, before it is fitted (GLB only). */
  onExtent?: (extent: Extent | null) => void;
};

/**
 * A model alone, stretched into the piece's measured box, seen from the front
 * and a little to the right. A floor line marks the front edge, so the user can
 * see which way the model faces. Drag to look around.
 */
export default function ModelPreview({ source, frontDeg, widthMm, depthMm, heightMm, label, onExtent }: Props) {
  const [failed, setFailed] = useState(false);
  const onFailed = useCallback(() => setFailed(true), []);
  const size = Math.max(widthMm, depthMm, heightMm) * MM;
  return (
    <div className="relative h-56 overflow-hidden rounded-xs border border-line bg-sheet">
      <Canvas
        frameloop="demand"
        dpr={[1, 2]}
        gl={{ toneMapping: NeutralToneMapping, toneMappingExposure: 0.92, preserveDrawingBuffer: true }}
        camera={{ fov: 35, near: 0.01, far: 100, position: [size * 1.1, size * 0.9, size * 2.1] }}
        role="img"
        aria-label={label}
        data-testid="model-preview"
      >
        <Light />
        <Orbit target={[0, (heightMm * MM) / 2, 0]} />
        <directionalLight position={[2, 4, 3]} intensity={1.6} />
        {source.kind === "glb" ? (
          <Glb assetId={source.assetId} frontDeg={frontDeg} widthMm={widthMm} depthMm={depthMm}
            heightMm={heightMm} onExtent={onExtent} onFailed={onFailed} />
        ) : (
          <Built params={source.params} widthMm={widthMm} depthMm={depthMm} heightMm={heightMm} />
        )}
        <FrontEdge widthMm={widthMm} depthMm={depthMm} />
      </Canvas>
      <p className="pointer-events-none absolute start-2 bottom-1.5 text-[11px] text-muted">
        Front edge marked on the floor
      </p>
      {failed && (
        <p role="alert" className="absolute inset-x-2 top-2 text-xs text-conflict">
          The model couldn’t be loaded. Try again, or upload it again.
        </p>
      )}
    </div>
  );
}

function Light() {
  const gl = useThree((state) => state.gl);
  const get = useThree((state) => state.get);
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => {
    const pmrem = new PMREMGenerator(gl);
    const environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    const scene = get().scene;
    scene.environment = environment;
    scene.environmentIntensity = 0.5;
    invalidate();
    return () => {
      scene.environment = null;
      environment.dispose();
      pmrem.dispose();
    };
  }, [gl, get, invalidate]);
  return null;
}

function Orbit({ target }: { target: [number, number, number] }) {
  const get = useThree((state) => state.get);
  const canvas = useThree((state) => state.gl.domElement);
  const invalidate = useThree((state) => state.invalidate);
  const [x, y, z] = target;
  useEffect(() => {
    const controls = new OrbitControls(get().camera, canvas);
    controls.target.set(x, y, z);
    controls.maxPolarAngle = Math.PI / 2 - 0.05;
    const redraw = () => invalidate();
    controls.addEventListener("change", redraw);
    controls.update();
    invalidate();
    return () => {
      controls.removeEventListener("change", redraw);
      controls.dispose();
    };
  }, [get, canvas, invalidate, x, y, z]);
  return null;
}

function Glb({
  assetId, frontDeg, widthMm, depthMm, heightMm, onExtent, onFailed,
}: {
  assetId: string;
  frontDeg: number;
  widthMm: number;
  depthMm: number;
  heightMm: number;
  onExtent?: (extent: Extent | null) => void;
  onFailed: () => void;
}) {
  const invalidate = useThree((state) => state.invalidate);
  const [scene, setScene] = useState<{ id: string; model: Object3D } | null>(null);
  useEffect(() => {
    let active = true;
    loadModel(assetId).then(
      (model) => {
        // Keep the same object when nothing changed, so nothing downstream re-runs.
        if (active) setScene((now) => (now?.id === assetId && now.model === model ? now : { id: assetId, model }));
      },
      () => {
        if (active) onFailed();
      },
    );
    return () => {
      active = false;
    };
  }, [assetId, onFailed]);
  const placed = useMemo(
    () => (scene && scene.id === assetId ? fitted(scene.model, frontDeg, widthMm, depthMm, heightMm) : null),
    [scene, assetId, frontDeg, widthMm, depthMm, heightMm],
  );
  useEffect(() => {
    onExtent?.(placed?.extent ?? null);
    invalidate();
  }, [placed, onExtent, invalidate]);
  return placed ? <primitive object={placed.object} /> : null;
}

function Built({ params, widthMm, depthMm, heightMm }: {
  params: BuiltParams;
  widthMm: number;
  depthMm: number;
  heightMm: number;
}) {
  const parts = builtParts(params, widthMm, depthMm, heightMm);
  return (
    <group>
      {parts.map((part, index) => (
        <mesh key={index} position={part.center}
          rotation={part.form === "cylinder" && part.axis === "z" ? [Math.PI / 2, 0, 0] : [0, 0, 0]}>
          {part.form === "cylinder" ? (
            <cylinderGeometry args={[
              Math.min(part.size[0], part.axis === "z" ? part.size[1] : part.size[2]) / 2,
              Math.min(part.size[0], part.axis === "z" ? part.size[1] : part.size[2]) / 2,
              part.axis === "z" ? part.size[2] : part.size[1],
              20,
            ]} />
          ) : (
            <boxGeometry args={part.size} />
          )}
          <meshStandardMaterial color={part.color} roughness={0.6} />
        </mesh>
      ))}
    </group>
  );
}

/** A thin line on the floor along the measured box's front edge. */
function FrontEdge({ widthMm, depthMm }: { widthMm: number; depthMm: number }) {
  const w = widthMm * MM;
  const d = depthMm * MM;
  return (
    <group>
      <mesh position={[0, 0.001, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[w * 1.6, d * 1.6]} />
        <meshStandardMaterial color="#e8dccb" roughness={0.9} />
      </mesh>
      <mesh position={[0, 0.002, d / 2 + 0.03]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[w, 0.02]} />
        <meshStandardMaterial color="#292e2c" />
      </mesh>
    </group>
  );
}
