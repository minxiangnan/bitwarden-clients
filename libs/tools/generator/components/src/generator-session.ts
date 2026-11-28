import { CredentialType } from "@bitwarden/generator-core";

/** How long the generator copy bubble stays visible. Matches the authenticator toast. */
export const GENERATOR_COPY_TOAST_MS = 1500;

export type StoredCredential = {
  credential: string;
  category: CredentialType | string;
};

/**
 * Newest stored credential for a category.
 * Generator history is newest-first, so the first match is the last one generated.
 */
export function latestStoredCredential(
  history: readonly StoredCredential[] | null | undefined,
  category: CredentialType,
): string | null {
  const found = (history ?? []).find(
    (item) => item.category === category && item.credential.trim() !== "",
  );
  return found?.credential ?? null;
}

/** Toast key for the credential currently on screen. */
export function generatorCopyMessageKey(category: CredentialType | null | undefined): string {
  return category === "password" ? "generatorPasswordCopied" : "generatorUsernameCopied";
}

/**
 * Opening a generator shows the last value for that category.
 * A new value is created only the first time that category has nothing stored,
 * or when the user asks for one. Option edits do not call this.
 */
export function createGeneratorSession(options: {
  readHistory: (category: CredentialType) => Promise<string | null>;
  generate: (source: string) => void;
  show: (value: string, category: CredentialType) => void;
}): {
  onAlgorithm: (category: CredentialType, autogenerate: boolean) => void;
  requested: () => void;
} {
  let requestSerial = 0;
  const seen = new Set<CredentialType>();

  return {
    requested() {
      requestSerial += 1;
    },
    onAlgorithm(category, autogenerate) {
      if (!autogenerate || seen.has(category)) {
        return;
      }
      seen.add(category);
      const serial = requestSerial;
      void (async () => {
        let stored: string | null = null;
        try {
          stored = await options.readHistory(category);
        } catch {
          stored = null;
        }
        // A refresh started while this read was in flight. Leave that new value alone.
        // A later category still restores, because it captured the newer serial.
        if (serial !== requestSerial) {
          return;
        }
        if (stored) {
          options.show(stored, category);
          return;
        }
        options.generate("autogenerate");
      })();
    },
  };
}
