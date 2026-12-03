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
      className="float flex shrink-0 items-center gap-1 overflow-x-auto p-1.5 lg:flex-col lg:overflow-visible">
      <Tool label="Select" short="Select" pressed={selecting} disabled={disabled}
        onClick={() => props.onPlace(null)}>
        <SelectIcon size={18} />
      </Tool>
      <Divider />
      <div role="group" aria-label="Edit" className="flex items-center gap-1 lg:flex-col">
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

/** A rail tool: icon over a short label on wide screens, icon alone on narrow ones. */
const RAIL_TOOL = "tool lg:h-[3.25rem] lg:w-14 lg:flex-col lg:gap-1";

function Divider() {
  return <span aria-hidden className="mx-1 h-6 w-px shrink-0 bg-line lg:mx-0 lg:my-1 lg:h-px lg:w-6" />;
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
      <span aria-hidden className="hidden text-[10.5px] leading-none font-medium lg:block">{short}</span>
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
      <span aria-hidden className="hidden text-[10.5px] leading-none font-medium lg:block">{short}</span>
    </button>
  );
}
