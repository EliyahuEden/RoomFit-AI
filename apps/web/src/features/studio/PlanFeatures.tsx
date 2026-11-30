/** Doors, windows, obstacles and access zones on the floor plan. */
import type { Ghost } from "@/features/proposals/describe";
import { zonesOf } from "@/lib/scene/access";
import { footprint, type Corner } from "@/lib/scene/footprint";
import { doorGeometry, onWall, wallInfos, type WallInfo } from "@/lib/scene/openings";
import type { Door, Item, Obstacle, Opening, Room } from "@/lib/scene/types";

import { OBSTACLE_COLOR } from "./colors";

export const points = (corners: Corner[]) => corners.map(([x, y]) => `${x},${y}`).join(" ");

const ARC_POINTS = 18;

export function Openings({ room, conflictIds }: { room: Room; conflictIds: Set<string> }) {
  const walls = wallInfos(room);
  return (
    <g className="pointer-events-none">
      {room.openings.map((opening) => (
        <OpeningSymbol key={opening.id} opening={opening} wall={walls[opening.wall_index]!}
          conflicted={conflictIds.has(opening.id)} />
      ))}
    </g>
  );
}

function OpeningSymbol({
  opening,
  wall,
  conflicted,
}: {
  opening: Opening;
  wall: WallInfo;
  conflicted: boolean;
}) {
  const start = onWall(wall, opening.offset_mm);
  const end = onWall(wall, opening.offset_mm + opening.width_mm);
  const line = (a: Corner, b: Corner, className: string, width: number, dash?: string) => (
    <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} className={className} strokeWidth={width}
      strokeDasharray={dash} />
  );
  const stroke = conflicted ? "stroke-conflict" : "stroke-ink";

  return (
    <g data-testid={`plan-${opening.kind}`} data-name={opening.name} data-conflict={conflicted}>
      <title>{opening.name}</title>
      {/* Break the wall line where the opening is. */}
      {line(start, end, "stroke-sheet", 6)}
      {opening.kind === "window" ? (
        <>
          {line(start, end, "stroke-accent", 7)}
          {line(start, end, "stroke-sheet", 2.5)}
        </>
      ) : (
        <DoorSymbol door={opening} wall={wall} stroke={stroke} line={line} />
      )}
    </g>
  );
}

function DoorSymbol({
  door,
  wall,
  stroke,
  line,
}: {
  door: Door;
  wall: WallInfo;
  stroke: string;
  line: (a: Corner, b: Corner, className: string, width: number, dash?: string) => React.ReactNode;
}) {
  const from = door.offset_mm;
  const to = door.offset_mm + door.width_mm;
  if (door.door_type === "open") {
    return <>{line(onWall(wall, from), onWall(wall, to), stroke, 1.5, "3 5")}</>;
  }
  if (door.door_type === "sliding") {
    const shift = door.hinge === "near" ? -door.width_mm : door.width_mm;
    const depth = door.track_depth_mm;
    return (
      <>
        {line(onWall(wall, from, depth), onWall(wall, to, depth), stroke, 3)}
        {depth > 0 &&
          line(onWall(wall, from + shift, depth), onWall(wall, to + shift, depth), stroke, 1.25,
            "5 4")}
      </>
    );
  }
  const { hinge, tip } = doorGeometry(wall, door);
  const arc = Array.from({ length: ARC_POINTS + 1 }, (_, i) =>
    tip((door.open_angle_deg * i) / ARC_POINTS),
  );
  return (
    <>
      <polyline points={points(arc)} className={`fill-none ${stroke}`} strokeWidth={1.25}
        strokeDasharray="5 4" vectorEffect="non-scaling-stroke" />
      {line(hinge, tip(door.open_angle_deg), stroke, 2.5)}
    </>
  );
}

export function Obstacles({
  obstacles,
  conflictIds,
  px,
  onShowRoom,
}: {
  obstacles: Obstacle[];
  conflictIds: Set<string>;
  px: number;
  onShowRoom: () => void;
}) {
  return (
    <>
      {obstacles.map((obstacle) => {
        const conflicted = conflictIds.has(obstacle.id);
        const fits = obstacle.width_mm / px > obstacle.name.length * 6.5;
        return (
          <g key={obstacle.id} data-testid="plan-obstacle" data-name={obstacle.name}
            data-conflict={conflicted} className="cursor-pointer"
            onPointerDown={(event) => {
              event.stopPropagation();
              onShowRoom();
            }}>
            <title>{obstacle.name} (fixed). Edit it on the Room tab.</title>
            <polygon points={points(footprint(obstacle))} fill={OBSTACLE_COLOR}
              fillOpacity={0.75} className={conflicted ? "stroke-conflict" : "stroke-ink"}
              strokeWidth={conflicted ? 2.5 : 1.25} />
            {fits && (
              <text x={obstacle.x_mm} y={obstacle.y_mm} fontSize={px * 10.5}
                textAnchor="middle" dominantBaseline="central"
                className="pointer-events-none fill-ink font-medium">
                {obstacle.name}
              </text>
            )}
          </g>
        );
      })}
    </>
  );
}

/** Old outlines, drawn above the furniture so they stay visible, with the way each went. */
export function Ghosts({ ghosts, px }: { ghosts: Ghost[]; px: number }) {
  return (
    <g className="pointer-events-none">
      {ghosts.map(({ before, after }) => (
        <g key={before.id} data-testid="ghost">
          <polygon points={points(footprint(before))} className="fill-none stroke-accent"
            strokeWidth={1.75} strokeDasharray="7 5" />
          {after && (before.x_mm !== after.x_mm || before.y_mm !== after.y_mm) && (
            <>
              <line x1={before.x_mm} y1={before.y_mm} x2={after.x_mm} y2={after.y_mm}
                className="stroke-accent" strokeWidth={1.75} />
              <circle cx={after.x_mm} cy={after.y_mm} r={px * 4} className="fill-accent" />
            </>
          )}
        </g>
      ))}
    </g>
  );
}

/** The space the selected item asks for. Drawn as a request, not as a result. */
export function AccessZones({ item }: { item: Item }) {
  return (
    <g className="pointer-events-none">
      {item.access.flatMap((requirement, index) =>
        zonesOf(item, requirement).map(({ face, corners }) => (
          <polygon key={`${index}-${face}`} data-testid="access-zone" points={points(corners)}
            className="fill-accent/8 stroke-accent" strokeWidth={1} strokeDasharray="2 4" />
        )),
      )}
    </g>
  );
}
