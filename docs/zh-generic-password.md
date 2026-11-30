# Generic password

A generic password is a Bitwarden secure note. Stock clients and Vaultwarden store it as type 2 and show the notes text. This extension (and Android, when it follows this file) recognizes it by one trailer key and presents it as 通用密码.

## Record

| Field             | Value                                  |
| ----------------- | -------------------------------------- |
| Cipher type       | `2` (Secure Note)                      |
| `secureNote.type` | `0` (the built-in generic secure note) |
| Name              | The item name                          |
| Folder            | Optional. Empty means 无文件夹         |
| Content           | The notes text before the trailer      |

The trailer is the same `[[bwmeta:1]]` object already used for authenticator metadata. It is a single JSON object on its own at the end of `notes`:

```text
门禁密码在抽屉第二格
备用：问前台
[[bwmeta:1]]{"zh.kind":"generic"}
```

| Key       | Meaning                                                                                                              |
| --------- | -------------------------------------------------------------------------------------------------------------------- |
| `zh.kind` | `"generic"` marks the note as a generic password. Any other value, or a missing key, leaves it a normal secure note. |

Other keys in the same object are preserved. A note that already has `zh.totp.order` or an unknown field keeps those fields when the content is edited. Do not invent a second trailer.

The text before the first `[[bwmeta:1]]` is the content. The sentinel and the JSON are not shown in the notes field. A normal secure note has no `zh.kind` of `generic` and is still shown as a note, including its notes text.

## Editing

The form is the name, one multiline content field, and an optional folder. The content can be shown or hidden. Hidden text uses the theme brown, not black. Saving writes the content plus the trailer above. It does not change the cipher type.

## List

A generic password has its own icon (not the note icon), the name, and the first non-empty line of the content. That line can be masked. The row copies the full content, not just the first line, and shows a top bubble 已复制. The type filter has a 通用密码 chip. The secure-note chip does not include these items.
