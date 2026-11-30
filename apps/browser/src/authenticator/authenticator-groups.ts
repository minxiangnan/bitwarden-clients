import { formatTotpOrder } from "@bitwarden/common/vault/utils/totp-order-field";

import { AuthenticatorEntryView } from "./authenticator.models";
import { placementAfterMove, secretKey, TOTP_ORDER_STEP } from "./totp-order";

/**
 * Shared with Android. The authenticator API has no group column, so a group
 * id lives in the notes trailer and the catalog lives on one hidden entry.
 * See docs/zh-authenticator-groups.md.
 */
export const GROUP_CATALOG_KEY = "zh.totp.catalog";
export const GROUP_CATALOG_VALUE = "groups";
export const GROUP_FIELD = "zh.totp.group";
export const GROUP_LIST_KEY = "groups";

/** Placeholder encrypted as the catalog row. It is not a TOTP and is never listed. */
export const GROUP_CATALOG_SECRET = "ZHGROUPCATALOG";
export const GROUP_CATALOG_NAME = "分组目录";

/** Shown for entries with no group, an empty id, or an id the catalog does not know. */
export const UNGROUPED_TITLE = "未分组";

export const GROUP_NAME_MAX = 40;

export type AuthenticatorGroupRecord = {
  id: string;
  name: string;
  order: number;
  /** Unknown keys on the group object. Round-tripped, never shown. */
  extras: Record<string, unknown>;
};

const GROUP_OWN_KEYS = new Set(["id", "name", "order"]);

export function isGroupCatalog(entry: {
  notesExtras?: Record<string, unknown> | null;
  undecryptable?: boolean;
}): boolean {
  return (
    entry.undecryptable !== true && entry.notesExtras?.[GROUP_CATALOG_KEY] === GROUP_CATALOG_VALUE
  );
}

export function readGroupCatalog(entries: readonly AuthenticatorEntryView[]): {
  catalog: AuthenticatorEntryView | null;
  groups: AuthenticatorGroupRecord[];
} {
  const catalogs = entries.filter((entry) => isGroupCatalog(entry));
  catalogs.sort((left, right) => {
    if (left.revisionDate !== right.revisionDate) {
      return left.revisionDate < right.revisionDate ? 1 : -1;
    }
    return left.id < right.id ? -1 : 1;
  });
  const catalog = catalogs[0] ?? null;
  return {
    catalog,
    groups: catalog ? parseGroupRecords(catalog.notesExtras?.[GROUP_LIST_KEY]) : [],
  };
}

/**
 * Group id to store, or null when the entry is 未分组.
 * An id that is not in `groups` is 未分组.
 */
export function groupIdOf(
  entry: { notesExtras?: Record<string, unknown> | null },
  groups: readonly { id: string }[],
): string | null {
  const raw = entry.notesExtras?.[GROUP_FIELD];
  if (typeof raw !== "string") {
    return null;
  }
  const id = raw.trim();
  if (!id) {
    return null;
  }
  return groups.some((group) => group.id === id) ? id : null;
}

export function notesExtrasWithGroup(
  extras: Record<string, unknown> | null | undefined,
  groupId: string | null,
): Record<string, unknown> {
  const next: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(extras ?? {})) {
    if (key === "__proto__" || key === "constructor" || key === GROUP_FIELD) {
      continue;
    }
    next[key] = value;
  }
  if (groupId) {
    next[GROUP_FIELD] = groupId;
  }
  return next;
}

/** Catalog trailer. Unknown keys on the previous trailer stay. Group objects keep their extras. */
export function catalogExtras(
  groups: readonly AuthenticatorGroupRecord[],
  previous?: Record<string, unknown> | null,
): Record<string, unknown> {
  const next: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(previous ?? {})) {
    if (
      key === "__proto__" ||
      key === "constructor" ||
      key === GROUP_CATALOG_KEY ||
      key === GROUP_LIST_KEY
    ) {
      continue;
    }
    next[key] = value;
  }
  next[GROUP_CATALOG_KEY] = GROUP_CATALOG_VALUE;
  next[GROUP_LIST_KEY] = groups.map(serializeGroup);
  return next;
}

export function normalizeGroupName(value: string): string | null {
  const name = value.trim().replace(/\s+/g, " ");
  if (!name || name.length > GROUP_NAME_MAX) {
    return null;
  }
  return name;
}

export function groupNameTaken(
  groups: readonly AuthenticatorGroupRecord[],
  name: string,
  exceptId?: string,
): boolean {
  const key = name.toLocaleLowerCase();
  return groups.some((group) => group.id !== exceptId && group.name.toLocaleLowerCase() === key);
}

export function nextGroupOrder(groups: readonly AuthenticatorGroupRecord[]): number {
  return groups.reduce((max, group) => Math.max(max, group.order), 0) + TOTP_ORDER_STEP;
}

/**
 * List passed to `placementAfterMove` when a row is dropped into another group.
 * The moved row is not already sitting at `destinationIndex`, so an append
 * still gets a new order instead of looking like a no-op.
 */
export function arrangedForPlacement(
  destination: readonly AuthenticatorEntryView[],
  moved: AuthenticatorEntryView,
  index: number,
): { entries: AuthenticatorEntryView[]; destinationIndex: number } {
  const base = destination.filter((item) => item.id !== moved.id);
  const at = Math.max(0, Math.min(Math.trunc(index) || 0, base.length));
  if (base.length === 0 || at === 0) {
    return {
      entries: at === 0 && base.length > 0 ? [...base, moved] : [moved, ...base],
      destinationIndex: 0,
    };
  }
  return { entries: [moved, ...base], destinationIndex: at };
}

export function reorderGroupRecords(
  groups: readonly AuthenticatorGroupRecord[],
  movedId: string,
  destinationIndex: number,
): AuthenticatorGroupRecord[] | null {
  const entries = groups.map((group) => groupAsEntry(group));
  const writes = placementAfterMove(entries, movedId, destinationIndex, {
    orderBySecret: new Map(groups.map((group) => [secretKey(group.id), group.order])),
    secretsWithCipher: new Set(groups.map((group) => secretKey(group.id))),
  });
  if (writes == null) {
    return null;
  }
  if (writes.length === 0) {
    return groups.map((group) => ({ ...group, extras: { ...group.extras } }));
  }
  const orders = new Map(writes.map((write) => [write.secret, write.order]));
  return groups.map((group) => {
    const order = orders.get(secretKey(group.id));
    return order == null
      ? { ...group, extras: { ...group.extras } }
      : { ...group, order, extras: { ...group.extras } };
  });
}

/** Chip id for 全部. It is not a catalog group id. */
export const ALL_GROUPS_ID = "*";

export type GroupChip = {
  /** `*` is 全部. `""` is 未分组. Anything else is a catalog group id. */
  id: string;
  kind: "all" | "group" | "ungrouped";
  /** Catalog name. 全部 and 未分组 are translated by the caller. */
  name: string | null;
  count: number;
  empty: boolean;
};

/**
 * Horizontal chips: 全部, then named groups in catalog order, then 未分组.
 * Empty named groups stay in the row. With no named groups, only 全部 is returned.
 * Counts follow `entries` (already searched or limited to recent). The catalog row is omitted.
 */
export function groupChips(
  entries: readonly AuthenticatorEntryView[],
  groups: readonly AuthenticatorGroupRecord[],
): GroupChip[] {
  const visible = entries.filter((entry) => !isGroupCatalog(entry));
  const counts = new Map<string, number>(groups.map((group) => [group.id, 0]));
  let loose = 0;
  for (const entry of visible) {
    const id = groupIdOf(entry, groups);
    if (id && counts.has(id)) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
    } else {
      loose += 1;
    }
  }
  const chips: GroupChip[] = [
    {
      id: ALL_GROUPS_ID,
      kind: "all",
      name: null,
      count: visible.length,
      empty: visible.length === 0,
    },
  ];
  for (const group of groups) {
    const count = counts.get(group.id) ?? 0;
    chips.push({
      id: group.id,
      kind: "group",
      name: group.name,
      count,
      empty: count === 0,
    });
  }
  if (groups.length > 0) {
    chips.push({
      id: "",
      kind: "ungrouped",
      name: null,
      count: loose,
      empty: loose === 0,
    });
  }
  return chips;
}

/**
 * Entries for one chip. `*` is every entry. `""` is 未分组.
 * A named id keeps only members of that group. The catalog row is omitted.
 */
export function entriesForGroupChip(
  entries: readonly AuthenticatorEntryView[],
  groups: readonly AuthenticatorGroupRecord[],
  chipId: string,
): AuthenticatorEntryView[] {
  const visible = entries.filter((entry) => !isGroupCatalog(entry));
  if (chipId === ALL_GROUPS_ID) {
    return visible;
  }
  return visible.filter((entry) => (groupIdOf(entry, groups) ?? "") === chipId);
}

export type AuthenticatorSection = {
  /** Empty string is 未分组. */
  id: string;
  title: string;
  entries: AuthenticatorEntryView[];
  collapsed: boolean;
  ungrouped: boolean;
};

/**
 * Named groups in catalog order, then 未分组.
 * With no named groups the list stays one flat section and has no header.
 * Search shows every match and skips empty sections.
 */
export function authenticatorSections(
  entries: readonly AuthenticatorEntryView[],
  groups: readonly AuthenticatorGroupRecord[],
  options: { collapsedIds: readonly string[]; searching: boolean },
): AuthenticatorSection[] {
  const visible = entries.filter((entry) => !isGroupCatalog(entry));
  if (groups.length === 0) {
    return [
      {
        id: "",
        title: "",
        entries: [...visible],
        collapsed: false,
        ungrouped: true,
      },
    ];
  }
  const buckets = new Map<string, AuthenticatorEntryView[]>(
    groups.map((group): [string, AuthenticatorEntryView[]] => [group.id, []]),
  );
  const loose: AuthenticatorEntryView[] = [];
  for (const entry of visible) {
    const id = groupIdOf(entry, groups);
    if (id && buckets.has(id)) {
      buckets.get(id)?.push(entry);
    } else {
      loose.push(entry);
    }
  }
  const collapsed = new Set(options.collapsedIds);
  const sections: AuthenticatorSection[] = groups.map((group) => ({
    id: group.id,
    title: group.name,
    entries: buckets.get(group.id) ?? [],
    collapsed: !options.searching && collapsed.has(group.id),
    ungrouped: false,
  }));
  sections.push({
    id: "",
    title: UNGROUPED_TITLE,
    entries: loose,
    collapsed: !options.searching && collapsed.has(""),
    ungrouped: true,
  });
  if (options.searching) {
    return sections.filter((section) => section.entries.length > 0);
  }
  return sections;
}

/** Drop-list id. 未分组 uses `zh-group-none` because an empty id is a poor DOM id. */
export function groupListId(groupId: string): string {
  return groupId ? `zh-group-${groupId}` : "zh-group-none";
}

export function groupIdFromList(listId: string): string | null {
  if (listId === "zh-group-none") {
    return null;
  }
  if (listId.startsWith("zh-group-")) {
    return listId.slice("zh-group-".length);
  }
  return null;
}

function groupOrder(value: unknown, index: number): number {
  const raw =
    typeof value === "number" ? String(value) : typeof value === "string" ? value.trim() : "";
  if (!raw) {
    return (index + 1) * TOTP_ORDER_STEP;
  }
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : (index + 1) * TOTP_ORDER_STEP;
}

function serializeGroup(group: AuthenticatorGroupRecord): Record<string, unknown> {
  return {
    ...group.extras,
    id: group.id,
    name: group.name,
    order: formatTotpOrder(group.order),
  };
}

export function parseGroupRecords(value: unknown): AuthenticatorGroupRecord[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const seen = new Set<string>();
  const groups: AuthenticatorGroupRecord[] = [];
  value.forEach((item, index) => {
    if (item == null || typeof item !== "object" || Array.isArray(item)) {
      return;
    }
    const record = item as Record<string, unknown>;
    if (typeof record.id !== "string" || typeof record.name !== "string") {
      return;
    }
    const id = record.id.trim();
    const name = normalizeGroupName(record.name);
    if (!id || id.length > 64 || seen.has(id) || name == null) {
      return;
    }
    seen.add(id);
    const extras: Record<string, unknown> = {};
    for (const [key, extra] of Object.entries(record)) {
      if (!GROUP_OWN_KEYS.has(key) && key !== "__proto__" && key !== "constructor") {
        extras[key] = extra;
      }
    }
    groups.push({
      id,
      name,
      order: groupOrder(record.order, index),
      extras,
    });
  });
  return groups.sort(
    (left, right) => left.order - right.order || left.name.localeCompare(right.name, "zh"),
  );
}

function groupAsEntry(group: AuthenticatorGroupRecord): AuthenticatorEntryView {
  return {
    id: group.id,
    name: group.name,
    issuer: "",
    secret: group.id,
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    notes: "",
    favorite: false,
    sortOrder: group.order,
    revisionDate: "",
    creationDate: "",
    undecryptable: false,
  };
}
