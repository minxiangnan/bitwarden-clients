/**
 * Logs in as the seeded user and adds one login the extension should sync.
 * Does not register a new account.
 */
import { createRequire } from "node:module";

const require = createRequire("/workspace/package.json");
const {
  ManagedSettingsClient,
  PasswordManagerClient,
  init_sdk,
} = require("@bitwarden/sdk-internal");

const base = process.env.ZH_E2E_SERVER ?? "http://127.0.0.1:8225";
const email = process.env.ZH_E2E_EMAIL ?? "e2e@example.com";
const password = process.env.ZH_E2E_PASSWORD ?? "ZhE2e-vault-235!";
const name = process.env.ZH_E2E_PROBE ?? "实时同步探针";

init_sdk(4, 4, 0);

const tokenBox = { value: undefined };
const client = new PasswordManagerClient(
  { get_access_token: () => Promise.resolve(tokenBox.value) },
  {
    identityUrl: `${base}/identity`,
    apiUrl: `${base}/api`,
    deviceType: "SDK",
    userAgent: "zh-e2e-mutate",
    bitwardenClientVersion: "2026.11.30",
  },
  new ManagedSettingsClient(),
);

const prelogin = await client.auth().login().get_password_prelogin(email);
const login = await client
  .auth()
  .login()
  .login_via_password({
    loginRequest: {
      clientId: "browser",
      device: {
        deviceType: "SDK",
        deviceIdentifier: "zh-e2e-mutate",
        deviceName: "zh-e2e-mutate",
      },
    },
    email,
    password,
    preloginResponse: prelogin,
  });
const success = login.Authenticated ?? login.authenticated;
tokenBox.value = success.accessToken ?? success.access_token;
const payload = JSON.parse(Buffer.from(tokenBox.value.split(".")[1], "base64url").toString());
const unlock =
  success.userDecryptionOptions?.masterPasswordUnlock ??
  success.user_decryption_options?.master_password_unlock;
await client.crypto().initialize_user_crypto({
  userId: payload.sub,
  email,
  kdfParams: prelogin.kdf,
  accountCryptographicState:
    success.wrappedAccountCryptoState ?? success.wrapped_account_crypto_state,
  method: { masterPasswordUnlock: { password, master_password_unlock: unlock } },
});

const view = await client
  .vault()
  .ciphers()
  .create({
    organizationId: undefined,
    collectionIds: [],
    name,
    notes: "另一台客户端写入",
    favorite: false,
    reprompt: 0,
    fields: [],
    type: {
      login: {
        username: "sync@example.com",
        password: "sync-secret",
        uris: [{ uri: "https://sync.example.com" }],
      },
    },
  });
console.log(JSON.stringify({ id: view.id, name: view.name }));
