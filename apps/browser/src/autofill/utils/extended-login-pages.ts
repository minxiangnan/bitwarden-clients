/**
 * Login markup for the wider site matrix. `data-role` is test-only.
 * `evidence: "live"` means those attributes were read from the loaded page.
 * A native HTTP auth dialog has no HTML field, so it is listed separately.
 */
export type MatrixEvidence = "fixture" | "live";
export type MatrixKind = "combined" | "username-step" | "password-step";

export type MatrixFixture = {
  site: string;
  category: string;
  evidence: MatrixEvidence;
  note?: string;
  steps: Array<{ kind: MatrixKind; html: string }>;
};

export type BasicAuthPage = {
  site: string;
  category: "HTTP basic auth";
  evidence: "fixture";
  note: string;
};

/**
 * The browser draws HTTP authentication itself. There is no input element,
 * so the inline key cannot attach. A matching login can still be returned
 * from the webRequest auth challenge when exactly one cipher is eligible:
 * login type, at least one URI, every URI on an explicit match strategy,
 * master-password reprompt off, and HTTP authentication enabled globally
 * or on that login. The page save/update prompt does not run for this dialog.
 */
export const nativeHttpBasicAuth = {
  inlineIcon: "unavailable",
  fill: "single-matching-login",
  savePrompt: "unavailable",
} as const;

const basicAuthNote =
  "Native browser dialog. No HTML input, so the inline key is not drawn. Fill is the auth challenge when exactly one eligible login matches. The save prompt does not run.";

function step(kind: MatrixKind, html: string): MatrixFixture["steps"][number] {
  return { kind, html };
}

function combined(user: string, password: string, extra = ""): MatrixFixture["steps"] {
  return [step("combined", `${user}${extra}${password}`)];
}

function split(user: string, password: string): MatrixFixture["steps"] {
  return [step("username-step", user), step("password-step", password)];
}

const user = (attrs: string) => `<input data-role="username" ${attrs}>`;
const pass = (attrs: string) => `<input data-role="password" type="password" ${attrs}>`;
const ignore = (attrs: string) => `<input data-role="ignore" ${attrs}>`;

const googleForm = combined(
  user(`type="text" name="identifier" id="identifierId" autocomplete="username"`),
  pass(`name="hiddenPassword"`),
);
const microsoftForm = combined(
  user(
    `type="email" name="loginfmt" id="i0116" autocomplete="username webauthn" placeholder="Email, phone, or Skype"`,
  ),
  pass(`name="passwd" id="i0118"`),
);

export const extendedLoginPages: MatrixFixture[] = [
  {
    site: "招商银行",
    category: "Banks and payments",
    evidence: "fixture",
    steps: combined(
      user(`name="loginName" placeholder="用户名/卡号/一网通用户"`),
      pass(`name="password" placeholder="密码"`),
    ),
  },
  {
    site: "工商银行 web",
    category: "Banks and payments",
    evidence: "fixture",
    steps: combined(
      user(`name="logonCardNo" placeholder="请输入用户名/卡号/手机号"`),
      pass(`name="password" placeholder="请输入密码"`),
    ),
  },
  {
    site: "Stripe dashboard",
    category: "Banks and payments",
    evidence: "live",
    steps: combined(
      user(`type="email" name="email" id="email" aria-label="email input"`),
      pass(`name="password" id="old-password" autocomplete="current-password"`),
    ),
  },
  {
    site: "Wise",
    category: "Banks and payments",
    evidence: "live",
    steps: combined(
      user(`type="email" name="email" autocomplete="email webauthn"`),
      pass(`name="password" autocomplete="current-password"`),
    ),
  },
  {
    site: "拼多多商家后台",
    category: "E-commerce",
    evidence: "fixture",
    steps: combined(
      user(`name="username" placeholder="请输入账号名"`),
      pass(`name="password" placeholder="请输入密码"`),
    ),
  },
  {
    site: "抖店后台",
    category: "E-commerce",
    evidence: "live",
    note: "Loaded page is the SMS form. The code box is not a login field.",
    steps: [
      step(
        "username-step",
        `${user(`type="number" name="mobile" placeholder="手机号码"`)}${ignore(`type="number" name="mobilecaptcha" placeholder="验证码"`)}`,
      ),
    ],
  },
  {
    site: "有赞",
    category: "E-commerce",
    evidence: "fixture",
    steps: combined(
      user(`name="mobile" placeholder="请输入手机号"`),
      pass(`name="password" placeholder="请输入密码"`),
    ),
  },
  {
    site: "Shopify admin",
    category: "E-commerce",
    evidence: "fixture",
    steps: split(
      user(`type="email" name="account[email]" id="account_email" autocomplete="username"`),
      pass(`name="account[password]" id="account_password" autocomplete="current-password"`),
    ),
  },
  {
    site: "eBay",
    category: "E-commerce",
    evidence: "fixture",
    steps: combined(
      user(`name="userid" id="userid" placeholder="Email or username"`),
      pass(`name="pass" id="pass" placeholder="Password"`),
    ),
  },
  {
    site: "Azure",
    category: "Cloud and DevOps",
    evidence: "live",
    note: "Same login.microsoftonline.com form captured for Microsoft.",
    steps: microsoftForm,
  },
  {
    site: "Oracle Cloud",
    category: "Cloud and DevOps",
    evidence: "live",
    note: "Captured tenancy box. The site search on the same page is ignored.",
    steps: [
      step(
        "username-step",
        `${user(`name="rc63input" id="cloudAccountName"`)}${ignore(`type="text" name="q" id="u38searchinput" placeholder="Search"`)}`,
      ),
    ],
  },
  {
    site: "Oracle Cloud IDCS",
    category: "Cloud and DevOps",
    evidence: "fixture",
    note: "Identity-domain username and password after the tenancy step.",
    steps: combined(
      user(`name="username" id="idcs-signin-basic-signin-form-username" placeholder="User Name"`),
      pass(`name="password" id="idcs-signin-basic-signin-form-password" placeholder="Password"`),
    ),
  },
  {
    site: "Linode",
    category: "Cloud and DevOps",
    evidence: "live",
    steps: combined(
      user(`type="text" name="username" id="username"`),
      pass(`name="password" id="password"`),
    ),
  },
  {
    site: "Vultr",
    category: "Cloud and DevOps",
    evidence: "fixture",
    steps: combined(
      user(`name="username" placeholder="Email"`),
      pass(`name="password" placeholder="Password"`),
    ),
  },
  {
    site: "Hetzner",
    category: "Cloud and DevOps",
    evidence: "fixture",
    steps: combined(
      user(`name="_username" id="username" autocomplete="username"`),
      pass(`name="_password" id="password" autocomplete="current-password"`),
    ),
  },
  {
    site: "Heroku",
    category: "Cloud and DevOps",
    evidence: "live",
    steps: combined(
      user(`type="email" name="email" id="email" placeholder="Email address"`),
      pass(`name="password" id="password" autocomplete="off" placeholder="Password"`),
      ignore(`type="text" name="vendor-search-handler" placeholder="Search…"`),
    ),
  },
  {
    site: "Netlify",
    category: "Cloud and DevOps",
    evidence: "fixture",
    steps: split(
      user(`type="email" name="email" autocomplete="email" placeholder="Email"`),
      pass(`name="password" autocomplete="current-password" placeholder="Password"`),
    ),
  },
  {
    site: "Railway",
    category: "Cloud and DevOps",
    evidence: "fixture",
    steps: split(
      user(`type="email" name="email" placeholder="Email"`),
      pass(`name="password" placeholder="Password"`),
    ),
  },
  {
    site: "Render",
    category: "Cloud and DevOps",
    evidence: "fixture",
    steps: combined(
      user(`type="email" name="email" autocomplete="username"`),
      pass(`name="password" autocomplete="current-password"`),
    ),
  },
  {
    site: "Supabase",
    category: "Cloud and DevOps",
    evidence: "fixture",
    steps: combined(
      user(`type="email" name="email" autocomplete="email"`),
      pass(`name="password" autocomplete="current-password"`),
    ),
  },
  {
    site: "Firebase",
    category: "Cloud and DevOps",
    evidence: "live",
    note: "Console sign-in uses the accounts.google.com form captured for Google.",
    steps: googleForm,
  },
  {
    site: "MongoDB Atlas",
    category: "Cloud and DevOps",
    evidence: "fixture",
    steps: combined(
      user(`type="email" name="username" autocomplete="username"`),
      pass(`name="password" autocomplete="current-password"`),
    ),
  },
  {
    site: "Sentry",
    category: "Cloud and DevOps",
    evidence: "live",
    steps: combined(
      user(`type="email" name="email" placeholder="Email" autocomplete="email" aria-label="Email"`),
      pass(`name="password" placeholder="Password" autocomplete="current-password"`),
    ),
  },
  {
    site: "Datadog",
    category: "Cloud and DevOps",
    evidence: "fixture",
    steps: combined(
      user(`type="email" name="username" id="username"`),
      pass(`name="password" id="password"`),
    ),
  },
  {
    site: "New Relic",
    category: "Cloud and DevOps",
    evidence: "fixture",
    steps: combined(
      user(`type="email" name="login[email]" id="login_email"`),
      pass(`name="login[password]" id="login_password"`),
    ),
  },
  {
    site: "Bitbucket",
    category: "Cloud and DevOps",
    evidence: "live",
    note: "Atlassian account form, captured from bitbucket.org.",
    steps: combined(
      user(`type="email" name="username" placeholder="Enter your email" autocomplete="username"`),
      pass(
        `name="password" id="password" placeholder="Enter password" autocomplete="current-password"`,
      ),
    ),
  },
  {
    site: "Coding.net",
    category: "Cloud and DevOps",
    evidence: "fixture",
    steps: combined(
      user(`name="account" placeholder="手机/邮箱/用户名"`),
      pass(`name="password" placeholder="密码"`),
    ),
  },
  {
    site: "阿里云效",
    category: "Cloud and DevOps",
    evidence: "fixture",
    steps: combined(
      user(`name="account" placeholder="请输入手机号或邮箱"`),
      pass(`name="password" placeholder="请输入密码"`),
    ),
  },
  {
    site: "Tencent CODING",
    category: "Cloud and DevOps",
    evidence: "fixture",
    note: "Account form used by CODING. Coding.net is listed separately.",
    steps: combined(
      user(`type="text" name="email" placeholder="邮箱或用户名"`),
      pass(`name="password" placeholder="密码"`),
    ),
  },
  {
    site: "SonarQube",
    category: "Cloud and DevOps",
    evidence: "fixture",
    steps: combined(
      user(`name="login" id="login" placeholder="Login"`),
      pass(`name="password" id="password" placeholder="Password"`),
    ),
  },
  {
    site: "GitLab self-hosted",
    category: "Cloud and DevOps",
    evidence: "fixture",
    note: "Same field names as gitlab.com.",
    steps: combined(
      user(`name="user[login]" id="user_login" placeholder="Username or email"`),
      pass(`name="user[password]" id="user_password" placeholder="Password"`),
    ),
  },
  {
    site: "Gitea",
    category: "Cloud and DevOps",
    evidence: "live",
    steps: combined(
      user(`name="user_name" id="user_name"`),
      pass(`name="password" id="password" autocomplete="current-password"`),
    ),
  },
  {
    site: "Rancher",
    category: "Cloud and DevOps",
    evidence: "fixture",
    steps: combined(
      user(`name="username" placeholder="Username"`),
      pass(`name="password" placeholder="Password"`),
    ),
  },
  {
    site: "KubeSphere",
    category: "Cloud and DevOps",
    evidence: "fixture",
    steps: combined(
      user(`name="username" placeholder="用户名"`),
      pass(`name="password" placeholder="密码"`),
    ),
  },
  {
    site: "Argo CD",
    category: "Cloud and DevOps",
    evidence: "fixture",
    steps: combined(
      user(`name="username" autocomplete="username" placeholder="Username"`),
      pass(`name="password" autocomplete="current-password" placeholder="Password"`),
    ),
  },
  {
    site: "MinIO",
    category: "Cloud and DevOps",
    evidence: "fixture",
    steps: combined(
      user(`name="accessKey" id="accessKey" placeholder="Access Key"`),
      pass(`name="secretKey" id="secretKey" placeholder="Secret Key"`),
    ),
  },
  {
    site: "RabbitMQ",
    category: "Cloud and DevOps",
    evidence: "fixture",
    steps: combined(
      user(`name="username" placeholder="Username"`),
      pass(`name="password" placeholder="Password"`),
    ),
  },
  {
    site: "Kafka UI",
    category: "Cloud and DevOps",
    evidence: "fixture",
    steps: combined(
      user(`name="username" placeholder="Username"`),
      pass(`name="password" placeholder="Password"`),
    ),
  },
  {
    site: "Elastic Cloud",
    category: "Cloud and DevOps",
    evidence: "fixture",
    steps: combined(
      user(`type="email" name="email" autocomplete="username"`),
      pass(`name="password" autocomplete="current-password"`),
    ),
  },
  {
    site: "Nexus",
    category: "Cloud and DevOps",
    evidence: "fixture",
    steps: combined(user(`name="username" id="username"`), pass(`name="password" id="password"`)),
  },
  {
    site: "Artifactory",
    category: "Cloud and DevOps",
    evidence: "fixture",
    steps: combined(
      user(`name="user" id="username" placeholder="Username"`),
      pass(`name="password" id="password" placeholder="Password"`),
    ),
  },
  {
    site: "Apollo",
    category: "Cloud and DevOps",
    evidence: "fixture",
    steps: combined(
      user(`name="username" placeholder="用户名"`),
      pass(`name="password" placeholder="密码"`),
    ),
  },
  {
    site: "XXL-Job",
    category: "Cloud and DevOps",
    evidence: "fixture",
    steps: combined(
      user(`name="userName" placeholder="请输入登录账号"`),
      pass(`name="password" placeholder="请输入密码"`),
    ),
  },
  {
    site: "Yapi",
    category: "Cloud and DevOps",
    evidence: "fixture",
    steps: combined(
      user(`type="email" name="email" id="email" placeholder="Email"`),
      pass(`name="password" id="password" placeholder="密码"`),
    ),
  },
  {
    site: "Metabase",
    category: "Cloud and DevOps",
    evidence: "fixture",
    steps: combined(
      user(`name="username" placeholder="Email address"`),
      pass(`name="password" placeholder="Password"`),
    ),
  },
  {
    site: "Superset",
    category: "Cloud and DevOps",
    evidence: "fixture",
    steps: combined(user(`name="username" id="username"`), pass(`name="password" id="password"`)),
  },
  {
    site: "Jumpserver",
    category: "Cloud and DevOps",
    evidence: "fixture",
    steps: combined(
      user(`name="username" placeholder="用户名"`),
      pass(`name="password" placeholder="密码"`),
    ),
  },
  {
    site: "堡垒机",
    category: "Cloud and DevOps",
    evidence: "fixture",
    steps: combined(
      user(`name="username" placeholder="用户名"`),
      pass(`name="password" placeholder="密码"`),
    ),
  },
  {
    site: "Office 365",
    category: "Office and SaaS",
    evidence: "live",
    note: "Same login.microsoftonline.com form captured for Microsoft.",
    steps: microsoftForm,
  },
  {
    site: "Zoom",
    category: "Office and SaaS",
    evidence: "live",
    steps: combined(
      user(
        `type="text" name="account" id="email" aria-label="Enter email, Zoom Mail or phone number"`,
      ),
      pass(`name="password" autocomplete="off"`),
      ignore(`type="text" name="vendor-search-handler" placeholder="Search..."`),
    ),
  },
  {
    site: "Teams web",
    category: "Office and SaaS",
    evidence: "live",
    note: "Same login.microsoftonline.com form captured for Microsoft.",
    steps: microsoftForm,
  },
  {
    site: "Figma",
    category: "Office and SaaS",
    evidence: "live",
    steps: combined(
      user(`type="email" name="email" id="email" autocomplete="username"`),
      pass(`name="password" id="current-password" autocomplete="current-password"`),
    ),
  },
  {
    site: "Canva",
    category: "Office and SaaS",
    evidence: "fixture",
    steps: split(
      user(`type="text" name="email" placeholder="Email or phone"`),
      pass(`name="password" placeholder="Password"`),
    ),
  },
  {
    site: "Trello",
    category: "Office and SaaS",
    evidence: "live",
    note: "Atlassian account form, captured from trello.com.",
    steps: combined(
      user(`type="email" name="username" placeholder="Enter your email" autocomplete="username"`),
      pass(
        `name="password" id="password" placeholder="Enter password" autocomplete="current-password"`,
      ),
    ),
  },
  {
    site: "Asana",
    category: "Office and SaaS",
    evidence: "fixture",
    steps: split(
      user(`type="email" name="e" placeholder="name@company.com"`),
      pass(`name="password" placeholder="Password"`),
    ),
  },
  {
    site: "Monday",
    category: "Office and SaaS",
    evidence: "fixture",
    steps: combined(
      user(`type="email" name="user[email]" id="user_email"`),
      pass(`name="user[password]" id="user_password"`),
    ),
  },
  {
    site: "ClickUp",
    category: "Office and SaaS",
    evidence: "fixture",
    steps: combined(
      user(`type="email" name="email" placeholder="Email"`),
      pass(`name="password" placeholder="Password"`),
    ),
  },
  {
    site: "Airtable",
    category: "Office and SaaS",
    evidence: "fixture",
    steps: combined(
      user(`type="email" name="email" autocomplete="email"`),
      pass(`name="password" autocomplete="current-password"`),
    ),
  },
  {
    site: "金山文档",
    category: "Office and SaaS",
    evidence: "fixture",
    steps: split(
      user(`type="tel" name="phone" placeholder="手机号"`),
      pass(`name="password" placeholder="密码"`),
    ),
  },
  {
    site: "腾讯文档",
    category: "Office and SaaS",
    evidence: "fixture",
    steps: split(
      user(`type="text" name="phone" placeholder="请输入手机号"`),
      pass(`name="password" placeholder="请输入密码"`),
    ),
  },
  {
    site: "石墨",
    category: "Office and SaaS",
    evidence: "fixture",
    steps: split(
      user(`type="text" name="account" placeholder="输入手机号或邮箱"`),
      pass(`name="password" placeholder="密码"`),
    ),
  },
  {
    site: "语雀",
    category: "Office and SaaS",
    evidence: "fixture",
    steps: combined(
      user(`name="login" placeholder="手机号或邮箱"`),
      pass(`name="password" placeholder="密码"`),
    ),
  },
  {
    site: "印象笔记",
    category: "Office and SaaS",
    evidence: "fixture",
    steps: combined(
      user(`name="username" id="username" placeholder="手机号/邮箱/用户名"`),
      pass(`name="password" id="password" placeholder="密码"`),
    ),
  },
  {
    site: "企业邮箱 exmail.qq.com",
    category: "Office and SaaS",
    evidence: "live",
    note: "Phone and mailbox account boxes were on the loaded page. The SMS code is not a login field.",
    steps: [
      step(
        "username-step",
        `${user(`type="text" name="mobile" id="mobile" placeholder="输入手机号码"`)}${user(`type="text" name="inputuin" id="inputuin" placeholder="邮箱账号/管理员账号"`)}${ignore(`type="text" name="phone_vc" id="sms_token" placeholder="输入验证码"`)}`,
      ),
    ],
  },
  {
    site: "阿里企业邮箱",
    category: "Office and SaaS",
    evidence: "fixture",
    steps: combined(
      user(`name="email" placeholder="请输入邮箱账号"`),
      pass(`name="password" placeholder="请输入密码"`),
    ),
  },
  {
    site: "Instagram",
    category: "Social and media",
    evidence: "live",
    steps: combined(
      user(`type="text" name="email" autocomplete="username webauthn"`),
      pass(`name="pass"`),
    ),
  },
  {
    site: "TikTok",
    category: "Social and media",
    evidence: "fixture",
    steps: combined(
      user(`name="username" placeholder="Email or username"`),
      pass(`name="password" placeholder="Password"`),
    ),
  },
  {
    site: "YouTube",
    category: "Social and media",
    evidence: "live",
    note: "Sign-in uses the accounts.google.com form captured for Google.",
    steps: googleForm,
  },
  {
    site: "Telegram web",
    category: "Social and media",
    evidence: "fixture",
    note: "The one-time code is not a login field.",
    steps: [
      step(
        "username-step",
        `${user(`type="tel" autocomplete="tel"`)}${ignore(`type="tel" autocomplete="one-time-code" placeholder="Code"`)}`,
      ),
    ],
  },
  {
    site: "小红书",
    category: "Social and media",
    evidence: "fixture",
    steps: combined(
      user(`type="tel" name="phone" placeholder="请输入手机号"`),
      pass(`name="password" placeholder="请输入密码"`),
    ),
  },
  {
    site: "抖音",
    category: "Social and media",
    evidence: "fixture",
    steps: combined(
      user(`type="tel" name="mobile" placeholder="请输入手机号"`),
      pass(`name="password" placeholder="请输入密码"`),
    ),
  },
  {
    site: "快手",
    category: "Social and media",
    evidence: "fixture",
    steps: combined(
      user(`type="tel" name="phone" placeholder="请输入手机号"`),
      pass(`name="password" placeholder="请输入密码"`),
    ),
  },
  {
    site: "豆瓣",
    category: "Social and media",
    evidence: "fixture",
    steps: combined(
      user(`name="username" placeholder="手机号 / 邮箱"`),
      pass(`name="password" placeholder="密码"`),
    ),
  },
  {
    site: "头条号",
    category: "Social and media",
    evidence: "fixture",
    steps: combined(
      user(`name="account" placeholder="手机号/邮箱"`),
      pass(`name="password" placeholder="密码"`),
    ),
  },
  {
    site: "GoDaddy",
    category: "Domains and hosting",
    evidence: "fixture",
    note: "The live host returned Access Denied, so this row stays on saved markup.",
    steps: combined(
      user(`name="username" id="username" autocomplete="username"`),
      pass(`name="password" id="password" autocomplete="current-password"`),
    ),
  },
  {
    site: "Namecheap",
    category: "Domains and hosting",
    evidence: "live",
    steps: combined(
      user(`name="LoginUserName" placeholder="Username"`),
      pass(`name="LoginPassword" id="gb-signin-password-input" placeholder="Password"`),
      ignore(`type="search" placeholder="Search Namecheap"`),
    ),
  },
  {
    site: "万网 / 阿里云域名",
    category: "Domains and hosting",
    evidence: "fixture",
    note: "Domain console uses the Aliyun account form.",
    steps: combined(
      user(`name="username" placeholder="登录名"`),
      pass(`name="password" placeholder="请输入密码"`),
    ),
  },
  {
    site: "DNSPod",
    category: "Domains and hosting",
    evidence: "fixture",
    steps: combined(
      user(`name="loginName" placeholder="邮箱/手机号"`),
      pass(`name="password" placeholder="密码"`),
    ),
  },
  {
    site: "西部数码",
    category: "Domains and hosting",
    evidence: "fixture",
    steps: combined(
      user(`name="username" placeholder="用户名/邮箱"`),
      pass(`name="password" placeholder="密码"`),
    ),
  },
  {
    site: "WordPress wp-login",
    category: "CMS and admin",
    evidence: "live",
    note: "login.wordpress.org. The fields have no autocomplete attribute.",
    steps: combined(
      user(`type="text" name="log" id="user_login"`),
      pass(`name="pwd" id="user_pass"`),
    ),
  },
  {
    site: "Discuz",
    category: "CMS and admin",
    evidence: "fixture",
    steps: combined(
      user(`name="username" placeholder="用户名"`),
      pass(`name="password" placeholder="密码"`),
    ),
  },
  {
    site: "Joomla",
    category: "CMS and admin",
    evidence: "fixture",
    steps: combined(
      user(`name="username" id="mod-login-username"`),
      pass(`name="passwd" id="mod-login-password"`),
    ),
  },
  {
    site: "Drupal",
    category: "CMS and admin",
    evidence: "fixture",
    steps: combined(user(`name="name" id="edit-name"`), pass(`name="pass" id="edit-pass"`)),
  },
  {
    site: "Ghost",
    category: "CMS and admin",
    evidence: "fixture",
    steps: combined(
      user(`type="email" name="identification" autocomplete="username"`),
      pass(`name="password" autocomplete="current-password"`),
    ),
  },
];

export const nativeBasicAuthPages: BasicAuthPage[] = [
  "Prometheus",
  "Alertmanager",
  "Elasticsearch",
  "Nginx",
  "Traefik",
  "Caddy",
  "Generic intranet basic auth",
].map((site) => ({
  site,
  category: "HTTP basic auth" as const,
  evidence: "fixture" as const,
  note: basicAuthNote,
}));
