import type { components } from "./api-types";
import type { Catalog } from "./catalog";
import type { LibraryFields, LibraryItem } from "./library";
import type { ProjectDetail, ProjectSummary, Report, Scene } from "./scene/types";

export type ProjectCard = components["schemas"]["ProjectCard"];
export type RevisionSummary = components["schemas"]["RevisionSummary"];
export type RevisionDetail = components["schemas"]["RevisionDetail"];

export type Me = components["schemas"]["Me"];
export type FurnitureModel = components["schemas"]["AssetOut"];
export type BuiltParams = components["schemas"]["BuiltParams-Output"];
export type ModelGeneration = components["schemas"]["Generation"];
export type ModelApproval = components["schemas"]["Approval"];
type SignedOut = components["schemas"]["SignedOut"];
export type Change = components["schemas"]["Change"];
export type ProposalSummary = components["schemas"]["ProposalSummary"];
export type ProposalDetail = components["schemas"]["ProposalDetail"];
export type DecisionResult = components["schemas"]["DecisionResult"];
export type AssistantInfo = components["schemas"]["AssistantInfo"];
export type LayoutResponse = components["schemas"]["LayoutResponse"];
export type LayoutOption = components["schemas"]["LayoutOption"];
export type LayoutScores = components["schemas"]["LayoutScores"];
export type DesignScore = components["schemas"]["DesignScore"];
export type MoveOperation = LayoutOption["operations"][number];
export type AssistantRun = components["schemas"]["AssistantRun"];
export type Preferences = components["schemas"]["Preferences"];
export type AdminOverview = components["schemas"]["Overview"];
export type Member = components["schemas"]["Member"];
export type Invite = components["schemas"]["InviteSummary"];
export type CreatedInvite = components["schemas"]["CreatedInvite"];
export type InviteInfo = components["schemas"]["InviteInfo"];
export type RoomComment = components["schemas"]["Comment"];
export type MemberRole = Member["role"];
export type AdminError = components["schemas"]["ErrorRow"];
export type AdminRun = components["schemas"]["RunRow"];
export type Photo = components["schemas"]["PhotoSummary"];
export type PhotoType = "image/jpeg" | "image/png" | "image/webp";
export type Surface = components["schemas"]["SurfaceOut"];
export type NewSurface = components["schemas"]["NewSurface"];
export type SuggestionAvailability = components["schemas"]["SuggestionAvailability"];
export type RoomSuggestion = components["schemas"]["RoomSuggestion"];

const runPath = (projectId: string, runId?: string) =>
  `/v1/projects/${encodeURIComponent(projectId)}/assistant-runs` +
  (runId ? `/${encodeURIComponent(runId)}` : "");

const photoPath = (projectId: string, photoId?: string) =>
  `/v1/projects/${encodeURIComponent(projectId)}/photos` +
  (photoId ? `/${encodeURIComponent(photoId)}` : "");

const roomPath = (projectId: string, rest: string) =>
  `/v1/projects/${encodeURIComponent(projectId)}${rest}`;

const libraryPath = (itemId?: string) =>
  "/v1/library" + (itemId ? `/${encodeURIComponent(itemId)}` : "");

/** The private GLB of a saved piece's 3D model; only its owner can load it. */
export const modelFileUrl = (assetId: string) => `/api/v1/models/${encodeURIComponent(assetId)}/file`;

export const libraryPhotoUrl = (itemId: string, size: "full" | "thumbnail") =>
  `/api${libraryPath(itemId)}/photo/image?size=${size}`;

/** Served by the API after an ownership check; same origin, so the page's policy allows it. */
export const photoUrl = (projectId: string, photoId: string, size: "full" | "thumbnail") =>
  `/api${photoPath(projectId, photoId)}/image?size=${size}`;

/** A surface texture made from a room photo; anyone who can see the room can load it. */
export const surfaceUrl = (projectId: string, surfaceId: string) =>
  `/api${roomPath(projectId, `/surfaces/${encodeURIComponent(surfaceId)}`)}/image`;

const proposalPath = (projectId: string, proposalId?: string) =>
  `/v1/projects/${encodeURIComponent(projectId)}/proposals` +
  (proposalId ? `/${encodeURIComponent(proposalId)}` : "");

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const isSignedOut = (error: unknown) =>
  error instanceof ApiError && error.code === "not_signed_in";

/** A full page navigation: the server redirects to the sign-in provider. */
export const signInUrl = (returnTo: string) =>
  `/api/auth/login?return_to=${encodeURIComponent(returnTo)}`;

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    // The session cookie is HttpOnly and same-origin; scripts never handle it.
    response = await fetch(`/api${path}`, {
      cache: "no-store",
      ...init,
      headers: init.headers ?? (init.body ? { "content-type": "application/json" } : undefined),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError(0, "offline", "Can't reach the server. Check that it is running.");
  }
  if (response.status === 204) return undefined as T;
  if (response.ok) return (await response.json()) as T;

  const body = (await response.json().catch(() => null)) as {
    error?: { code?: string; message?: string };
  } | null;
  throw new ApiError(
    response.status,
    body?.error?.code ?? "server_error",
    body?.error?.message ?? "The server had a problem. Try again.",
  );
}

const json = (method: string, body: unknown, signal?: AbortSignal): RequestInit => ({
  method,
  body: JSON.stringify(body),
  signal,
});

export type ShareLink = components["schemas"]["ShareLinkSummary"];
export type CreatedShareLink = components["schemas"]["CreatedShareLink"];
export type SharedRoom = Omit<components["schemas"]["SharedRoom"], "scene"> & { scene: Scene };

export const api = {
  me: () => request<Me>("/auth/me"),
  preferences: () => request<Preferences>("/v1/account/preferences"),
  members: (projectId: string) => request<Member[]>(roomPath(projectId, "/members")),
  setMemberRole: (projectId: string, userId: string, role: MemberRole) =>
    request<void>(roomPath(projectId, `/members/${encodeURIComponent(userId)}`), json("PUT", { role })),
  removeMember: (projectId: string, userId: string) =>
    request<void>(roomPath(projectId, `/members/${encodeURIComponent(userId)}`), { method: "DELETE" }),
  leaveRoom: (projectId: string) =>
    request<void>(roomPath(projectId, "/membership"), { method: "DELETE" }),
  invites: (projectId: string) => request<Invite[]>(roomPath(projectId, "/invites")),
  createInvite: (projectId: string, role: MemberRole) =>
    request<CreatedInvite>(roomPath(projectId, "/invites"), json("POST", { role })),
  revokeInvite: (projectId: string, inviteId: string) =>
    request<void>(roomPath(projectId, `/invites/${encodeURIComponent(inviteId)}`), { method: "DELETE" }),
  invite: (token: string) => request<InviteInfo>(`/v1/invites/${encodeURIComponent(token)}`),
  acceptInvite: (token: string) =>
    request<{ project_id: string }>(`/v1/invites/${encodeURIComponent(token)}/accept`, { method: "POST" }),
  comments: (projectId: string) => request<RoomComment[]>(roomPath(projectId, "/comments")),
  addComment: (projectId: string, body: string) =>
    request<RoomComment>(roomPath(projectId, "/comments"), json("POST", { body })),
  resolveComment: (projectId: string, commentId: string, resolved: boolean) =>
    request<void>(roomPath(projectId, `/comments/${encodeURIComponent(commentId)}`), json("PUT", { resolved })),
  deleteComment: (projectId: string, commentId: string) =>
    request<void>(roomPath(projectId, `/comments/${encodeURIComponent(commentId)}`), { method: "DELETE" }),
  adminOverview: () => request<AdminOverview>("/v1/admin/overview"),
  adminErrors: () => request<AdminError[]>("/v1/admin/errors"),
  adminRuns: () => request<AdminRun[]>("/v1/admin/assistant-runs"),
  setPreferences: (preferences: Preferences) =>
    request<Preferences>("/v1/account/preferences", json("PUT", preferences)),
  signOut: () => request<SignedOut>("/auth/logout", { method: "POST" }),
  deleteAccount: () =>
    request<void>("/v1/account", json("DELETE", { confirm: "delete my account" })),
  catalog: () => request<Catalog>("/v1/catalog"),
  shareLinks: (projectId: string) =>
    request<ShareLink[]>(`/v1/projects/${encodeURIComponent(projectId)}/share-links`),
  createShareLink: (projectId: string, revision: number, days: 1 | 7 | 30) =>
    request<CreatedShareLink>(
      `/v1/projects/${encodeURIComponent(projectId)}/share-links`,
      json("POST", { revision, expires_in_days: days }),
    ),
  revokeShareLink: (projectId: string, linkId: string) =>
    request<void>(
      `/v1/projects/${encodeURIComponent(projectId)}/share-links/${encodeURIComponent(linkId)}`,
      { method: "DELETE" },
    ),
  sharedRoom: (token: string) => request<SharedRoom>(`/v1/shared/${encodeURIComponent(token)}`),
  favourites: () => request<{ family_ids: string[] }>("/v1/catalog/favourites"),
  setFavourite: (familyId: string, on: boolean) =>
    request<void>(`/v1/catalog/favourites/${encodeURIComponent(familyId)}`, {
      method: on ? "PUT" : "DELETE",
    }),
  projects: (archived = false) =>
    request<ProjectCard[]>(archived ? "/v1/projects?archived=true" : "/v1/projects"),
  setHome: (id: string, home: string | null) =>
    request<ProjectSummary>(`/v1/projects/${encodeURIComponent(id)}/home`, json("PUT", { home })),
  archiveProject: (id: string, archived: boolean) =>
    request<ProjectSummary>(
      `/v1/projects/${encodeURIComponent(id)}/${archived ? "archive" : "unarchive"}`,
      { method: "POST" },
    ),
  renameProject: (id: string, name: string) =>
    request<ProjectSummary>(`/v1/projects/${encodeURIComponent(id)}`, json("PATCH", { name })),
  deleteProject: (id: string) =>
    request<void>(`/v1/projects/${encodeURIComponent(id)}`, { method: "DELETE" }),
  duplicateProject: (id: string, name: string) =>
    request<ProjectDetail>(
      `/v1/projects/${encodeURIComponent(id)}/duplicate`,
      json("POST", { name }),
    ),
  revisions: (id: string) =>
    request<RevisionSummary[]>(`/v1/projects/${encodeURIComponent(id)}/revisions`),
  revision: (id: string, revision: number) =>
    request<RevisionDetail>(`/v1/projects/${encodeURIComponent(id)}/revisions/${revision}`),
  restoreRevision: (id: string, revision: number, expectedRevision: number) =>
    request<ProjectDetail>(
      `/v1/projects/${encodeURIComponent(id)}/revisions/${revision}/restore`,
      json("POST", { expected_revision: expectedRevision }),
    ),
  project: (id: string) => request<ProjectDetail>(`/v1/projects/${encodeURIComponent(id)}`),
  createProject: (name: string, scene: Scene) =>
    request<ProjectDetail>("/v1/projects", json("POST", { name, scene })),
  saveScene: (id: string, expectedRevision: number, scene: Scene) =>
    request<ProjectDetail>(
      `/v1/projects/${encodeURIComponent(id)}/scene`,
      json("PUT", { expected_revision: expectedRevision, scene }),
    ),
  proposals: (projectId: string) => request<ProposalSummary[]>(proposalPath(projectId)),
  createProposal: (
    projectId: string,
    baseRevision: number,
    title: string,
    operations: MoveOperation[],
  ) =>
    request<ProposalDetail>(
      proposalPath(projectId),
      json("POST", { base_revision: baseRevision, title, operations }),
    ),
  layouts: (projectId: string, baseRevision: number, seed: number) =>
    request<LayoutResponse>(
      `/v1/projects/${encodeURIComponent(projectId)}/layouts`,
      json("POST", { base_revision: baseRevision, seed }),
    ),
  proposal: (projectId: string, id: string) =>
    request<ProposalDetail>(proposalPath(projectId, id)),
  applyProposal: (
    projectId: string,
    id: string,
    expectedRevision: number,
    accept: boolean,
    acceptDisruptive = false,
  ) =>
    request<DecisionResult>(
      `${proposalPath(projectId, id)}/apply`,
      json("POST", {
        expected_revision: expectedRevision,
        accept_conflicts: accept,
        accept_disruptive: acceptDisruptive,
      }),
    ),
  rejectProposal: (projectId: string, id: string) =>
    request<DecisionResult>(`${proposalPath(projectId, id)}/reject`, { method: "POST" }),
  undoProposal: (projectId: string, id: string, expectedRevision: number) =>
    request<DecisionResult>(
      `${proposalPath(projectId, id)}/undo`,
      json("POST", { expected_revision: expectedRevision }),
    ),
  assistant: () => request<AssistantInfo>("/v1/assistant"),
  startAssistantRun: (projectId: string, baseRevision: number, text: string) =>
    request<AssistantRun>(
      runPath(projectId),
      json("POST", { base_revision: baseRevision, request: text }),
    ),
  assistantRun: (projectId: string, runId: string) =>
    request<AssistantRun>(runPath(projectId, runId)),
  cancelAssistantRun: (projectId: string, runId: string) =>
    request<AssistantRun>(`${runPath(projectId, runId)}/cancel`, { method: "POST" }),
  photos: (projectId: string) => request<Photo[]>(photoPath(projectId)),
  /** The file itself is the body, not a form. */
  uploadPhoto: (projectId: string, file: Blob, type: PhotoType) =>
    request<Photo>(photoPath(projectId), {
      method: "POST",
      body: file,
      headers: { "content-type": type },
    }),
  deletePhoto: (projectId: string, photoId: string) =>
    request<void>(photoPath(projectId, photoId), { method: "DELETE" }),
  setPhotoWalls: (projectId: string, photoId: string, walls: number[]) =>
    request<Photo>(`${photoPath(projectId, photoId)}/walls`, json("PUT", { walls })),
  surfaces: (projectId: string) => request<Surface[]>(roomPath(projectId, "/surfaces")),
  createSurface: (projectId: string, surface: NewSurface) =>
    request<Surface>(roomPath(projectId, "/surfaces"), json("POST", surface)),
  deleteSurface: (projectId: string, surfaceId: string) =>
    request<void>(roomPath(projectId, `/surfaces/${encodeURIComponent(surfaceId)}`), {
      method: "DELETE",
    }),
  roomSuggestions: () => request<SuggestionAvailability>("/v1/room-suggestions"),
  suggestRoom: (projectId: string, photoIds: string[]) =>
    request<RoomSuggestion>(roomPath(projectId, "/room-suggestion"), json("POST", { photo_ids: photoIds })),
  library: () => request<LibraryItem[]>(libraryPath()),
  createLibraryItem: (fields: LibraryFields) =>
    request<LibraryItem>(libraryPath(), json("POST", fields)),
  updateLibraryItem: (id: string, fields: LibraryFields) =>
    request<LibraryItem>(libraryPath(id), json("PUT", fields)),
  deleteLibraryItem: (id: string) => request<void>(libraryPath(id), { method: "DELETE" }),
  uploadLibraryPhoto: (id: string, file: Blob, type: PhotoType) =>
    request<Photo>(`${libraryPath(id)}/photo`, {
      method: "POST",
      body: file,
      headers: { "content-type": type },
    }),
  modelGeneration: () => request<ModelGeneration>("/v1/models/generation"),
  uploadLibraryModel: (id: string, file: Blob) =>
    request<FurnitureModel>(`${libraryPath(id)}/model/glb`, {
      method: "POST",
      body: file,
      headers: { "content-type": "model/gltf-binary" },
    }),
  buildLibraryModel: (id: string, params: BuiltParams) =>
    request<FurnitureModel>(`${libraryPath(id)}/model/built`, json("POST", params)),
  generateLibraryModel: (id: string) =>
    request<FurnitureModel>(`${libraryPath(id)}/model/generate`, { method: "POST" }),
  approveLibraryModel: (id: string, approval: ModelApproval) =>
    request<LibraryItem>(`${libraryPath(id)}/model/approval`, json("PUT", approval)),
  deleteLibraryModel: (id: string) =>
    request<void>(`${libraryPath(id)}/model`, { method: "DELETE" }),
  validate: (scene: Scene, signal: AbortSignal) =>
    request<Report>("/v1/validate", json("POST", scene, signal)),
};

export const messageOf = (error: unknown) =>
  error instanceof ApiError ? error.message : "Something went wrong. Try again.";
