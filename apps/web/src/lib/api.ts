import type { components } from "./api-types";
import type { ProjectDetail, ProjectSummary, Report, Scene, Template } from "./scene/types";

export type Me = components["schemas"]["Me"];
type SignedOut = components["schemas"]["SignedOut"];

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
      headers: init.body ? { "content-type": "application/json" } : undefined,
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

export const api = {
  me: () => request<Me>("/auth/me"),
  signOut: () => request<SignedOut>("/auth/logout", { method: "POST" }),
  deleteAccount: () =>
    request<void>("/v1/account", json("DELETE", { confirm: "delete my account" })),
  templates: () => request<Template[]>("/v1/furniture-templates"),
  projects: () => request<ProjectSummary[]>("/v1/projects"),
  project: (id: string) => request<ProjectDetail>(`/v1/projects/${encodeURIComponent(id)}`),
  createProject: (name: string, scene: Scene) =>
    request<ProjectDetail>("/v1/projects", json("POST", { name, scene })),
  saveScene: (id: string, expectedRevision: number, scene: Scene) =>
    request<ProjectDetail>(
      `/v1/projects/${encodeURIComponent(id)}/scene`,
      json("PUT", { expected_revision: expectedRevision, scene }),
    ),
  validate: (scene: Scene, signal: AbortSignal) =>
    request<Report>("/v1/validate", json("POST", scene, signal)),
};

export const messageOf = (error: unknown) =>
  error instanceof ApiError ? error.message : "Something went wrong. Try again.";
