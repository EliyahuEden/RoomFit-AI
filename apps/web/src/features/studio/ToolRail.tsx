"use client";

import type { ReactNode } from "react";

import {
  ArrangeIcon,
  DoorIcon,
  RoomIcon,
  SelectIcon,
  SofaIcon,
  WallsIcon,
  WindowIcon,
} from "@/components/icons";
import type { OpeningTemplate } from "@/lib/scene/manipulate";

import { draggedTemplate, OPENING_DRAG_TYPE } from "./OpeningPalette";

export type LeftPanel = "furniture" | "room";

type Props = {
  panel: LeftPanel | null;
  onPanel: (panel: LeftPanel) => void;
  placing: OpeningTemplate | null;
  onPlace: (template: OpeningTemplate | null) => void;
  wallEditing: boolean;
  onEditWalls: () => void;
  arranging: boolean;
  onArrange: () => void;
  /** Editing is paused (a preview is shown, or the room is full of openings). */
  disabled: boolean;
  openingsFull: boolean;
};

/**
 * The studio's tools, icon first. Furniture and Room open their drawer; door and
 * window wait for a click on a wall (or can be dragged onto one); Walls opens the
 * room builder; Arrange opens suggestions and layout options.
 */
export function ToolRail(props: Props) {
  const { panel, placing, disabled } = props;
  const selecting = !placing && !props.wallEditing;
  return (
    <nav aria-label="Tools"
      className="float flex shrink-0 items-center gap-1 p-1.5 max-lg:overflow-x-clip lg:flex-col">
      <Tool label="Select" short="Select" pressed={selecting} disabled={disabled}
        onClick={() => props.onPlace(null)}>
        <SelectIcon size={18} />
      </Tool>
      <Divider />
      <div role="group" aria-label="Edit" className="flex min-w-0 flex-[2.2] items-center gap-1 lg:flex-none lg:flex-col">
        <Tool label="Furniture" short="Furniture" pressed={panel === "furniture"} onClick={() => props.onPanel("furniture")}>
          <SofaIcon size={18} />
        </Tool>
        <Tool label="Room" short="Room" pressed={panel === "room"} onClick={() => props.onPanel("room")}>
          <RoomIcon size={18} />
        </Tool>
      </div>
      <Divider />
      <OpeningTool template="door" label="Add a door" short="Door" placing={placing} onPlace={props.onPlace}
        disabled={disabled || props.openingsFull}>
        <DoorIcon size={18} />
      </OpeningTool>
      <OpeningTool template="window" label="Add a window" short="Window" placing={placing} onPlace={props.onPlace}
        disabled={disabled || props.openingsFull}>
        <WindowIcon size={18} />
      </OpeningTool>
      <Tool label="Edit walls" short="Walls" pressed={props.wallEditing} disabled={disabled} onClick={props.onEditWalls}>
        <WallsIcon size={18} />
      </Tool>
      <Divider />
      <Tool label="Arrange" short="Arrange" tip="Arrange: layouts and suggestions" pressed={props.arranging}
        onClick={props.onArrange}>
        <ArrangeIcon size={18} />
      </Tool>
    </nav>
  );
}

/**
 * A rail tool: icon over its short word at every width. On narrow screens the
 * tools share the row equally, so all seven stay named without scrolling.
 */
const RAIL_TOOL = "tool h-[3.25rem] w-auto min-w-0 flex-1 flex-col gap-1 px-0.5 lg:w-14 lg:flex-none";
// Never cut: on the narrowest phones a long word may use a pixel of the gap beside it.
const RAIL_WORD = "whitespace-nowrap text-[10.5px] leading-none font-medium max-sm:text-[10px] max-sm:tracking-[-0.01em]";

function Divider() {
  return <span aria-hidden className="mx-0.5 h-6 w-px shrink-0 bg-line max-sm:hidden lg:mx-0 lg:my-1 lg:h-px lg:w-6" />;
}

function Tool({ label, short, tip, pressed, disabled, onClick, children }: {
  label: string;
  short: string;
  tip?: string;
  pressed: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button type="button" className={RAIL_TOOL} aria-label={label} aria-pressed={pressed} disabled={disabled}
      // Wide screens print the label under the icon: a tooltip saying it again only covers the drawer.
      data-tip={tip ?? label} data-tip-narrow={tip ? undefined : ""} onClick={onClick}>
      {children}
      <span aria-hidden className={RAIL_WORD}>{short}</span>
    </button>
  );
}

/** Click, then click a wall; or drag straight onto a wall of the plan. */
function OpeningTool({ template, label, short, placing, onPlace, disabled, children }: {
  template: OpeningTemplate;
  label: string;
  short: string;
  placing: OpeningTemplate | null;
  onPlace: (template: OpeningTemplate | null) => void;
  disabled: boolean;
  children: ReactNode;
}) {
  const pressed = placing === template;
  return (
    <button type="button" className={RAIL_TOOL} aria-label={label} aria-pressed={pressed} disabled={disabled}
      data-tip={pressed ? "Click a wall to place it, or Esc" : `${label}: click, then a wall, or drag it there`}
      draggable={!disabled}
      onClick={() => onPlace(pressed ? null : template)}
      onDragStart={(event) => {
        draggedTemplate.current = template;
        event.dataTransfer.setData(OPENING_DRAG_TYPE, template);
        event.dataTransfer.effectAllowed = "copy";
      }}
      onDragEnd={() => {
        draggedTemplate.current = null;
      }}>
      {children}
      <span aria-hidden className={RAIL_WORD}>{short}</span>
    </button>
  );
}
