import {
  ALL_GROUPS_ID,
  arrangedForPlacement,
  authenticatorSections,
  catalogExtras,
  entriesForGroupChip,
  groupChips,
  groupIdOf,
  GROUP_CATALOG_KEY,
  isGroupCatalog,
  nextGroupOrder,
  notesExtrasWithGroup,
  parseGroupRecords,
  readGroupCatalog,
  reorderGroupRecords,
  UNGROUPED_TITLE,
} from "./authenticator-groups";
import { joinAuthenticatorNotes, splitAuthenticatorNotes } from "./authenticator-meta";
import { readAuthenticatorUi, writeAuthenticatorUi } from "./authenticator-ui-state";
import { AuthenticatorEntryView } from "./authenticator.models";
import { placementAfterMove } from "./totp-order";

function entry(partial: Partial<AuthenticatorEntryView>): AuthenticatorEntryView {
  return {
    id: "1",
    name: "Ada",
    issuer: "",
    secret: "WQIQ25BRKZYCJVYP",
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    notes: "",
    favorite: false,
    sortOrder: 0,
    revisionDate: "",
    creationDate: "",
    undecryptable: false,
    ...partial,
  };
}

describe("authenticator groups", () => {
  const work = { id: "work", name: "工作", order: 1000, extras: { "custom.flag": true } };
  const life = { id: "life", name: "生活", order: 2000, extras: {} };

  it("round-trips the catalog trailer and leaves unknown keys in place", () => {
    const extras = catalogExtras([work, life], { "zh.extra": { n: 1 }, "zh.totp.order": "9" });
    const notes = joinAuthenticatorNotes(
      "",
      { kind: "totp", host: "", tags: [], counter: 0, deletedAt: null },
      6,
      extras,
    );
    const split = splitAuthenticatorNotes(notes);

    expect(split.text).toBe("");
    expect(split.text).not.toContain("bwmeta");
    expect(isGroupCatalog({ notesExtras: split.extras })).toBe(true);
    expect(split.extras["zh.extra"]).toEqual({ n: 1 });
    expect(parseGroupRecords(split.extras.groups).map((group) => group.name)).toEqual([
      "工作",
      "生活",
    ]);
    expect(parseGroupRecords(split.extras.groups)[0].extras).toEqual({ "custom.flag": true });
    expect(notes).toContain(`"${GROUP_CATALOG_KEY}":"groups"`);
  });

  it("treats a missing, blank, or unknown group id as 未分组", () => {
    const groups = [work];
    expect(groupIdOf({ notesExtras: { "zh.totp.group": "work" } }, groups)).toBe("work");
    expect(groupIdOf({ notesExtras: { "zh.totp.group": "" } }, groups)).toBeNull();
    expect(groupIdOf({ notesExtras: { "zh.totp.group": "gone" } }, groups)).toBeNull();
    expect(groupIdOf({ notesExtras: { "custom.flag": true } }, groups)).toBeNull();

    const cleared = notesExtrasWithGroup(
      { "zh.totp.order": "1500", "zh.totp.group": "work", "custom.flag": true },
      null,
    );
    expect(cleared).toEqual({ "zh.totp.order": "1500", "custom.flag": true });
    expect(notesExtrasWithGroup(cleared, "life")["zh.totp.group"]).toBe("life");
    expect(notesExtrasWithGroup(cleared, "life")["zh.totp.order"]).toBe("1500");
  });

  it("puts named groups in order and 未分组 last, and search still sees every group", () => {
    const entries = [
      entry({ id: "a", notesExtras: { "zh.totp.group": "life" } }),
      entry({ id: "b", notesExtras: { "zh.totp.group": "work" } }),
      entry({ id: "c" }),
      entry({
        id: "catalog",
        secret: "ZHGROUPCATALOG",
        notesExtras: catalogExtras([work, life]),
      }),
    ];
    const { groups } = readGroupCatalog(entries);
    const sections = authenticatorSections(entries, groups, {
      collapsedIds: ["work"],
      searching: false,
    });

    expect(sections.map((section) => section.title)).toEqual(["工作", "生活", UNGROUPED_TITLE]);
    expect(sections[0].collapsed).toBe(true);
    expect(sections[0].entries.map((item) => item.id)).toEqual(["b"]);
    expect(sections[2].entries.map((item) => item.id)).toEqual(["c"]);
    expect(sections.some((section) => section.entries.some((item) => item.id === "catalog"))).toBe(
      false,
    );

    const found = authenticatorSections(entries, groups, {
      collapsedIds: ["work"],
      searching: true,
    });
    expect(found.map((section) => section.title)).toEqual(["工作", "生活", UNGROUPED_TITLE]);
    expect(found.every((section) => !section.collapsed)).toBe(true);
  });

  it("lists horizontal chips with empty groups and filters the flat list", () => {
    const cloud = { id: "cloud", name: "腾讯云", order: 3000, extras: {} };
    const entries = [
      entry({ id: "a", notesExtras: { "zh.totp.group": "life" } }),
      entry({ id: "b", notesExtras: { "zh.totp.group": "work" } }),
      entry({ id: "c" }),
      entry({
        id: "catalog",
        secret: "ZHGROUPCATALOG",
        notesExtras: catalogExtras([work, life, cloud]),
      }),
    ];
    const groups = readGroupCatalog(entries).groups;
    const chips = groupChips(entries, groups);

    expect(chips.map((chip) => [chip.id, chip.count, chip.empty])).toEqual([
      [ALL_GROUPS_ID, 3, false],
      ["work", 1, false],
      ["life", 1, false],
      ["cloud", 0, true],
      ["", 1, false],
    ]);
    expect(entriesForGroupChip(entries, groups, ALL_GROUPS_ID).map((item) => item.id)).toEqual([
      "a",
      "b",
      "c",
    ]);
    expect(entriesForGroupChip(entries, groups, "work").map((item) => item.id)).toEqual(["b"]);
    expect(entriesForGroupChip(entries, groups, "").map((item) => item.id)).toEqual(["c"]);
    expect(entriesForGroupChip(entries, groups, "cloud")).toEqual([]);
  });

  it("shows only 全部 until a named group exists", () => {
    const entries = [entry({ id: "a" }), entry({ id: "b" })];
    expect(groupChips(entries, []).map((chip) => chip.id)).toEqual([ALL_GROUPS_ID]);
    expect(entriesForGroupChip(entries, [], ALL_GROUPS_ID).map((item) => item.id)).toEqual([
      "a",
      "b",
    ]);
  });

  it("remembers the selected chip on this device and defaults to 全部", () => {
    const saved = new Map<string, string>();
    const storage = {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => {
        saved.set(key, value);
      },
    };
    expect(readAuthenticatorUi(null).selectedGroupId).toBe(ALL_GROUPS_ID);
    expect(readAuthenticatorUi(storage).selectedGroupId).toBe(ALL_GROUPS_ID);

    writeAuthenticatorUi(storage, {
      ...readAuthenticatorUi(storage),
      selectedGroupId: "",
    });
    expect(readAuthenticatorUi(storage).selectedGroupId).toBe("");

    writeAuthenticatorUi(storage, {
      ...readAuthenticatorUi(storage),
      selectedGroupId: "work",
    });
    expect(readAuthenticatorUi(storage).selectedGroupId).toBe("work");
  });

  it("stays a flat list until a named group exists", () => {
    const sections = authenticatorSections([entry({ id: "a" }), entry({ id: "b" })], [], {
      collapsedIds: [""],
      searching: false,
    });

    expect(sections).toEqual([
      expect.objectContaining({
        title: "",
        entries: [expect.objectContaining({ id: "a" }), expect.objectContaining({ id: "b" })],
      }),
    ]);
  });

  it("reorders groups with the same midpoint as authenticator rows", () => {
    const groups = [
      { id: "a", name: "甲", order: 1000, extras: {} },
      { id: "b", name: "乙", order: 2000, extras: {} },
      { id: "c", name: "丙", order: 3000, extras: { keep: 1 } },
    ];

    const moved = reorderGroupRecords(groups, "c", 1);
    expect(moved?.map((group) => [group.id, group.order])).toEqual([
      ["a", 1000],
      ["b", 2000],
      ["c", 1500],
    ]);
    expect(moved?.find((group) => group.id === "c")?.extras).toEqual({ keep: 1 });
    expect(nextGroupOrder(groups)).toBe(4000);
  });

  it("picks the newest catalog when more than one is stored", () => {
    const older = entry({
      id: "old",
      revisionDate: "2026-01-01",
      notesExtras: catalogExtras([work]),
    });
    const newer = entry({
      id: "new",
      revisionDate: "2026-02-01",
      notesExtras: catalogExtras([life]),
    });

    expect(readGroupCatalog([older, newer]).catalog?.id).toBe("new");
    expect(readGroupCatalog([older, newer]).groups.map((group) => group.id)).toEqual(["life"]);
  });

  it("gives a row dropped at the end of another group an order after that group", () => {
    const dest = [
      entry({ id: "a", secret: "AAAAAAAA", notesExtras: { "zh.totp.order": "1000" } }),
      entry({ id: "b", secret: "BBBBBBBB", notesExtras: { "zh.totp.order": "2000" } }),
    ];
    const moved = entry({ id: "c", secret: "CCCCCCCC", notesExtras: { "zh.totp.order": "1000" } });
    const orders = new Map([
      ["AAAAAAAA", 1000],
      ["BBBBBBBB", 2000],
      ["CCCCCCCC", 1000],
    ]);
    const index = { orderBySecret: orders, secretsWithCipher: new Set(orders.keys()) };
    const end = arrangedForPlacement(dest, moved, 2);
    expect(placementAfterMove(end.entries, moved.id, end.destinationIndex, index)).toEqual([
      { secret: "CCCCCCCC", order: 3000 },
    ]);
    const start = arrangedForPlacement(dest, moved, 0);
    expect(placementAfterMove(start.entries, moved.id, start.destinationIndex, index)).toEqual([
      { secret: "CCCCCCCC", order: 0 },
    ]);
  });
});
