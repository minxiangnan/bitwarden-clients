import { readFileSync, writeFileSync } from "fs";
import { join } from "path";

const root = join(import.meta.dirname, "../../..");
const commonSrc = readFileSync(
  join(root, "apps/browser/src/autofill/utils/common-login-pages.spec.ts"),
  "utf8",
);
const extendedSrc = readFileSync(
  join(root, "apps/browser/src/autofill/utils/extended-login-pages.ts"),
  "utf8",
);

const commonCategory = {
  Google: "Identity",
  "Microsoft, Outlook, and Azure portal": "Identity",
  "Apple ID": "Identity",
  "AWS console root": "Cloud and DevOps",
  "AWS IAM": "Cloud and DevOps",
  GCP: "Cloud and DevOps",
  Cloudflare: "Cloud and DevOps",
  Facebook: "Social and media",
  "X / Twitter": "Social and media",
  LinkedIn: "Social and media",
  Amazon: "E-commerce",
  PayPal: "Banks and payments",
  Netflix: "Social and media",
  Dropbox: "Office and SaaS",
  Slack: "Office and SaaS",
  Discord: "Social and media",
  Notion: "Office and SaaS",
  "Atlassian / Jira": "Office and SaaS",
  "Docker Hub": "Cloud and DevOps",
  npm: "Cloud and DevOps",
  Vercel: "Cloud and DevOps",
  DigitalOcean: "Cloud and DevOps",
  Reddit: "Social and media",
  "Stack Overflow": "Cloud and DevOps",
  OpenAI: "Cloud and DevOps",
  "QQ / 腾讯邮箱 iframe": "China mail and social",
  微信公众平台: "China mail and social",
  "163 / 126 网易邮箱 iframe": "China mail and social",
  "阿里云 main": "Cloud and DevOps",
  "阿里云 RAM": "Cloud and DevOps",
  淘宝: "E-commerce",
  支付宝: "Banks and payments",
  京东: "E-commerce",
  百度: "China mail and social",
  "腾讯云 main": "Cloud and DevOps",
  "腾讯云 subAccount": "Cloud and DevOps",
  "华为云 IAM": "Cloud and DevOps",
  火山引擎: "Cloud and DevOps",
  七牛: "Cloud and DevOps",
  又拍云: "Cloud and DevOps",
  Gitee: "Cloud and DevOps",
  CSDN: "China mail and social",
  知乎: "China mail and social",
  微博: "China mail and social",
  B站: "China mail and social",
  飞书: "Office and SaaS",
  钉钉管理后台: "Office and SaaS",
  企业微信管理后台: "Office and SaaS",
  宝塔面板: "Self-hosted admin",
  "1Panel": "Self-hosted admin",
  Grafana: "Self-hosted admin",
  Jenkins: "Self-hosted admin",
  Harbor: "Self-hosted admin",
  Nacos: "Self-hosted admin",
  Zabbix: "Self-hosted admin",
  Kibana: "Self-hosted admin",
  Portainer: "Self-hosted admin",
  phpMyAdmin: "Self-hosted admin",
  "router admin": "Self-hosted admin",
  "raw-IP intranet form": "Self-hosted admin",
  "Microsoft loginfmt while it is still type=text": "Identity",
};

function blocks(source) {
  return source.split(/\n  \{\n/).slice(1);
}

function field(block, name) {
  const match = block.match(new RegExp(`${name}: "([^"]*)"`));
  return match ? match[1] : "";
}

function kinds(block) {
  const found = [...block.matchAll(/kind: "([^"]+)"|step\(\s*"([^"]+)"/g)].map(
    (match) => match[1] || match[2],
  );
  if (found.length > 0) {
    return found;
  }
  if (/\bcombined\(/.test(block) || /steps:\s*(?:googleForm|microsoftForm)/.test(block)) {
    return ["combined"];
  }
  if (/\bsplit\(/.test(block)) {
    return ["username-step", "password-step"];
  }
  return found;
}

function fillFor(kindList, basic) {
  if (basic) {
    return "Challenge, one eligible login";
  }
  if (kindList.length > 0 && kindList.every((kind) => kind === "username-step")) {
    return "Username step";
  }
  return "Pass";
}

function promptFor(kindList, basic) {
  if (basic) {
    return { save: "Unavailable", update: "Unavailable" };
  }
  const hasPassword = kindList.some((kind) => kind === "combined" || kind === "password-step");
  if (!hasPassword) {
    return { save: "Password step", update: "Password step" };
  }
  return { save: "Pass", update: "Pass" };
}

const rows = [];

for (const block of blocks(commonSrc)) {
  const site = field(block, "site");
  if (!site || !commonCategory[site]) {
    continue;
  }
  const prompt = promptFor(kinds(block), false);
  rows.push({
    site,
    category: commonCategory[site],
    icon: "Pass",
    fill: fillFor(kinds(block), false),
    save: prompt.save,
    update: prompt.update,
    evidence: field(block, "evidence"),
    note: "",
  });
}

for (const block of blocks(extendedSrc)) {
  const site = field(block, "site");
  const category = field(block, "category");
  if (!site || !category || category === "HTTP basic auth") {
    continue;
  }
  const prompt = promptFor(kinds(block), false);
  rows.push({
    site,
    category,
    icon: "Pass",
    fill: fillFor(kinds(block), false),
    save: prompt.save,
    update: prompt.update,
    evidence: field(block, "evidence"),
    note: field(block, "note"),
  });
}

const basicNames = [
  "Prometheus",
  "Alertmanager",
  "Elasticsearch",
  "Nginx",
  "Traefik",
  "Caddy",
  "Generic intranet basic auth",
];
for (const site of basicNames) {
  rows.push({
    site,
    category: "HTTP basic auth",
    icon: "Unavailable",
    fill: "Challenge, one eligible login",
    save: "Unavailable",
    update: "Unavailable",
    evidence: "fixture",
    note: "Native browser dialog. No HTML input, so the inline key is not drawn.",
  });
}

const extras = [
  [
    "GitHub",
    "Cloud and DevOps",
    "Pass",
    "Pass",
    "Pass",
    "Pass",
    "live",
    "login and password captured from github.com/login.",
  ],
  [
    "GitLab",
    "Cloud and DevOps",
    "Pass",
    "Pass",
    "Pass",
    "Pass",
    "fixture",
    "gitlab.com was behind a challenge during this run. Field names match the self-hosted row.",
  ],
  [
    "Tencent sub-account with s_url",
    "Cloud and DevOps",
    "Pass",
    "Pass",
    "Pass",
    "Pass",
    "live",
    "Same sub-account fields as the page without s_url.",
  ],
  [
    "Tencent sub-account password still type=text",
    "Cloud and DevOps",
    "Pass",
    "Pass",
    "Pass",
    "Pass",
    "live",
    "Placeholder 请输入登录密码 before the type flips. The save prompt reads that text box.",
  ],
  ["Generic two-step login", "Identity", "Pass", "Pass", "Pass", "Pass", "fixture", ""],
  [
    "Generic iframe login",
    "Self-hosted admin",
    "Pass",
    "Pass",
    "Pass",
    "Pass",
    "fixture",
    "Trigger script is all_frames in both manifests. The bar is drawn in the top frame.",
  ],
  [
    "Open shadow DOM, including a late attach",
    "Self-hosted admin",
    "Pass",
    "Pass",
    "Pass",
    "Pass",
    "fixture",
    "A closed shadow root is still not visible.",
  ],
  [
    "Change password (old / new / confirm)",
    "Identity",
    "—",
    "—",
    "—",
    "Pass",
    "fixture",
    "Update lists the logins whose current password is the old one. Otherwise every login with a different password can be picked.",
  ],
  [
    "确认密码",
    "Identity",
    "No login key",
    "Not the fill target",
    "—",
    "—",
    "fixture",
    "Negative check. A confirm-password box is not the login password.",
  ],
];
for (const [site, category, icon, fill, save, update, evidence, note] of extras) {
  rows.push({ site, category, icon, fill, save, update, evidence, note });
}

const negatives = [
  [
    "claude.ai settings search",
    "Not a login",
    "No login key",
    "Not a fill target",
    "—",
    "—",
    "fixture",
    "Settings page. Placeholder 搜索, and the box sits in role=search. No password and no login signal.",
  ],
  [
    "GitHub search",
    "Not a login",
    "No login key",
    "Not a fill target",
    "—",
    "—",
    "fixture",
    "Header search. name=q is a whole token. The login form on /login is a separate row.",
  ],
  [
    "Tencent Cloud console search",
    "Not a login",
    "No login key",
    "Not a fill target",
    "—",
    "—",
    "fixture",
    "Console product search, type=search, placeholder 搜索. The sub-account login is a separate row.",
  ],
  [
    "JD search",
    "Not a login",
    "No login key",
    "Not a fill target",
    "—",
    "—",
    "fixture",
    "Storefront search. Placeholder 搜索. The login form is a separate row.",
  ],
  [
    "Taobao search",
    "Not a login",
    "No login key",
    "Not a fill target",
    "—",
    "—",
    "fixture",
    "Storefront search. name=q and placeholder 搜索. The login form is a separate row.",
  ],
  [
    "Baidu search",
    "Not a login",
    "No login key",
    "Not a fill target",
    "—",
    "—",
    "fixture",
    "Homepage search name=wd id=kw. No password and no login signal, so the key stays hidden.",
  ],
  [
    "Comment box",
    "Not a login",
    "No login key",
    "Not a fill target",
    "—",
    "—",
    "fixture",
    "placeholder 写评论. A comment is not an account name.",
  ],
  [
    "Settings text with no login signal",
    "Not a login",
    "No login key",
    "Not a fill target",
    "—",
    "—",
    "fixture",
    "A display-name box on a settings page. No password, no autocomplete, no 账号/邮箱/手机.",
  ],
];
for (const [site, category, icon, fill, save, update, evidence, note] of negatives) {
  rows.push({ site, category, icon, fill, save, update, evidence, note });
}

const order = [
  "Identity",
  "Banks and payments",
  "E-commerce",
  "Cloud and DevOps",
  "Office and SaaS",
  "Social and media",
  "China mail and social",
  "Domains and hosting",
  "CMS and admin",
  "Self-hosted admin",
  "HTTP basic auth",
  "Not a login",
];

rows.sort((left, right) => order.indexOf(left.category) - order.indexOf(right.category));

function csvCell(value) {
  const text = String(value ?? "");
  if (/[",\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function rowCsv(row) {
  return [row.site, row.category, row.icon, row.fill, row.save, row.update, row.evidence, row.note]
    .map(csvCell)
    .join(",");
}
const csvBody = [
  "Site,Category,Icon,Fill,Save on first login,Update on changed password,Evidence,Note",
  ...rows.map(rowCsv),
].join("\n");
writeFileSync(join(root, "docs/zh-authenticator-login-matrix.csv"), `${csvBody}\n`);

const live = rows.filter((row) => row.evidence === "live").length;
const lines = [];
lines.push("# 登录页回归矩阵");
lines.push("");
lines.push(
  `共 ${rows.length} 行。其中 ${live} 行的字段来自这次或上一版实际打开的页面，其余是夹具。`,
);
lines.push("");
lines.push(
  "钥匙、填充、首次保存和改密更新都在单元测试里断言。`live` 表示测试用的是抓到的真实字段。扩展未登录时不会画橙色钥匙，所以这些行不是钥匙截图。",
);
lines.push("");
lines.push(
  "「首次保存」是这个用户名还没有登录项时出现「保存」。「改密更新」是同一网站、同一用户名、密码不同时出现「更新密码」。密码在点提交、点按钮或按回车时立刻读走，不等 2 秒轮询。页面马上跳走或把表单从页面里删掉，用的也是这一下读到的值。只有用户名、还没有密码框的步骤写成 Password step：用户名先记下，密码那一步再提示。",
);
lines.push("");
lines.push(
  "用户名这一步还没有密码框时，要有登录信号才挂钥匙：`autocomplete=username/email`、类型是邮箱或电话、name/id/label 含 user/login/email/账号/手机/邮箱，或这个框在登录/注册表单里。页面上唯一的普通文本框不再默认挂钥匙；证据不足时不显示。页面上已经有密码框时，靠近密码的那个文本框是填充目标；旁边的账号或租户框有自己的钥匙，但不会被当成第二个用户名。验证码（含「验证码」和 `one-time-code`）、搜索框（`type=search`、`role=search`、祖先 `role=search`、placeholder/aria-label/name/id 含 搜索/查找/search/filter/query，或 name/id 整个词是 `q`）、设置页文本框和评论框都不是登录框。",
);
lines.push("");
lines.push(
  "HTTP 基本认证是浏览器自己的对话框，页面里没有输入框，行内钥匙无法画上去。扩展仍可通过 `webRequest.onAuthRequired` 回答挑战：恰好一条登录项匹配，每条网址都选了明确的匹配方式，没有主密码二次验证，并且全局或该登录项打开了 HTTP 身份验证。这种对话框不会走页面上的保存或更新提示。",
);
lines.push("");
for (const category of order) {
  const group = rows.filter((row) => row.category === category);
  if (group.length === 0) {
    continue;
  }
  lines.push(`## ${category}`);
  lines.push("");
  lines.push(
    "| Site | Icon | Fill | Save on first login | Update on changed password | Evidence | Note |",
  );
  lines.push("| --- | --- | --- | --- | --- | --- | --- |");
  for (const row of group) {
    const note = row.note.replace(/\|/g, "/");
    lines.push(
      `| ${row.site} | ${row.icon} | ${row.fill} | ${row.save} | ${row.update} | ${row.evidence} | ${note} |`,
    );
  }
  lines.push("");
}
writeFileSync(join(root, "docs/zh-authenticator-login-matrix.md"), lines.join("\n"));
console.log(`rows ${rows.length} live ${live}`);
const missing = blocks(commonSrc)
  .map((block) => field(block, "site"))
  .filter((site) => site && !commonCategory[site]);
if (missing.length > 0) {
  console.log("uncategorized", missing);
  process.exit(1);
}
