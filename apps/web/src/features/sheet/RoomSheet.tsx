"use client";

import { useMemo } from "react";

import { CheckIcon, ConflictIcon, CautionIcon, PendingIcon } from "@/components/icons";
import { StatusBadge } from "@/components/StatusBadge";
import { useCatalog } from "@/features/catalog/useCatalog";
import { Obstacles, Openings, points } from "@/features/studio/PlanFeatures";
import { planFill } from "@/features/studio/colors";
import { CHECK_LABELS, headline } from "@/features/studio/status";
import { familyOf, finishOf } from "@/lib/catalog";
import { footprint, roomBounds } from "@/lib/scene/footprint";
import { wallInfos } from "@/lib/scene/openings";
import type { Report, Scene } from "@/lib/scene/types";
import { wallLabel } from "@/lib/scene/wallLabel";
import { withUnit } from "@/lib/scene/units";
import { formatMoney, summarise } from "@/lib/money";
import { PlanSymbol } from "@/features/studio/PlanSymbol";

type Props = {
  name: string;
  revision: number;
  scene: Scene;
  report: Report;
  /** Shown under the title, e.g. who it is for or when it was shared. */
  note?: string;
};

/**
 * One room on one page: a dimensioned plan, the furniture list and what the fit
 * check found. Used for the shared read-only view and for printing.
 */
export function RoomSheet({ name, revision, scene, report, note }: Props) {
  const status = headline(report, "current");
  const unit = scene.display_unit;
  const conflictIds = useMemo(
    () =>
      new Set(report.issues.filter((i) => i.severity === "error").flatMap((i) => i.item_ids)),
    [report],
  );
  const { catalog } = useCatalog();
  const size = (mm: number) => withUnit(mm, unit);

  return (
    <article className="room-sheet space-y-6" aria-labelledby="sheet-title">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 id="sheet-title" className="display text-3xl">
            {name}
          </h1>
          <p className="mt-1 text-sm text-muted">
            Version {revision}
            {note ? `, ${note}` : ""}
          </p>
        </div>
        <StatusBadge tone={status.tone} testId="sheet-status">
          {status.text}
        </StatusBadge>
      </header>

      <figure className="surface p-4 print:border-0 print:p-0">
        <SheetPlan scene={scene} conflictIds={conflictIds} catalogFill={(item) => planFill(item, catalog)} />
        <figcaption className="mt-2 text-xs text-muted">
          Drawn to scale from the entered measurements. Numbers match the furniture list.
          Dashed outlines are sizes nobody has confirmed with a tape measure.
        </figcaption>
      </figure>

      <div className="grid gap-6 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] print:grid-cols-[3fr_2fr]">
        <section aria-labelledby="furniture-title">
          <h2 id="furniture-title" className="section-title mb-2">
            Furniture ({scene.items.length})
          </h2>
          {scene.items.length === 0 ? (
            <p className="text-sm text-muted">No furniture yet.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-start text-xs text-muted">
                  <th scope="col" className="py-1.5 pe-2 text-start font-medium">#</th>
                  <th scope="col" className="py-1.5 pe-2 text-start font-medium">Name</th>
                  <th scope="col" className="py-1.5 pe-2 text-start font-medium">
                    Width × depth × height
                  </th>
                  <th scope="col" className="py-1.5 text-start font-medium">Sizes</th>
                </tr>
              </thead>
              <tbody>
                {scene.items.map((item, index) => {
                  const family = familyOf(catalog, item.appearance);
                  const finish = finishOf(catalog, item.appearance);
                  return (
                    <tr key={item.id} className="border-b border-line/60 align-top"
                      data-testid="sheet-item">
                      <td className="py-1.5 pe-2 tabular-nums">{index + 1}</td>
                      <td className="py-1.5 pe-2">
                        {item.name}
                        {conflictIds.has(item.id) && (
                          <span className="ms-1.5 inline-flex items-center gap-0.5 text-xs text-conflict">
                            <ConflictIcon size={12} /> conflict
                          </span>
                        )}
                        {family && finish && (
                          <span className="block text-xs text-muted">
                            {family.name}, {finish.name.toLocaleLowerCase()}
                          </span>
                        )}
                      </td>
                      <td className="py-1.5 pe-2 whitespace-nowrap tabular-nums">
                        {size(item.width_mm)} × {size(item.depth_mm)} × {size(item.height_mm)}
                      </td>
                      <td className="py-1.5 text-xs">
                        {item.dimension_source === "user_confirmed" ? (
                          <span className="inline-flex items-center gap-1 text-valid">
                            <CheckIcon size={12} /> measured
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-caution">
                            <CautionIcon size={12} /> unconfirmed
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>

        <ShoppingList scene={scene} />

        <section aria-labelledby="fit-title" className="space-y-3 text-sm">
          <h2 id="fit-title" className="section-title">Fit check</h2>
          {report.issues.length === 0 ? (
            <p className="text-muted">No problems found by the checks below.</p>
          ) : (
            <ul className="space-y-1.5" data-testid="sheet-issues">
              {report.issues.map((issue, index) => (
                <li key={index} className="flex gap-1.5">
                  <span className={`mt-0.5 shrink-0 ${issue.severity === "error" ? "text-conflict" : "text-caution"}`}>
                    {issue.severity === "error" ? <ConflictIcon size={14} /> : <CautionIcon size={14} />}
                  </span>
                  <span>{issue.message}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="text-xs">
            <p className="font-semibold">Checked</p>
            <ul className="mt-1 space-y-0.5">
              {report.checks_performed.map((check) => (
                <li key={check} className="flex items-center gap-1.5">
                  <span className="text-valid"><CheckIcon size={12} /></span>
                  {CHECK_LABELS[check]}
                </li>
              ))}
            </ul>
            {report.checks_not_performed.length > 0 && (
              <>
                <p className="mt-2 font-semibold text-caution">Not checked</p>
                <ul className="mt-1 space-y-0.5 text-muted">
                  {report.checks_not_performed.map(({ check, reason }) => (
                    <li key={check} className="flex gap-1.5">
                      <span className="mt-px shrink-0"><PendingIcon size={12} /></span>
                      <span>{CHECK_LABELS[check]}: {reason}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <p className="mt-2 text-muted">
              A fit check doesn’t cover delivery, assembly, outlets, wall condition or building
              rules. Chairs are treated as movable.
            </p>
          </div>
        </section>
      </div>
    </article>
  );
}

/** The plan, sized to its box, with wall lengths and a 1 m scale bar. */
function SheetPlan({
  scene,
  conflictIds,
  catalogFill,
}: {
  scene: Scene;
  conflictIds: Set<string>;
  catalogFill: (item: Scene["items"][number]) => string;
}) {
  const box = roomBounds(scene.room);
  const span = Math.max(box.maxX - box.minX, box.maxY - box.minY);
  const pad = span * 0.12;
  const text = span / 32;
  const view = {
    x: box.minX - pad,
    y: box.minY - pad,
    w: box.maxX - box.minX + 2 * pad,
    h: box.maxY - box.minY + 2 * pad + text * 2.4,
  };
  const walls = wallInfos(scene.room);
  const outline = scene.room.vertices.map((v) => [v.x_mm, v.y_mm] as [number, number]);
  // Rugs first, so everything standing on them is drawn on top.
  const order = scene.items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => Number(b.item.kind === "rug") - Number(a.item.kind === "rug"));
  const scaleY = box.maxY + pad * 0.55 + text;

  return (
    <svg
      className="plan block h-auto w-full max-h-[70vh] print:max-h-[120mm]"
      viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
      role="img"
      aria-label={`Plan of the room, ${scene.items.length} pieces of furniture`}
      data-testid="sheet-plan"
    >
      <defs>
        <pattern id="sheet-hatch" width={text * 0.6} height={text * 0.6} patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)">
          <line x1={0} y1={0} x2={0} y2={text * 0.6} className="stroke-conflict" strokeWidth={1.5} />
        </pattern>
      </defs>
      <polygon points={points(outline)} className="fill-sheet stroke-ink" strokeWidth={2.5} />
      {walls.map((wall) => {
        const mid: [number, number] = [
          wall.near[0] + (wall.along[0] * wall.lengthMm) / 2,
          wall.near[1] + (wall.along[1] * wall.lengthMm) / 2,
        ];
        const out = pad * 0.45;
        const x = mid[0] - wall.inward[0] * out;
        const y = mid[1] - wall.inward[1] * out;
        // Along the wall, never upside down; shortened on short walls.
        let deg = (Math.atan2(wall.along[1], wall.along[0]) * 180) / Math.PI;
        if (deg > 90) deg -= 180;
        if (deg <= -90) deg += 180;
        return (
          <text key={wall.index} x={x} y={y} fontSize={text} textAnchor="middle"
            dominantBaseline="central" className="fill-muted"
            transform={Math.abs(deg) > 0.01 ? `rotate(${deg} ${x} ${y})` : undefined}>
            {wallLabel(wall.letter, wall.lengthMm, scene.display_unit, text / 12)}
          </text>
        );
      })}
      <Obstacles obstacles={scene.obstacles} conflictIds={conflictIds} px={text / 10.5}
        onShowRoom={() => undefined} />
      {order.map(({ item, index }) => {
        const corners = footprint(item);
        const conflicted = conflictIds.has(item.id);
        const r = text * 0.75;
        return (
          <g key={item.id}>
            <polygon points={points(corners)} fill={catalogFill(item)}
              className={conflicted ? "stroke-conflict" : "stroke-ink"}
              strokeWidth={conflicted ? 2 : 1.1}
              strokeDasharray={item.dimension_source === "unconfirmed" ? "5 3" : undefined} />
            <g transform={`translate(${item.x_mm} ${item.y_mm}) rotate(${item.rotation_deg})`}>
              <PlanSymbol kind={item.kind} width={item.width_mm} depth={item.depth_mm} line={0.9} />
            </g>
            {conflicted && <polygon points={points(corners)} fill="url(#sheet-hatch)" />}
            <circle cx={item.x_mm} cy={item.y_mm} r={r} className="fill-sheet stroke-ink"
              strokeWidth={1} />
            <text x={item.x_mm} y={item.y_mm} fontSize={text * 0.85} textAnchor="middle"
              dominantBaseline="central" className="fill-ink font-semibold">
              {index + 1}
            </text>
          </g>
        );
      })}
      <Openings room={scene.room} conflictIds={conflictIds} />
      <g aria-hidden="true">
        <line x1={box.minX} y1={scaleY} x2={box.minX + 1000} y2={scaleY} className="stroke-ink"
          strokeWidth={2} />
        {[0, 500, 1000].map((tick) => (
          <line key={tick} x1={box.minX + tick} y1={scaleY - text * 0.3} x2={box.minX + tick}
            y2={scaleY + text * 0.3} className="stroke-ink" strokeWidth={1.5} />
        ))}
        <text x={box.minX + 1000 + text * 0.5} y={scaleY} fontSize={text * 0.85}
          dominantBaseline="central" className="fill-muted">
          1 m
        </text>
      </g>
    </svg>
  );
}

/** What is still to buy, with prices and the budget, when any piece is marked. */
function ShoppingList({ scene }: { scene: Scene }) {
  const buying = scene.items.filter((item) => item.shopping?.to_buy);
  if (buying.length === 0) return null;
  const currency = scene.budget?.currency ?? "EUR";
  const summary = summarise(scene.items, scene.budget?.amount_cents);
  return (
    <section aria-labelledby="shopping-title" className="space-y-2 text-sm" data-testid="sheet-shopping">
      <h2 id="shopping-title" className="section-title">To buy</h2>
      <ul className="divide-y divide-line/60">
        {buying.map((item) => (
          <li key={item.id} className="flex justify-between gap-3 py-1.5">
            <span>
              {item.name}
              {item.dimension_source === "unconfirmed" && (
                <span className="ms-1.5 text-xs text-caution">check sizes first</span>
              )}
            </span>
            <span className="tabular-nums">
              {item.shopping?.price_cents == null ? "no price" : formatMoney(item.shopping.price_cents, currency)}
            </span>
          </li>
        ))}
      </ul>
      <p className="flex justify-between font-semibold tabular-nums">
        <span>Total{summary.unpriced ? ` (${summary.unpriced} without a price)` : ""}</span>
        <span>{formatMoney(summary.totalCents, currency)}</span>
      </p>
      {summary.overCents !== null && (
        <p className={`text-xs ${summary.overCents > 0 ? "text-conflict" : "text-muted"}`}>
          {summary.overCents > 0
            ? `${formatMoney(summary.overCents, currency)} over the budget of ${formatMoney(scene.budget!.amount_cents!, currency)}`
            : `${formatMoney(-summary.overCents, currency)} left of the budget`}
        </p>
      )}
    </section>
  );
}

