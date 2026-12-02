import { describe, expect, it } from "vitest";

import { filterCommands, type Command } from "./CommandPalette";

const command = (id: string, label: string, group: string): Command => ({ id, label, group, run: () => {} });
const all = [
  command("save", "Save", "Room"),
  command("view-3d", "3D view", "View"),
  command("push-left", "Push against the left wall", "Desk"),
];

describe("filterCommands", () => {
  it("matches every typed word, in any order, ignoring case", () => {
    expect(filterCommands(all, "WALL left").map((c) => c.id)).toEqual(["push-left"]);
    expect(filterCommands(all, "view").map((c) => c.id)).toEqual(["view-3d"]);
  });

  it("searches the group too, and shows everything for an empty query", () => {
    expect(filterCommands(all, "desk").map((c) => c.id)).toEqual(["push-left"]);
    expect(filterCommands(all, "  ")).toHaveLength(3);
  });
});
