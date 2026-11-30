const STORAGE_KEY = "zhAuthenticatorUi";

export type AuthenticatorSort = "manual" | "name" | "issuer";
export type AuthenticatorGroup = "none" | "issuer" | "tag";

export type AuthenticatorUiState = {
  sort: AuthenticatorSort;
  group: AuthenticatorGroup;
  recentIds: string[];
  /** Group ids the person collapsed. Empty string is 未分组. Unused by the chip list. */
  collapsedGroupIds: string[];
  /**
   * Selected chip. `*` is 全部. `""` is 未分组. Anything else is a group id.
   * This device only.
   */
  selectedGroupId: string;
};

const DEFAULT_UI: AuthenticatorUiState = {
  sort: "manual",
  group: "none",
  recentIds: [],
  collapsedGroupIds: [],
  selectedGroupId: "*",
};

export function readAuthenticatorUi(
  storage: Pick<Storage, "getItem"> | null,
): AuthenticatorUiState {
  if (storage == null) {
    return { ...DEFAULT_UI, recentIds: [] };
  }
  try {
    const parsed = JSON.parse(storage.getItem(STORAGE_KEY) ?? "") as Partial<AuthenticatorUiState>;
    return {
      sort: parsed.sort === "name" || parsed.sort === "issuer" ? parsed.sort : "manual",
      group: parsed.group === "issuer" || parsed.group === "tag" ? parsed.group : "none",
      recentIds: Array.isArray(parsed.recentIds)
        ? parsed.recentIds.filter((id) => typeof id === "string").slice(0, 8)
        : [],
      collapsedGroupIds: Array.isArray(parsed.collapsedGroupIds)
        ? parsed.collapsedGroupIds.filter((id) => typeof id === "string").slice(0, 50)
        : [],
      selectedGroupId:
        typeof parsed.selectedGroupId === "string" ? parsed.selectedGroupId.slice(0, 64) : "*",
    };
  } catch {
    return { ...DEFAULT_UI, recentIds: [] };
  }
}

export function writeAuthenticatorUi(
  storage: Pick<Storage, "setItem"> | null,
  state: AuthenticatorUiState,
): void {
  storage?.setItem(STORAGE_KEY, JSON.stringify(state));
}

export function rememberRecentId(ids: string[], id: string, limit = 5): string[] {
  return [id, ...ids.filter((item) => item !== id)].slice(0, limit);
}
