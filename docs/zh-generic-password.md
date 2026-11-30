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

The form is the name, one multiline content field, an optional folder, and the 主密码重新提示 checkbox. The content can be shown or hidden. Hidden text uses the theme brown, not black. Saving writes the content plus the trailer above. It does not change the cipher type.

## Master password re-prompt

This is the official cipher field, shared with Android 1.1.11. It is not a notes key.

| `cipher.reprompt` | Meaning                                      |
| ----------------- | -------------------------------------------- |
| `0`               | Off (`CipherRepromptType.None`)              |
| `1`               | On (`CipherRepromptType.Password`)           |

The edit checkbox reads and writes that field. When it is `1`, these actions ask for the master password before they continue:

- opening the item
- revealing the content (hiding it does not ask again)
- copying the content
- opening edit
- the autofill-free copy actions
- the inline list copy button

An account with no master password skips the dialog, the same as the official client. Copying a generic password copies the content in front of the trailer, not the trailer.

## List

A generic password has its own icon (not the note icon), the name, and the first non-empty line of the content. That line can be masked. The row copies the full content, not just the first line, and shows a top bubble 已复制. The type filter has a 通用密码 chip. The secure-note chip does not include these items.

The vault popup shows a collapsible 类型 section above 所有项目. It lists 登录, 通用密码, 支付卡, 身份, 安全笔记, and SSH 密钥 with counts, and hides a type that has none. A generic password is not counted as a secure note. Tapping a row opens that type, with back. A cipher whose notes trailer has `"zh.totp.catalog":"groups"` is the hidden group catalog and is not counted.
