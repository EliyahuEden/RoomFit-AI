"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useId, useRef, useState } from "react";

import { ArrowLeftIcon, ArrowRightIcon, CubeIcon, ImageIcon, UploadIcon } from "@/components/icons";
import { api, messageOf, type BuiltParams, type ModelGeneration } from "@/lib/api";
import type { LibraryItem } from "@/lib/library";
import { LIMITS, type DisplayUnit } from "@/lib/scene/types";
import { formatLength, parseLengthInRange } from "@/lib/scene/units";
import { stretched, type Extent } from "@/lib/three/fit";

const ModelPreview = dynamic(() => import("./ModelPreview"), {
  ssr: false,
  loading: () => <div className="h-56 rounded-xs border border-line bg-sheet" />,
});

const MAX_MODEL_BYTES = 20 * 1024 * 1024;

const SOURCE_LABELS = {
  upload: "Your uploaded model",
  built: "Built from your choices",
  generated: "Made from your photo",
} as const;

type Mode = "closed" | "choose" | "build" | "check";

/**
 * The piece's 3D look. Three ways to get one: upload a GLB you have, build one
 * from choices, or (when the paid service is on) make one from the photo. A
 * model only changes the look: before it is used, the user turns it to face
 * front and confirms the real sizes, which are what every check uses.
 */
export function ModelSection({
  piece,
  unit,
  onChanged,
}: {
  piece: LibraryItem;
  unit: DisplayUnit;
  onChanged: () => void;
}) {
  const model = piece.model;
  const [mode, setMode] = useState<Mode>("closed");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [generation, setGeneration] = useState<ModelGeneration | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (mode !== "choose" || generation) return;
    let active = true;
    api.modelGeneration().then((found) => {
      if (active) setGeneration(found);
    }, () => {});
    return () => {
      active = false;
    };
  }, [mode, generation]);

  const run = async (action: () => Promise<unknown>, next: Mode) => {
    setBusy(true);
    setProblem(null);
    try {
      await action();
      setMode(next);
      onChanged();
    } catch (error) {
      setProblem(messageOf(error));
    } finally {
      setBusy(false);
    }
  };

  const upload = (file: File | undefined) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".glb")) return setProblem("Choose a .glb file.");
    if (file.size > MAX_MODEL_BYTES) return setProblem("3D models must be under 20 MB.");
    void run(() => api.uploadLibraryModel(piece.id, file), "check");
  };

  const ready = model?.status === "ready";
  const label = model
    ? model.test_model
      ? "Test model (a plain box from the test service)"
      : SOURCE_LABELS[model.source]
    : "Drawn with its catalog model";

  return (
    <section className="mt-2 border-t border-line pt-2" aria-label={`3D model of ${piece.name}`}>
      <div className="flex items-baseline justify-between gap-2">
        <p className="flex min-w-0 items-center gap-1.5 text-xs">
          <CubeIcon size={13} className="shrink-0 text-muted" />
          <span className="min-w-0 truncate"><span className="font-semibold">3D: </span>
            <span className="text-muted">{label}</span></span>
        </p>
        {mode === "closed" && (
          <button type="button" className="shrink-0 text-xs text-accent underline underline-offset-2"
            onClick={() => setMode(model ? "check" : "choose")}>
            {!model ? "Give it a 3D model" : ready && !model.approved_at ? "Check and approve" : "Change"}
          </button>
        )}
      </div>

      {model?.status === "processing" && (
        <div className="mt-1.5 space-y-1">
          <div aria-hidden className="skeleton h-1.5 rounded-full" />
          <p className="text-xs text-muted" role="status">
            Making the 3D model. This usually takes a few minutes; you can keep working.
          </p>
        </div>
      )}
      {model?.status === "failed" && (
        <p className="mt-1 text-xs text-conflict" role="alert">
          {model.failure ?? "The 3D model couldn’t be made."} Nothing was put in its place.
        </p>
      )}
      {ready && !model.approved_at && mode === "closed" && (
        <p className="mt-1 text-xs text-caution">Not used in rooms until you approve it.</p>
      )}

      <input ref={input} type="file" accept=".glb,model/gltf-binary" hidden aria-label="3D model file (.glb)"
        onChange={(event) => {
          upload(event.target.files?.[0]);
          event.target.value = "";
        }} />

      {mode === "choose" && (
        <div className="mt-2 animate-rise space-y-1.5 rounded-md bg-wash/70 p-1.5" role="group"
          aria-label="Ways to give it a 3D model">
          <Method icon={<UploadIcon size={16} />} title="Upload a .glb file" disabled={busy}
            onClick={() => input.current?.click()}
            detail="A model you already have, for example from the maker’s website. One file, up to 20 MB." />
          <Method icon={<CubeIcon size={16} />} title="Build it from choices" disabled={busy}
            onClick={() => setMode("build")}
            detail="Drawers, doors or shelves, legs or a plinth, in colours from your photo." />
          <Generate piece={piece} generation={generation} busy={busy}
            onGenerate={() => void run(() => api.generateLibraryModel(piece.id), "closed")} />
          <button type="button" className="btn btn-quiet w-full justify-center" onClick={() => setMode("closed")}>Cancel</button>
        </div>
      )}

      {mode === "build" && (
        <Builder piece={piece} unit={unit} busy={busy}
          onCancel={() => setMode(model ? "check" : "choose")}
          onSave={(params) => void run(() => api.buildLibraryModel(piece.id, params), "check")} />
      )}

      {mode === "check" && model && (
        <Check piece={piece} unit={unit} busy={busy}
          onApprove={(approval) => void run(() => api.approveLibraryModel(piece.id, approval), "closed")}
          onReplace={() => setMode("choose")}
          onRemove={() => void run(() => api.deleteLibraryModel(piece.id), "closed")}
          onClose={() => setMode("closed")} />
      )}

      {problem && (
        <p role="alert" className="mt-1 text-xs text-conflict">
          {problem}
        </p>
      )}
    </section>
  );
}

function Generate({
  piece,
  generation,
  busy,
  onGenerate,
}: {
  piece: LibraryItem;
  generation: ModelGeneration | null;
  busy: boolean;
  onGenerate: () => void;
}) {
  if (!generation) return null;
  const hasPhoto = piece.photo?.status === "ready";
  const left = generation.allowed_per_month - generation.used_this_month;
  const reason = !generation.available
    ? generation.reason
    : !hasPhoto
      ? "Add a photo of the piece first."
      : left <= 0
        ? `You’ve made ${generation.allowed_per_month} this month, the most allowed.`
        : null;
  // Off says "Off", and the reason: never a button that looks ready to run.
  const tag = !generation.available ? "Off" : generation.test_models ? "Test service" : `${Math.max(0, left)} left`;
  return (
    <Method icon={<ImageIcon size={16} />} title="Make it from the photo" tag={tag}
      disabled={busy || reason !== null} onClick={onGenerate}
      detail={reason ?? (generation.test_models
        ? "Test service: it makes a plain box, labelled as a test, never a real model."
        : `Uses a paid 3D service; takes a few minutes. ${left} left this month.`)} />
  );
}

/** One way to get a model: an icon, what it does, and what it needs or costs. */
function Method({ icon, title, detail, tag, disabled, onClick }: {
  icon: React.ReactNode;
  title: string;
  detail: string;
  tag?: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  const id = useId();
  return (
    <button type="button" disabled={disabled} onClick={onClick} aria-describedby={id}
      className="group flex w-full cursor-pointer items-start gap-3 rounded-sm bg-sheet p-2.5 text-start shadow-[var(--shadow-raise)] transition-[box-shadow,scale] duration-150 hover:shadow-[var(--shadow-float)] active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-transparent disabled:shadow-none disabled:active:scale-100">
      <span aria-hidden className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-wash text-ink group-disabled:bg-sheet/70 group-disabled:text-muted">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-semibold group-disabled:text-muted">
          {title}
          {tag && (
            <span aria-hidden className="rounded-full bg-wash px-1.5 text-[10.5px] leading-4 font-semibold text-muted group-disabled:bg-sheet">
              {tag}
            </span>
          )}
        </span>
        <span id={id} className="mt-0.5 block text-[11px] leading-snug text-muted">{detail}</span>
      </span>
    </button>
  );
}

const TURNS = [0, 90, 180, 270] as const;
type Turn = (typeof TURNS)[number];

/** Turn the model to face front, confirm the real size, approve. */
function Check({
  piece,
  unit,
  busy,
  onApprove,
  onReplace,
  onRemove,
  onClose,
}: {
  piece: LibraryItem;
  unit: DisplayUnit;
  busy: boolean;
  onApprove: (approval: { front_deg: Turn; width_mm: number; depth_mm: number; height_mm: number }) => void;
  onReplace: () => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const model = piece.model!;
  const [front, setFront] = useState<Turn>(model.front_deg);
  const [sizes, setSizes] = useState({
    width: formatLength(piece.width_mm, unit),
    depth: formatLength(piece.depth_mm, unit),
    height: formatLength(piece.height_mm, unit),
  });
  const [error, setError] = useState<string | null>(null);
  const [extent, setExtent] = useState<Extent | null>(null);
  const onExtent = useCallback((found: Extent | null) => setExtent(found), []);
  const parsed = {
    width: parseLengthInRange(sizes.width, unit, LIMITS.footprint),
    depth: parseLengthInRange(sizes.depth, unit, LIMITS.footprint),
    height: parseLengthInRange(sizes.height, unit, piece.kind === "rug" ? LIMITS.rugHeight : LIMITS.height),
  };
  const mm = {
    width: parsed.width.ok ? parsed.width.mm : piece.width_mm,
    depth: parsed.depth.ok ? parsed.depth.mm : piece.depth_mm,
    height: parsed.height.ok ? parsed.height.mm : piece.height_mm,
  };
  const off = extent ? stretched(extent, mm.width, mm.depth, mm.height) : [];
  const ready = model.status === "ready";
  const glb = model.source !== "built";

  const approve = () => {
    for (const key of ["width", "depth", "height"] as const) {
      const result = parsed[key];
      if (!result.ok) return setError(`${key[0]!.toUpperCase()}${key.slice(1)}: ${result.reason}`);
    }
    setError(null);
    onApprove({ front_deg: glb ? front : 0, width_mm: mm.width, depth_mm: mm.depth, height_mm: mm.height });
  };

  return (
    <div className="mt-2 animate-rise space-y-2 rounded-md bg-sheet p-2.5 shadow-[var(--shadow-raise)]">
      {ready && (
        <ModelPreview
          source={glb ? { kind: "glb", assetId: model.id } : { kind: "built", params: model.params! }}
          frontDeg={glb ? front : 0} widthMm={mm.width} depthMm={mm.depth} heightMm={mm.height}
          label={`3D model of ${piece.name}, stretched to its measured size`} onExtent={glb ? onExtent : undefined} />
      )}
      {ready && glb && (
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs">Turn until its front faces the marked edge</span>
          <span className="flex gap-1">
            <button type="button" className="btn min-h-8 px-2"
              onClick={() => setFront(TURNS[(TURNS.indexOf(front) + 3) % 4]!)}>
              <ArrowLeftIcon size={14} label="Turn left" />
            </button>
            <button type="button" className="btn min-h-8 px-2"
              onClick={() => setFront(TURNS[(TURNS.indexOf(front) + 1) % 4]!)}>
              <ArrowRightIcon size={14} label="Turn right" />
            </button>
          </span>
        </div>
      )}
      {ready && (
        <>
          <p className="text-xs text-muted">
            Its real size. Every check uses these, never the model’s shape.
          </p>
          <div className="grid grid-cols-3 gap-1.5">
            {(["width", "depth", "height"] as const).map((key) => (
              <label key={key} className="block">
                <span className="label">{key[0]!.toUpperCase() + key.slice(1)} ({unit})</span>
                <input className="field" inputMode="decimal" autoComplete="off" value={sizes[key]}
                  onChange={(event) => setSizes({ ...sizes, [key]: event.target.value })} />
              </label>
            ))}
          </div>
          {off.length > 0 && (
            <p className="text-xs text-caution" role="status" data-testid="model-stretched">
              The model is {off.map((o) => `${o.factor > 1 ? "stretched" : "squashed"} in ${o.axis}`).join(" and ")}
              {" "}to fit these sizes. Check the measurements, or turn it if its front is wrong.
            </p>
          )}
        </>
      )}
      {error && <p role="alert" className="text-xs text-conflict">{error}</p>}
      <div className="grid grid-cols-2 gap-1.5">
        {ready && (
          <button type="button" className="btn btn-primary col-span-2" disabled={busy} onClick={approve}>
            {model.approved_at ? "Save" : "Approve and use in rooms"}
          </button>
        )}
        <button type="button" className="btn" disabled={busy} onClick={onReplace}>Replace</button>
        <button type="button" className="btn" disabled={busy} onClick={onRemove}>Remove model</button>
        <button type="button" className="btn col-span-2" onClick={onClose}>Close</button>
      </div>
    </div>
  );
}

const FRONTS = { drawers: "Drawers", doors: "Doors", open: "Open shelves" } as const;
const BASES = { legs: "Legs", plinth: "Plinth", none: "On the floor" } as const;
const HANDLES = { bar: "Bar", knob: "Knob", none: "None" } as const;

function Builder({
  piece,
  unit,
  busy,
  onCancel,
  onSave,
}: {
  piece: LibraryItem;
  unit: DisplayUnit;
  busy: boolean;
  onCancel: () => void;
  onSave: (params: BuiltParams) => void;
}) {
  const colours = piece.photo?.status === "ready" ? piece.photo.colours.map((c) => c.hex) : [];
  const [params, setParams] = useState<BuiltParams>(
    piece.model?.params ?? {
      fronts: "drawers",
      columns: piece.width_mm > 1000 ? 2 : 1,
      rows: 3,
      base: "legs",
      handle: "bar",
      body_color: piece.color ?? colours[0] ?? "#c9a57d",
      front_color: null,
      accent_color: piece.accent_color,
    },
  );
  const change = (next: Partial<BuiltParams>) => {
    const merged = { ...params, ...next };
    if (merged.fronts === "open") merged.handle = "none";
    setParams(merged);
  };

  return (
    <div className="mt-2 animate-rise space-y-2 rounded-md bg-sheet p-2.5 shadow-[var(--shadow-raise)]" role="group" aria-label="Build a 3D model">
      <ModelPreview source={{ kind: "built", params }} frontDeg={0} widthMm={piece.width_mm}
        depthMm={piece.depth_mm} heightMm={piece.height_mm}
        label={`Built model of ${piece.name}, ${formatLength(piece.width_mm, unit)} ${unit} wide`} />
      <Choice label="Front" value={params.fronts} options={FRONTS} onChange={(fronts) => change({ fronts })} />
      <div className="grid grid-cols-2 gap-1.5">
        <Count label="Columns" value={params.columns} max={4} onChange={(columns) => change({ columns })} />
        <Count label={params.fronts === "open" ? "Shelves" : "Rows"} value={params.rows} max={6}
          onChange={(rows) => change({ rows })} />
      </div>
      <Choice label="Stands on" value={params.base} options={BASES} onChange={(base) => change({ base })} />
      {params.fronts !== "open" && (
        <Choice label="Handles" value={params.handle} options={HANDLES} onChange={(handle) => change({ handle })} />
      )}
      <Colour label="Body" value={params.body_color} colours={colours} onChange={(hex) => change({ body_color: hex! })} />
      {params.fronts !== "open" && (
        <Colour label="Fronts" value={params.front_color} colours={colours} optional="Same as body"
          onChange={(hex) => change({ front_color: hex })} />
      )}
      <Colour label="Legs and handles" value={params.accent_color} colours={colours} optional="Automatic"
        onChange={(hex) => change({ accent_color: hex })} />
      <p className="text-[11px] text-muted">Labelled “Built from your choices”, never as made from the photo.</p>
      <div className="grid grid-cols-2 gap-1.5">
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => onSave(params)}>
          Use this model
        </button>
      </div>
    </div>
  );
}

function Choice<T extends string>({
  label, value, options, onChange,
}: {
  label: string;
  value: T;
  options: Record<T, string>;
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label}>
      <span className="label">{label}</span>
      <div className="inline-flex w-full rounded-xs bg-wash p-0.5">
        {(Object.keys(options) as T[]).map((key) => (
          <button key={key} type="button" className="segment min-h-7 flex-1 text-[11px]"
            aria-pressed={value === key} onClick={() => onChange(key)}>
            {options[key]}
          </button>
        ))}
      </div>
    </div>
  );
}

function Count({ label, value, max, onChange }: {
  label: string;
  value: number;
  max: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      <select className="field" value={value} onChange={(event) => onChange(Number(event.target.value))}>
        {Array.from({ length: max }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
      </select>
    </label>
  );
}

function Colour({
  label, value, colours, optional, onChange,
}: {
  label: string;
  value: string | null;
  colours: string[];
  optional?: string;
  onChange: (hex: string | null) => void;
}) {
  return (
    <div role="radiogroup" aria-label={`${label} colour`}>
      <span className="label">{label}</span>
      <div className="flex flex-wrap items-center gap-1.5">
        {colours.map((hex) => (
          <button key={hex} type="button" role="radio" aria-checked={value === hex} aria-label={hex} title={hex}
            onClick={() => onChange(hex)}
            className="size-5 cursor-pointer rounded-full border border-line ring-offset-2 ring-offset-sheet aria-checked:ring-2 aria-checked:ring-ink"
            style={{ background: hex }} />
        ))}
        <input type="color" aria-label={`Pick a ${label.toLowerCase()} colour`} value={value ?? "#c9a57d"}
          onChange={(event) => onChange(event.target.value)} className="size-6 cursor-pointer rounded-xs border border-line bg-paper" />
        {optional && (
          <button type="button" role="radio" aria-checked={value === null} onClick={() => onChange(null)}
            className="ms-1 cursor-pointer text-xs text-muted underline-offset-2 hover:text-ink aria-checked:font-semibold aria-checked:text-ink">
            {optional}
          </button>
        )}
      </div>
    </div>
  );
}
