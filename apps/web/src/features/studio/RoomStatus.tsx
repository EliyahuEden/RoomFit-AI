"use client";

import { useId, useState, type Dispatch } from "react";

import { CautionIcon, CheckIcon } from "@/components/icons";
import { scaleToWall, statusOf, STATUS_TEXT } from "@/lib/scene/calibrate";
import { walls } from "@/lib/scene/footprint";
import { wallLetter } from "@/lib/scene/openings";
import type { Action } from "@/lib/scene/store";
import type { Scene } from "@/lib/scene/types";
import { formatLength, parseLengthInRange, withUnit } from "@/lib/scene/units";

const WALL_RANGE = { min: 100, max: 100_000 };

/**
 * How the room's shape was obtained (estimated, scaled from one wall, or
 * measured), and the two steps that move it forward: scale the whole room
 * from one measured wall, then confirm that every wall is measured.
 */
export function RoomStatus({ scene, dispatch }: { scene: Scene; dispatch: Dispatch<Action> }) {
  const status = statusOf(scene.room);
  const text = STATUS_TEXT[status];
  const unit = scene.display_unit;
  const lengths = walls(scene.room).map((wall) => wall.lengthMm);
  const [wall, setWall] = useState(0);
  const [length, setLength] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const wallId = useId();
  const lengthId = useId();
  const chosen = Math.min(wall, lengths.length - 1);

  const scale = () => {
    setDone(null);
    const parsed = parseLengthInRange(length, unit, WALL_RANGE);
    if (!parsed.ok) {
      setProblem(parsed.reason);
      return;
    }
    const result = scaleToWall(scene, chosen, parsed.mm);
    if (result.problems.length > 0) {
      setProblem(result.problems.join(" "));
      return;
    }
    dispatch({ type: "replaceRoom", scene: result.scene });
    setProblem(null);
    setLength("");
    const outside = result.outside.length
      ? ` ${result.outside.join(", ")} now stand${result.outside.length === 1 ? "s" : ""} partly outside: move ${result.outside.length === 1 ? "it" : "them"} back in.`
      : "";
    setDone(`Scaled the room so wall ${wallLetter(chosen)} is ${withUnit(parsed.mm, unit)}. Undo puts it back.${outside}`);
  };

  return (
    <section id="room-status" aria-labelledby="room-status-title" data-testid="room-status" data-status={status}
      className={`space-y-3 rounded-sm p-3 text-sm ${status === "measured" ? "border border-line bg-sheet" : "bg-caution-wash"}`}>
      <h2 id="room-status-title" className={`flex items-center gap-2 font-semibold ${status === "measured" ? "text-ink" : "text-caution"}`}>
        <span className="shrink-0">{status === "measured" ? <CheckIcon size={14} /> : <CautionIcon size={14} />}</span>
        Room size: {text.label}
      </h2>
      <p className="text-xs text-ink">{text.detail}</p>

      {status !== "measured" && (
        <>
          <div className="space-y-1.5 border-t border-line/70 pt-3">
            <p className="text-xs font-semibold">Scale from one measured wall</p>
            <p className="text-xs text-muted">
              Measure any one wall with a tape. Everything else scales with it: walls, doors,
              windows and where furniture stands.
            </p>
            <div className="grid grid-cols-[5.5rem_1fr] gap-2">
              <div>
                <label htmlFor={wallId} className="label">Wall</label>
                <select id={wallId} className="field" value={chosen}
                  onChange={(event) => setWall(Number(event.target.value))}>
                  {lengths.map((mm, index) => (
                    <option key={index} value={index}>
                      {wallLetter(index)} · {formatLength(mm, unit)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor={lengthId} className="label">Measured length ({unit})</label>
                <input id={lengthId} className="field" inputMode="decimal" value={length}
                  placeholder={formatLength(lengths[chosen] ?? 0, unit)}
                  aria-invalid={problem ? true : undefined}
                  onChange={(event) => setLength(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      scale();
                    }
                  }} />
              </div>
            </div>
            <button type="button" className="btn w-full justify-center" onClick={scale}
              disabled={length.trim() === ""}>
              Scale the room
            </button>
            {problem && <p role="alert" className="text-xs text-conflict">{problem}</p>}
            {done && <p role="status" className="text-xs text-ink">{done}</p>}
          </div>
          <label className="flex items-start gap-2 border-t border-line/70 pt-3 text-xs">
            <input type="checkbox" className="mt-0.5 accent-(--color-accent)" checked={false}
              onChange={(event) => {
                if (event.target.checked) dispatch({ type: "setGeometryStatus", status: "measured" });
              }} />
            I’ve measured every wall and the ceiling, and the sizes below are right.
          </label>
        </>
      )}
      {status === "measured" && (
        <button type="button" className="text-xs text-muted underline underline-offset-2"
          onClick={() => dispatch({ type: "setGeometryStatus", status: "estimated" })}>
          Mark the sizes as estimated again
        </button>
      )}
    </section>
  );
}

/** The room's status in the toolbar; opens the room panel where it can be changed. */
export function RoomStatusBadge({ scene, onOpen }: { scene: Scene; onOpen: () => void }) {
  const status = statusOf(scene.room);
  // A measured room is the expected case: the header only speaks up when the sizes are less sure.
  if (status === "measured") return null;
  return (
    <button type="button" onClick={onOpen} data-testid="room-status-badge" data-status={status}
      title={STATUS_TEXT[status].detail}
      className="inline-flex min-h-8 items-center gap-1.5 rounded-full bg-caution-wash px-2.5 text-xs font-medium text-caution">
      <CautionIcon size={12} />
      <span className="max-sm:sr-only">Room: </span>{STATUS_TEXT[status].label}
    </button>
  );
}
