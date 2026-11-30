import { ConflictIcon, LockIcon } from "@/components/icons";
import type { Item } from "@/lib/scene/types";

type Props = {
  items: Item[];
  selectedId: string | null;
  conflictIds: Set<string>;
  onSelect: (id: string) => void;
};

/** Every item as a list: the keyboard and screen-reader route to selecting things. */
export function Inventory({ items, selectedId, conflictIds, onSelect }: Props) {
  if (!items.length) {
    return (
      <p className="text-sm text-muted">
        Nothing in this room yet. Add furniture from the panel on the left.
      </p>
    );
  }
  return (
    <section aria-labelledby="inventory-title">
      <h2 id="inventory-title" className="section-title mb-2">
        In this room ({items.length})
      </h2>
      <ul className="divide-y divide-line border-y border-line">
        {items.map((item) => (
          <li key={item.id}>
            <button type="button"
              className="flex w-full cursor-pointer items-center gap-2 px-1 py-2 text-start text-sm transition-colors duration-150 hover:bg-wash aria-pressed:bg-accent-wash"
              aria-pressed={item.id === selectedId}
              onClick={() => onSelect(item.id)}>
              <span className="min-w-0 flex-1 truncate">{item.name}</span>
              {item.locked && (
                <span className="text-muted" title="Kept as is in suggestions">
                  <LockIcon size={14} label="Locked" />
                </span>
              )}
              {conflictIds.has(item.id) && (
                <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-conflict">
                  <ConflictIcon size={14} /> conflict
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
