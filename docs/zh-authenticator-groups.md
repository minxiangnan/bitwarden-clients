# Authenticator groups

The authenticator API has no group column. Chrome, Edge, Firefox, and Android share this format. It syncs through the existing encrypted `notes` field on `POST` and `PUT /api/authenticator`. Collapse state does not sync.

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

One hidden authenticator entry is the catalog. Clients hide every entry whose trailer has `"zh.totp.catalog":"groups"`. It is not a code, not searchable, and not exported. If several exist, the newest `revisionDate` wins. The others stay hidden and are not deleted automatically.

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

Deleting a group removes it from `groups` and deletes `zh.totp.group` on entries that pointed at it. The entries remain. They show under 未分组, which is not a catalog record and is always last. With no named groups, the list is flat and has no 未分组 header.

Group reorder uses the same midpoint rules as entry order (step 1000, gap 0.001). Android should sort by the stored decimal and use those rules when it reorders, so both clients land on the same numbers.

## This device only

`localStorage` key `zhAuthenticatorUi` may include `collapsedGroupIds`: a string array of group ids. `""` is 未分组. It is not uploaded.
