/**
 * 3D models for saved pieces: upload a GLB, or build one from choices. A model
 * is checked, turned to face front, sized by the user and only then used in
 * rooms. Making one from a photo is a paid service and is off here.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { expect, test, type Page } from "@playwright/test";

import { createRoom, planItem } from "./helpers";

const BOX = readFileSync(fileURLToPath(new URL("./fixtures/box.glb", import.meta.url)));

/** The box with `extra` bytes of padding in its binary chunk: a valid, larger file. */
function padded(extra: number): Buffer {
  const jsonLength = BOX.readUInt32LE(12);
  const binStart = 20 + jsonLength;
  const binLength = BOX.readUInt32LE(binStart);
  const bin = Buffer.concat([BOX.subarray(binStart + 8, binStart + 8 + binLength), Buffer.alloc(extra)]);
  const header = Buffer.alloc(8);
  header.writeUInt32LE(bin.length, 0);
  header.writeUInt32LE(0x004e4942, 4);
  const body = Buffer.concat([BOX.subarray(12, binStart), header, bin]);
  const start = Buffer.alloc(12);
  start.write("glTF", 0, "latin1");
  start.writeUInt32LE(2, 4);
  start.writeUInt32LE(12 + body.length, 8);
  return Buffer.concat([start, body]);
}

async function savePiece(page: Page, name: string) {
  const response = await page.request.post("/api/v1/library", {
    data: {
      name, family_id: "open-bookcase", finish_id: "white",
      width_mm: 1400, depth_mm: 450, height_mm: 800, dimension_source: "unconfirmed",
    },
    // Browsers send Origin on every change; the API refuses changes without it.
    headers: { origin: new URL(page.url()).origin },
  });
  expect(response.status(), await response.text()).toBe(201);
}

test("an uploaded model is checked, turned, sized and approved before use", async ({ page }) => {
  await createRoom(page, "E2E model room");
  await savePiece(page, "E2E model sideboard");
  await page.reload();
  await page.getByRole("button", { name: "My furniture" }).click();
  const piece = page.getByTestId("library-piece").filter({ hasText: "E2E model sideboard" });
  const section = piece.getByRole("region", { name: "3D model of E2E model sideboard" });
  await section.getByRole("button", { name: "Give it a 3D model" }).click();

  // Generation is a paid service, and it's off: it says so instead of pretending.
  await expect(section.getByRole("button", { name: "Make it from the photo" })).toBeDisabled();
  await expect(section).toContainText("uses a paid service, and it isn't turned on");

  // Not a model at all: refused with the reason, nothing kept.
  await section.getByLabel("3D model file (.glb)").setInputFiles({
    name: "chair.glb", mimeType: "model/gltf-binary", buffer: Buffer.from("not a model"),
  });
  await expect(section.getByRole("alert")).toContainText("isn't a GLB file");

  // A real one, larger than the proxy's 10 MB default, arrives whole.
  await section.getByLabel("3D model file (.glb)").setInputFiles({
    name: "sideboard.glb", mimeType: "model/gltf-binary", buffer: padded(11 * 1024 * 1024),
  });
  await expect(section.getByTestId("model-preview")).toBeVisible({ timeout: 15_000 });
  await expect(section).toContainText("Your uploaded model");
  // A 1 m cube can't become 140 x 45 x 80 cm without visible stretching.
  await expect(section.getByTestId("model-stretched")).toContainText("stretched in width");

  await section.getByRole("button", { name: "Turn right" }).click();
  await section.getByLabel("Depth (cm)").fill("48");
  await section.getByRole("button", { name: "Approve and use in rooms" }).click();
  await expect(section).not.toContainText("Not used in rooms");
  await expect(piece).toContainText("140×48×80 cm");
  await expect(piece).not.toContainText("Sizes not measured yet");

  const model = (await (await page.request.get("/api/v1/library")).json())
    .find((p: { name: string }) => p.name === "E2E model sideboard").model;
  expect(model.front_deg).toBe(90);
  expect(model.approved_at).toBeTruthy();

  // In the room it brings its model, and its confirmed size for every check.
  await piece.getByRole("button", { name: "Add to room" }).click();
  await expect(planItem(page, "E2E model sideboard")).toHaveCount(1);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved as version 2")).toBeVisible();
  const roomId = page.url().split("/studio/")[1]!;
  const room = await (await page.request.get(`/api/v1/projects/${roomId}`)).json();
  const item = room.scene.items.find((i: { name: string }) => i.name === "E2E model sideboard");
  expect(item.appearance.model).toEqual({ asset_id: model.id, kind: "glb", front_deg: 90, params: null });
  expect(item.depth_mm).toBe(480);

  // Only its owner can load the file.
  const file = await page.request.get(`/api/v1/models/${model.id}/file`);
  expect(file.status()).toBe(200);
  expect(file.headers()["content-type"]).toBe("model/gltf-binary");

  await piece.getByRole("button", { name: "Delete E2E model sideboard" }).click();
  await page.getByRole("button", { name: "Delete piece" }).click();
  await expect(piece).toHaveCount(0);
});

test("a model built from choices is labelled as built and drawn in 3D", async ({ page }) => {
  await createRoom(page, "E2E built model room");
  await savePiece(page, "E2E built chest");
  await page.reload();
  await page.getByRole("button", { name: "My furniture" }).click();
  const piece = page.getByTestId("library-piece").filter({ hasText: "E2E built chest" });
  const section = piece.getByRole("region", { name: "3D model of E2E built chest" });
  await section.getByRole("button", { name: "Give it a 3D model" }).click();
  await section.getByRole("button", { name: "Build it from choices" }).click();

  const builder = section.getByRole("group", { name: "Build a 3D model" });
  await expect(builder.getByTestId("model-preview")).toBeVisible();
  await builder.getByRole("group", { name: "Front" }).getByRole("button", { name: "Doors" }).click();
  await builder.getByLabel("Columns").selectOption("3");
  await builder.getByRole("group", { name: "Stands on" }).getByRole("button", { name: "Plinth" }).click();
  await builder.getByRole("button", { name: "Use this model" }).click();

  await expect(section).toContainText("Built from your choices");
  await section.getByRole("button", { name: "Approve and use in rooms" }).click();
  await expect(section.getByRole("button", { name: "Change" })).toBeVisible();

  const built = (await (await page.request.get("/api/v1/library")).json())
    .find((p: { name: string }) => p.name === "E2E built chest").model;
  expect(built.params).toMatchObject({ fronts: "doors", columns: 3, base: "plinth" });

  await piece.getByRole("button", { name: "Add to room" }).click();
  await expect(planItem(page, "E2E built chest")).toHaveCount(1);
  await page.getByRole("button", { name: "3D", exact: true }).click();
  await expect(page.getByRole("img", { name: /3D view of the room/ })).toBeVisible();

  await piece.getByRole("button", { name: "Delete E2E built chest" }).click();
  await page.getByRole("button", { name: "Delete piece" }).click();
});
