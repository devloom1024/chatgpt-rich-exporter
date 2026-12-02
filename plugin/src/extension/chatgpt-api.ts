import type { PageResult } from "../core/contracts";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

let cachedAccessToken: string | undefined;

export function clearCachedAccessToken(): void {
  cachedAccessToken = undefined;
}

async function getAccessToken(fetchImpl: FetchLike, forceRefresh = false): Promise<string | undefined> {
  if (cachedAccessToken && !forceRefresh) return cachedAccessToken;
  try {
    const response = await fetchImpl("/api/auth/session", { credentials: "include" });
    if (!response.ok) return undefined;
    const data = await response.json() as { accessToken?: unknown };
    if (typeof data?.accessToken === "string" && data.accessToken) {
      cachedAccessToken = data.accessToken;
      return cachedAccessToken;
    }
  } catch {
    // Anonymous share sessions or network errors fall back gracefully.
  }
  return undefined;
}

export async function fetchConversationPayload(
  page: PageResult,
  fetchImpl: FetchLike = globalThis.fetch
): Promise<unknown | undefined> {
  if (typeof fetchImpl !== "function") return undefined;

  const endpoint = page.pageType === "conversation" && page.conversationId
    ? `/backend-api/conversation/${encodeURIComponent(page.conversationId)}`
    : page.pageType === "share" && page.shareId
      ? `/backend-api/share/${encodeURIComponent(page.shareId)}`
      : undefined;

  if (!endpoint) return undefined;

  const requestWithToken = async (token?: string) => {
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    return fetchImpl(endpoint, { credentials: "include", headers });
  };

  try {
    const token = await getAccessToken(fetchImpl);
    let response = await requestWithToken(token);

    if (response.status === 401 && token) {
      clearCachedAccessToken();
      const refreshedToken = await getAccessToken(fetchImpl, true);
      if (refreshedToken) response = await requestWithToken(refreshedToken);
    }

    if (!response.ok) return undefined;
    return await response.json();
  } catch {
    return undefined;
  }
}
