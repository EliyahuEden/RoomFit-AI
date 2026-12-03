import type { NewItem } from "../studio/Library";

/** The drag data type, so the plan only reacts to furniture dragged from the studio's own lists. */
export const FURNITURE_DRAG_TYPE = "application/x-roomfit-furniture";

/**
 * The piece being dragged. Browsers hide drag data until the drop, but the plan
 * needs the piece's size while hovering, to show where it would stand.
 */
export const draggedFurniture: { current: NewItem | null } = { current: null };

/** Start dragging a piece: call from a draggable element's dragstart. */
export function startFurnitureDrag(event: React.DragEvent, item: NewItem) {
  draggedFurniture.current = item;
  event.dataTransfer.setData(FURNITURE_DRAG_TYPE, item.name);
  event.dataTransfer.effectAllowed = "copy";
}

export function endFurnitureDrag() {
  draggedFurniture.current = null;
}
