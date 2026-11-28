import { CredentialType } from "@bitwarden/generator-core";

import {
  createGeneratorSession,
  generatorCopyMessageKey,
  latestStoredCredential,
} from "./generator-session";

describe("generator session", () => {
  const history = [
    { credential: "new-password", category: "password" },
    { credential: "old-user", category: "username" },
    { credential: "old-password", category: "password" },
  ];

  it("keeps the newest stored value for a category", () => {
    expect(latestStoredCredential(history, "password")).toBe("new-password");
    expect(latestStoredCredential(history, "username")).toBe("old-user");
    expect(latestStoredCredential(history, "email")).toBeNull();
    expect(latestStoredCredential(null, "password")).toBeNull();
  });

  it("shows a stored password on open and does not generate", async () => {
    const generated: string[] = [];
    const shown: string[] = [];
    const session = createGeneratorSession({
      readHistory: async () => "stored-password",
      generate: (source) => generated.push(source),
      show: (value) => shown.push(value),
    });

    session.onAlgorithm("password", true);
    session.onAlgorithm("password", true);
    await flush();

    expect(shown).toEqual(["stored-password"]);
    expect(generated).toEqual([]);
  });

  it("generates once when the category has never been stored", async () => {
    const generated: string[] = [];
    const session = createGeneratorSession({
      readHistory: async () => null,
      generate: (source) => generated.push(source),
      show: () => undefined,
    });

    session.onAlgorithm("username", true);
    session.onAlgorithm("username", true);
    await flush();

    expect(generated).toEqual(["autogenerate"]);
  });

  it("does not replace a requested value with a late history read", async () => {
    let release: (value: string | null) => void = () => undefined;
    const shown: string[] = [];
    const session = createGeneratorSession({
      readHistory: () =>
        new Promise((resolve) => {
          release = resolve;
        }),
      generate: () => undefined,
      show: (value) => shown.push(value),
    });

    session.onAlgorithm("password", true);
    session.requested();
    release("stored-password");
    await flush();

    expect(shown).toEqual([]);
  });

  it("still restores the next category after a refresh", async () => {
    const shown: string[] = [];
    const session = createGeneratorSession({
      readHistory: async (category) => (category === "username" ? "stored-user" : "stored-password"),
      generate: () => undefined,
      show: (value) => shown.push(value),
    });

    session.onAlgorithm("password", true);
    session.requested();
    session.onAlgorithm("username", true);
    await flush();

    expect(shown).toEqual(["stored-user"]);
  });

  it("restores a username separately from a password", async () => {
    const shown: CredentialType[] = [];
    const session = createGeneratorSession({
      readHistory: async (category) => (category === "password" ? "pw" : "user"),
      generate: () => undefined,
      show: (_value, category) => shown.push(category),
    });

    session.onAlgorithm("password", true);
    session.onAlgorithm("username", true);
    await flush();

    expect(shown).toEqual(["password", "username"]);
  });

  it("names the copy bubble for passwords and usernames", () => {
    expect(generatorCopyMessageKey("password")).toBe("generatorPasswordCopied");
    expect(generatorCopyMessageKey("username")).toBe("generatorUsernameCopied");
    expect(generatorCopyMessageKey("email")).toBe("generatorUsernameCopied");
  });
});

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}
