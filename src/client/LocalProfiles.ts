import { LocalProfile } from "@openfront/shared/LocalProfiles";
import { ClientEnv } from "./ClientEnv";

export const LOCAL_PROFILE_CHANGED = "local-profile-changed";

const ACTIVE_PROFILE_ID_KEY = "openfront_active_profile_id";
const PERSISTENT_ID_KEY = "player_persistent_id";
const USERNAME_KEY = "username";
const USERNAME_IS_GENERATED_KEY = "usernameIsGenerated";

export interface LocalProfileChangedDetail {
  profile: LocalProfile | null;
  profiles: LocalProfile[];
}

let cachedProfiles: LocalProfile[] = [];
let activeProfileId: string | null = null;
let initPromise: Promise<void> | null = null;

function safeLocalStorageGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeLocalStorageSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore storage errors (private browsing / sandboxed test).
  }
}

function safeLocalStorageRemove(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // Ignore storage errors.
  }
}

function syncBrowserIdentity(profile: LocalProfile | null): void {
  if (profile === null) return;
  safeLocalStorageSet(ACTIVE_PROFILE_ID_KEY, profile.id);
  safeLocalStorageSet(PERSISTENT_ID_KEY, profile.id);
  safeLocalStorageSet(USERNAME_KEY, profile.name);
  safeLocalStorageSet(USERNAME_IS_GENERATED_KEY, "false");
}

function emitChanged(): void {
  if (typeof document === "undefined") return;
  document.dispatchEvent(
    new CustomEvent<LocalProfileChangedDetail>(LOCAL_PROFILE_CHANGED, {
      detail: {
        profile: getActiveProfile(),
        profiles: [...cachedProfiles],
      },
    }),
  );
}

export function getCachedProfiles(): LocalProfile[] {
  return [...cachedProfiles];
}

export function getActiveProfile(): LocalProfile | null {
  activeProfileId ??= safeLocalStorageGet(ACTIVE_PROFILE_ID_KEY);
  if (!activeProfileId) return null;
  return cachedProfiles.find((p) => p.id === activeProfileId) ?? null;
}

export async function refreshLocalProfiles(): Promise<LocalProfile[]> {
  if (!ClientEnv.selfHostedMode()) return [];
  try {
    const res = await fetch("/api/profiles", {
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return cachedProfiles;
    const data = (await res.json()) as { profiles?: LocalProfile[] };
    cachedProfiles = Array.isArray(data.profiles) ? data.profiles : [];
    const savedId =
      activeProfileId ?? safeLocalStorageGet(ACTIVE_PROFILE_ID_KEY);
    if (savedId) {
      const found = cachedProfiles.find((p) => p.id === savedId) ?? null;
      if (found) {
        activeProfileId = found.id;
        syncBrowserIdentity(found);
      } else {
        activeProfileId = null;
        safeLocalStorageRemove(ACTIVE_PROFILE_ID_KEY);
      }
    }
    emitChanged();
  } catch (err) {
    console.warn("LocalProfiles: failed to fetch profiles", err);
  }
  return [...cachedProfiles];
}

export function initLocalProfiles(): Promise<void> {
  if (!ClientEnv.selfHostedMode()) return Promise.resolve();
  initPromise ??= refreshLocalProfiles()
    .then(() => undefined)
    .finally(() => {
      initPromise = null;
    });
  return initPromise;
}

export function selectLocalProfile(id: string): LocalProfile | null {
  const found = cachedProfiles.find((p) => p.id === id) ?? null;
  if (!found) return null;
  activeProfileId = found.id;
  syncBrowserIdentity(found);
  emitChanged();
  return found;
}

export async function createLocalProfile(
  name: string,
): Promise<
  { ok: true; profile: LocalProfile } | { ok: false; error: string }
> {
  try {
    const res = await fetch("/api/profiles", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ name }),
    });
    const body = (await res.json().catch(() => null)) as {
      profile?: LocalProfile;
      error?: string;
    } | null;
    if (!res.ok || !body?.profile) {
      return { ok: false, error: body?.error ?? "create_failed" };
    }
    const created = body.profile;
    cachedProfiles = [
      created,
      ...cachedProfiles.filter((p) => p.id !== created.id),
    ];
    activeProfileId = created.id;
    syncBrowserIdentity(created);
    emitChanged();
    return { ok: true, profile: created };
  } catch {
    return { ok: false, error: "network_error" };
  }
}

export async function renameActiveProfile(
  name: string,
): Promise<
  { ok: true; profile: LocalProfile } | { ok: false; error: string }
> {
  const current = getActiveProfile();
  if (!current) return { ok: false, error: "no_active_profile" };
  try {
    const res = await fetch(
      `/api/profiles/${encodeURIComponent(current.id)}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ name }),
      },
    );
    const body = (await res.json().catch(() => null)) as {
      profile?: LocalProfile;
      error?: string;
    } | null;
    if (!res.ok || !body?.profile) {
      return { ok: false, error: body?.error ?? "rename_failed" };
    }
    const updated = body.profile;
    cachedProfiles = cachedProfiles.map((p) =>
      p.id === updated.id ? updated : p,
    );
    syncBrowserIdentity(updated);
    emitChanged();
    return { ok: true, profile: updated };
  } catch {
    return { ok: false, error: "network_error" };
  }
}

export async function deleteLocalProfile(id: string): Promise<boolean> {
  try {
    const res = await fetch(`/api/profiles/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (!res.ok) return false;
    cachedProfiles = cachedProfiles.filter((p) => p.id !== id);
    if (activeProfileId === id) {
      activeProfileId = null;
      safeLocalStorageRemove(ACTIVE_PROFILE_ID_KEY);
    }
    emitChanged();
    return true;
  } catch {
    return false;
  }
}

export async function awardActiveProfileMatchXp(opts: {
  won: boolean;
  durationSec?: number;
}): Promise<void> {
  if (!ClientEnv.selfHostedMode()) return;
  const activeId =
    activeProfileId ?? safeLocalStorageGet(ACTIVE_PROFILE_ID_KEY);
  if (!activeId) return;
  try {
    const res = await fetch(
      `/api/profiles/${encodeURIComponent(activeId)}/xp`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(opts),
      },
    );
    if (!res.ok) return;
    const body = (await res.json()) as { profile?: LocalProfile };
    if (body?.profile) {
      const updated = body.profile;
      cachedProfiles = cachedProfiles.map((p) =>
        p.id === updated.id ? updated : p,
      );
      if (cachedProfiles.every((p) => p.id !== updated.id)) {
        cachedProfiles = [updated, ...cachedProfiles];
      }
      emitChanged();
    }
  } catch {
    // Ignore transient errors.
  }
}
