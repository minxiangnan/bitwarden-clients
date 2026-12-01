# Login and authenticator link

Chrome, Edge, and Firefox show one code for a login that already has a TOTP secret. Android should use the same rules so the two apps do not list the same secret twice and do not lose a code that lives only on the login.

Official Bitwarden and Vaultwarden clients are unchanged. Autofill still reads `login.totp`. That field is still the secret.

## What is stored

| Place                             | Field                           | Contents                                                                                                                    |
| --------------------------------- | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Login cipher                      | `login.totp`                    | The secret. New links write a full `otpauth://totp/...` URI. Older raw Base32 secrets and existing otpauth URIs still work. |
| Login cipher                      | `login.username`, cipher `name` | Not rewritten when the authenticator display name changes. The account label and issuer live inside `login.totp`.           |
| `POST` / `PUT /api/authenticator` | encrypted `notes` trailer       | Optional `"zh.totp.login":"<cipher id>"` inside the existing `[[bwmeta:1]]` JSON. Unknown keys stay.                        |

Example trailer on a standalone row that is bound to one login:

```text
[[bwmeta:1]]{"zh.totp.order":"1500","zh.totp.group":"<group id>","zh.totp.login":"<cipher id>"}
```

`zh.totp.login` is a cipher id string. One authenticator row binds to one login. Missing or blank means the row is standalone.

There is no new server column and no new cipher custom field.

## What the browser shows

A login is an authenticator row when all of these are true:

- type is Login
- it is not deleted
- `login.totp` parses as otpauth, or it is a Base32 secret of at least 8 characters

The row id in the extension is `cipher-` plus the cipher id. That id is not sent to `/api/authenticator`.

Display:

| Field                             | Source                                                                                                |
| --------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Account name                      | otpauth label, otherwise the login username, otherwise the cipher name                                |
| Issuer                            | otpauth issuer, otherwise the cipher name                                                             |
| Secret, digits, period, algorithm | `login.totp`                                                                                          |
| Group, notes, favorite, order     | copied from a hidden standalone row with the same secret or the same `zh.totp.login`, when one exists |

A standalone `/api/authenticator` row is hidden when:

- `zh.totp.login` equals a login that is currently shown, or
- its normalized secret (uppercase, spaces removed) equals one of those logins

Hidden rows are not deleted. The group catalog and rows that cannot be decrypted stay visible to the client that owns them. Two logins with the same secret are both shown. The standalone duplicate is hidden once.

Creating a code from the login editor writes `login.totp`. A note typed in that form is stored on a hidden `/api/authenticator` row (`zh.totp.login` plus the note text) so the authenticator list and the login card show the same note. With no note, no extra row is created. A login that already has an id is updated immediately, so the authenticator tab shows the new row without waiting for the rest of the form. A login that has not been saved yet keeps the URI on the form and appears in the authenticator list after that first save. The account defaults to the login username and the issuer defaults to the cipher name. Pasting an otpauth URI that already has an account keeps that account. The note is independent of that name.

Unlink clears `login.totp` and keeps or creates a standalone row without `zh.totp.login`. It does not delete that row.

Editing the name or secret on a `cipher-` row writes a new otpauth URI back to `login.totp`. If a hidden standalone row is already bound to that cipher, or has the same secret, that row is updated too so the copies do not drift. The login wins.

## Migration

On each authenticator refresh the browser plans writes. It does not delete rows.

| Existing data                                             | Result                                                                                                      |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Login has totp, no standalone row                         | Shown from the login. Nothing is created on `/api/authenticator`.                                           |
| Standalone row, no login totp                             | Stays a normal authenticator entry.                                                                         |
| Standalone secret matches exactly one login totp          | Row is hidden. `zh.totp.login` is set to that cipher id when it was missing.                                |
| Same secret on two logins                                 | Both logins show. The standalone row is hidden and not stamped, because the binding would be ambiguous.     |
| `zh.totp.login` points at a login that no longer has totp | The key is removed. The standalone row shows again.                                                         |
| `zh.totp.login` matches a login whose secret changed      | The standalone secret, name, and issuer are rewritten from `login.totp`.                                    |
| Deleted or undecryptable standalone row                   | Left in place. A deleted row with the same secret is hidden so the trash does not repeat a live login code. |

## What Android needs to do

Official autofill does not need a change. `login.totp` is still the secret.

The authenticator tab does. An Android build that only lists `/api/authenticator` will:

- miss codes that exist only on `login.totp`
- show a second copy of a secret that this browser hides

Match this browser:

1. Project non-deleted logins with a usable `login.totp` into the authenticator list.
2. Hide `/api/authenticator` rows whose secret matches one of those logins, or whose trailer `zh.totp.login` points at one of them. Do not delete the row.
3. Show the linked login name and open that cipher.
4. When the user edits the projected row, write the secret and the otpauth label back to `login.totp`. Update a hidden standalone row for the same cipher when one exists.
5. Refuse to bind a row whose `zh.totp.login` already names a different cipher.
6. Unlink clears `login.totp` and removes `zh.totp.login`. Keep the standalone row.

Until Android does this, codes created only from a login are visible in this browser and in official clients' login items, and they are not in the Android authenticator list. Existing standalone rows remain on the server, so an older Android build does not lose them.
