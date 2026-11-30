# Authenticator groups

The authenticator API has no group column. Chrome, Edge, Firefox, and Android share this format. It syncs through the existing encrypted `notes` field on `POST` and `PUT /api/authenticator`. Which chip is selected does not sync.

## Entry membership

On a normal authenticator entry, the notes trailer may contain:

```text
[[bwmeta:1]]{"zh.totp.order":"1500","zh.totp.group":"<id>","custom.flag":true}
```

| Key             | Meaning                                                                             |
| --------------- | ----------------------------------------------------------------------------------- |
| `zh.totp.group` | Group id string. Missing, blank, or unknown id means 未分组.                        |
| anything else   | Keep it. A save that changes the group or the order must copy unknown keys through. |

The text before `[[bwmeta:1]]` is the notes field. Never show the sentinel or the JSON in that field.

`zh.totp.order` is unchanged: decimal string, step 1000, minimum gap 0.001, renumber `1000`, `2000`, `3000` only when the gap collapses or both neighbors have no number. Dragging inside a group uses the neighbors in that group. Dragging into another group sets `zh.totp.group` and the order in one write.

## Group catalog

One hidden authenticator entry is the catalog. Clients hide every entry whose trailer has `"zh.totp.catalog":"groups"`. It is not a code, not searchable, and not exported. If several exist, the newest `revisionDate` wins. The others stay hidden and are not deleted automatically. A vault cipher that carries the same key is also hidden from the vault list and from the 类型 counts.

The catalog notes text is empty. The trailer is:

```text
[[bwmeta:1]]{"zh.totp.catalog":"groups","groups":[{"id":"<id>","name":"工作","order":"1000"}]}
```

Each group object:

| Field      | Rule                                                       |
| ---------- | ---------------------------------------------------------- |
| `id`       | 1–64 character string. New ids are lowercase UUIDs.        |
| `name`     | Trimmed, 1–40 characters, unique ignoring case.            |
| `order`    | Same decimal string as `zh.totp.order`. Lower comes first. |
| other keys | Preserved on rename, reorder, and rewrite.                 |

Unknown keys on the catalog object itself, beside `zh.totp.catalog` and `groups`, are preserved.

The catalog row uses name `分组目录`, secret `ZHGROUPCATALOG`, SHA1, 6 digits, period 30. Those values are only so the row can be stored. Clients recognize the catalog by `zh.totp.catalog`, not by the name or the secret.

Deleting a group removes it from `groups` and deletes `zh.totp.group` on entries that pointed at it. The entries remain. They show under 未分组, which is not a catalog record and is always last. With no named groups, the list is flat and there is no 未分组 chip.

Group reorder uses the same midpoint rules as entry order (step 1000, gap 0.001). Android should sort by the stored decimal and use those rules when it reorders, so both clients land on the same numbers.

## Popup chips

Extension 1.3.9 and Android 1.1.7 use the same list. There are no vertical collapsible headers.

Under the search field, one horizontal row:

1. `全部` plus the count of entries after search (and after the recent filter, when that filter is on).
2. Each named group, in catalog order, as name plus count. A group with count 0 stays on the row and is drawn fainter.
3. `未分组` plus its count. Only when at least one named group exists. Always last. Not a catalog record.
4. `编辑` at the trailing end, outside the scroll. It opens the existing management screen: create, rename, delete (two confirmations), and reorder. It does not create a group by itself.

The row scrolls sideways when the names do not fit. `编辑` stays put.

Selected chip: terracotta fill (`primary`) and `on-primary` text. Unselected: hairline border, transparent fill, ink text. An empty unselected chip uses the faint color. No pure black.

`全部` is the default. It shows every entry in one flat list, sorted by `zh.totp.order`. Tapping another chip shows only that group's entries, still one flat list in `zh.totp.order`. Nothing is collapsed.

Under that row, one quiet line: 最近使用, 扫描当前标签页, 更多. There is no 选择 mode and no second 分组 shortcut. 编辑 on the chip row opens group management.

Search narrows entries first. Chip counts use that same set. Empty named groups remain visible. Recent-only does the same, then the selected chip.

A 400ms press-and-hold drags a row in `全部` and inside one group. The drop writes `zh.totp.order` with the same midpoint rules (step 1000, gap 0.001) and does not change `zh.totp.group`. The row ⋮ menu keeps 上移, 下移, 置顶, and 编辑. Moving between groups is one item, 移动到分组, which opens a submenu of the other groups. The current group is not listed. If the entry is already in a group, the submenu ends with 移出分组. The submenu scrolls when there are many groups. There is no multi-select.

With no named groups, the row is `全部` plus `编辑`.

## This device only

`localStorage` key `zhAuthenticatorUi` may include `selectedGroupId`:

| Value    | Chip       |
| -------- | ---------- |
| `"*"`    | 全部       |
| `""`     | 未分组     |
| group id | that group |

Missing or unknown ids show 全部. It is not uploaded.

`collapsedGroupIds` may still be stored from older builds. The chip list does not read it.
