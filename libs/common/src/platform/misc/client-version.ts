/**
 * `Bitwarden-Client-Version` must be a three-part semver. Chrome's manifest
 * version adds a fourth build number (`2026.11.30.16`). Servers that parse the
 * header with semver treat that as missing and reject the login.
 */
export function semverClientVersion(version: string | null | undefined): string {
  const text = (version ?? "").trim();
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(text);
  if (match == null) {
    return text;
  }
  return `${Number(match[1])}.${Number(match[2])}.${Number(match[3])}`;
}
