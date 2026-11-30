/**
 * Registers one Vaultwarden user and fills the vault with mixed items.
 * The extension suite logs in as this user. Mail is off, so the identity
 * server returns the verification token directly.
 */
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire("/workspace/package.json");
const {
  ManagedSettingsClient,
  PasswordManagerClient,
  SecureNoteType,
  UriMatchType,
  init_sdk,
} = require("@bitwarden/sdk-internal");

const base = process.env.ZH_E2E_SERVER ?? "http://127.0.0.1:8225";
const email = process.env.ZH_E2E_EMAIL ?? "e2e@example.com";
const password = process.env.ZH_E2E_PASSWORD ?? "ZhE2e-vault-235!";
const out = process.env.ZH_E2E_ACCOUNT ?? "/tmp/zh-e2e-account.json";

init_sdk(4, 4, 0);

const tokenBox = { value: undefined };
const client = new PasswordManagerClient(
  { get_access_token: () => Promise.resolve(tokenBox.value) },
  {
    identityUrl: `${base}/identity`,
    apiUrl: `${base}/api`,
    deviceType: "SDK",
    userAgent: "zh-e2e-seed",
    bitwardenClientVersion: "2026.11.30",
  },
  new ManagedSettingsClient(),
);

function cipherBase(name, extra) {
  return {
    organizationId: undefined,
    collectionIds: [],
    folderId: extra.folderId,
    name,
    notes: extra.notes,
    favorite: extra.favorite ?? false,
    reprompt: extra.reprompt ?? 0,
    fields: [],
    type: extra.type,
  };
}

async function main() {
  const verify = await fetch(`${base}/identity/accounts/register/send-verification-email`, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ email, name: "E2E" }),
  });
  if (!verify.ok) {
    throw new Error(`verification ${verify.status} ${await verify.text()}`);
  }
  const emailVerificationToken = JSON.parse(await verify.text());

  const registered = await client.auth().registration().post_keys_for_user_password_registration({
    email,
    salt: email,
    master_password: password,
    master_password_hint: undefined,
    email_verification_token: emailVerificationToken,
    sales_assisted_token: undefined,
    organization_user_id: undefined,
    org_invite_token: undefined,
    org_sponsored_free_family_plan_token: undefined,
    accept_emergency_access_invite_token: undefined,
    accept_emergency_access_id: undefined,
    provider_invite_token: undefined,
    provider_user_id: undefined,
    open_org_invite: undefined,
  });

  const prelogin = await client.auth().login().get_password_prelogin(email);
  const login = await client
    .auth()
    .login()
    .login_via_password({
      loginRequest: {
        clientId: "browser",
        device: {
          deviceType: "SDK",
          deviceIdentifier: "zh-e2e-seed",
          deviceName: "zh-e2e",
        },
      },
      email,
      password,
      preloginResponse: prelogin,
    });
  const success = login.Authenticated ?? login.authenticated;
  tokenBox.value = success.accessToken ?? success.access_token;
  const payload = JSON.parse(Buffer.from(tokenBox.value.split(".")[1], "base64url").toString());

  await client.crypto().initialize_user_crypto({
    userId: payload.sub,
    email,
    kdfParams: prelogin.kdf,
    accountCryptographicState:
      registered.account_cryptographic_state ?? success.wrappedAccountCryptoState,
    method: { decryptedKey: { decrypted_user_key: registered.user_key } },
  });

  const work = await client.vault().folders().create({ name: "工作" });
  const personal = await client.vault().folders().create({ name: "个人" });

  const created = [];
  const remember = async (label, request) => {
    const view = await client.vault().ciphers().create(request);
    created.push({ label, id: view.id, name: view.name });
    return view;
  };

  for (let i = 1; i <= 150; i++) {
    const favorite = i <= 8;
    const folderId = i % 5 === 0 ? work.id : i % 7 === 0 ? personal.id : undefined;
    await remember(
      "login",
      cipherBase(`登录 ${String(i).padStart(3, "0")}`, {
        folderId,
        favorite,
        notes: i === 1 ? "第一条登录" : undefined,
        type: {
          login: {
            username: `user${i}@example.com`,
            password: `pw-${i}-secret`,
            totp:
              i <= 3
                ? "otpauth://totp/Example:user?secret=JBSWY3DPEHPK3PXP&issuer=Example"
                : undefined,
            uris: [
              {
                uri: `https://example.com/login/${i}`,
                match: i % 11 === 0 ? UriMatchType.Host : undefined,
              },
            ],
          },
        },
      }),
    );
  }

  for (let i = 1; i <= 20; i++) {
    await remember(
      "card",
      cipherBase(`支付卡 ${i}`, {
        type: {
          card: {
            cardholderName: `持卡人 ${i}`,
            brand: "Visa",
            number: `424242424242${String(i).padStart(4, "0")}`,
            expMonth: "12",
            expYear: "2030",
            code: "123",
          },
        },
      }),
    );
  }

  for (let i = 1; i <= 20; i++) {
    await remember(
      "identity",
      cipherBase(`身份 ${i}`, {
        type: {
          identity: {
            firstName: "安",
            lastName: `例${i}`,
            email: `id${i}@example.com`,
            city: "上海",
          },
        },
      }),
    );
  }

  for (let i = 1; i <= 20; i++) {
    await remember(
      "note",
      cipherBase(`安全笔记 ${i}`, {
        notes: `笔记正文 ${i}`,
        type: { secureNote: { type: SecureNoteType.Generic } },
      }),
    );
  }

  for (let i = 1; i <= 15; i++) {
    await remember(
      "generic",
      cipherBase(`通用密码 ${i}`, {
        notes: `内容 ${i}\n[[bwmeta:1]]${JSON.stringify({ "zh.kind": "generic" })}`,
        reprompt: i === 1 ? 1 : 0,
        type: { secureNote: { type: SecureNoteType.Generic } },
      }),
    );
  }

  const sshPrivate = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAISeedNotARealKey zh-e2e";
  for (let i = 1; i <= 8; i++) {
    try {
      await remember(
        "ssh",
        cipherBase(`SSH ${i}`, {
          type: {
            sshKey: {
              privateKey: sshPrivate,
              publicKey: sshPrivate,
              fingerprint: "SHA256:seed",
            },
          },
        }),
      );
    } catch (error) {
      await remember(
        "ssh-note",
        cipherBase(`SSH ${i}`, {
          notes: `ssh placeholder ${i}: ${error}`,
          type: { secureNote: { type: SecureNoteType.Generic } },
        }),
      );
    }
  }

  await remember(
    "hidden-catalog",
    cipherBase("分组目录", {
      notes: `[[bwmeta:1]]${JSON.stringify({ "zh.totp.catalog": "groups" })}`,
      type: { secureNote: { type: SecureNoteType.Generic } },
    }),
  );

  const trash = created.filter((item) => item.label === "login").slice(0, 2);
  for (const item of trash) {
    await client.vault().ciphers().soft_delete(item.id);
  }

  const summary = {
    email,
    password,
    server: base,
    created: created.length,
    folders: [work.name, personal.name],
    byType: created.reduce((acc, item) => {
      acc[item.label] = (acc[item.label] ?? 0) + 1;
      return acc;
    }, {}),
    trashed: trash.map((item) => item.name),
    sampleLogin: created.find((item) => item.label === "login")?.name,
  };
  writeFileSync(out, JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
