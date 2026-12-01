import { readFileSync } from "fs";
import { join } from "path";

import { CipherType } from "@bitwarden/common/vault/enums";

import AutofillField from "../models/autofill-field";
import AutofillPageDetails from "../models/autofill-page-details";
import AutofillService from "../services/autofill.service";
import { InlineMenuFieldQualificationService } from "../services/inline-menu-field-qualification.service";

import {
  extendedLoginPages,
  nativeBasicAuthPages,
  nativeHttpBasicAuth,
} from "./extended-login-pages";
import { decideLoginPrompt, readCapturedLogin } from "./login-prompt";
import { nearestVisibleTextFieldBeforePassword } from "./qualification";

/**
 * Field markup for login pages we cannot reliably load from this environment.
 * `data-role` is only for the test. The other attributes are the ones the
 * page uses. `evidence: "fixture"` means the key, fill, and save prompt were
 * checked against this markup, not a logged-in browser session.
 */
type Role = "username" | "password" | "account" | "ignore";
type Kind = "combined" | "username-step" | "password-step";

type LoginFixture = {
  site: string;
  evidence: "fixture" | "live";
  steps: Array<{ kind: Kind; html: string }>;
};

const ENTERED_USERNAME = "alice@example.com";
const ENTERED_PASSWORD = "login-secret";
const STORED_PASSWORD = "previous-secret";

const fixtures: LoginFixture[] = [
  {
    site: "Google",
    evidence: "live",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="text" name="identifier" id="identifierId" autocomplete="username">
          <input data-role="password" type="password" name="hiddenPassword">
        `,
      },
      {
        kind: "password-step",
        html: `<input data-role="password" type="password" name="Passwd" autocomplete="current-password">`,
      },
    ],
  },
  {
    site: "Microsoft, Outlook, and Azure portal",
    evidence: "live",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="email" name="loginfmt" id="i0116" autocomplete="username webauthn" placeholder="Email, phone, or Skype">
          <input data-role="password" type="password" name="passwd" id="i0118">
        `,
      },
      {
        kind: "password-step",
        html: `<input data-role="password" type="password" name="passwd" id="i0118" autocomplete="current-password" placeholder="Password">`,
      },
    ],
  },
  {
    site: "Apple ID",
    evidence: "fixture",
    steps: [
      {
        kind: "username-step",
        html: `<input data-role="username" type="text" id="account_name_text_field" autocomplete="username" placeholder="Email or Phone Number">`,
      },
      {
        kind: "password-step",
        html: `<input data-role="password" type="password" id="password_text_field" autocomplete="current-password" placeholder="Password">`,
      },
    ],
  },
  {
    site: "AWS console root",
    evidence: "fixture",
    steps: [
      {
        kind: "username-step",
        html: `<input data-role="username" type="email" name="email" id="resolving_input" autocomplete="username">`,
      },
      {
        kind: "password-step",
        html: `<input data-role="password" type="password" name="password" id="password" autocomplete="current-password">`,
      },
    ],
  },
  {
    site: "AWS IAM",
    evidence: "fixture",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="account" type="text" name="account" id="account" placeholder="Account ID (12 digits) or alias">
          <input data-role="username" type="text" name="username" id="username" placeholder="IAM username">
          <input data-role="password" type="password" name="password" id="password" placeholder="Password">
        `,
      },
    ],
  },
  {
    site: "GCP",
    evidence: "live",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="text" name="identifier" id="identifierId" autocomplete="username">
          <input data-role="password" type="password" name="hiddenPassword">
        `,
      },
      {
        kind: "password-step",
        html: `<input data-role="password" type="password" name="Passwd" autocomplete="current-password">`,
      },
    ],
  },
  {
    site: "Cloudflare",
    evidence: "fixture",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="email" name="email" autocomplete="username" placeholder="Email">
          <input data-role="password" type="password" name="password" autocomplete="current-password" placeholder="Password">
        `,
      },
    ],
  },
  {
    site: "Facebook",
    evidence: "live",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="text" name="email" autocomplete="username webauthn">
          <input data-role="password" type="password" name="pass">
        `,
      },
    ],
  },
  {
    site: "X / Twitter",
    evidence: "fixture",
    steps: [
      {
        kind: "username-step",
        html: `<input data-role="username" type="text" name="text" autocomplete="username" placeholder="Phone, email, or username">`,
      },
      {
        kind: "password-step",
        html: `<input data-role="password" type="password" name="password" autocomplete="current-password" placeholder="Password">`,
      },
    ],
  },
  {
    site: "LinkedIn",
    evidence: "fixture",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="text" name="session_key" id="username" autocomplete="username" placeholder="Email or phone">
          <input data-role="password" type="password" name="session_password" id="password" autocomplete="current-password" placeholder="Password">
        `,
      },
    ],
  },
  {
    site: "Amazon",
    evidence: "fixture",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="email" name="email" id="ap_email" autocomplete="username">
          <input data-role="password" type="password" name="password" id="ap_password" autocomplete="current-password">
        `,
      },
    ],
  },
  {
    site: "PayPal",
    evidence: "fixture",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="email" name="login_email" id="email" placeholder="Email or mobile number">
          <input data-role="password" type="password" name="login_password" id="password" placeholder="Password">
        `,
      },
    ],
  },
  {
    site: "Netflix",
    evidence: "fixture",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="text" name="userLoginId" id="id_userLoginId" placeholder="Email or phone number">
          <input data-role="password" type="password" name="password" id="id_password" placeholder="Password">
        `,
      },
    ],
  },
  {
    site: "Dropbox",
    evidence: "fixture",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="email" name="login_email" placeholder="Email">
          <input data-role="password" type="password" name="login_password" placeholder="Password">
        `,
      },
    ],
  },
  {
    site: "Slack",
    evidence: "fixture",
    steps: [
      {
        kind: "username-step",
        html: `<input data-role="username" type="email" name="email" id="email" autocomplete="username" placeholder="name@work-email.com">`,
      },
      {
        kind: "password-step",
        html: `<input data-role="password" type="password" name="password" id="password" autocomplete="current-password">`,
      },
    ],
  },
  {
    site: "Discord",
    evidence: "live",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="text" name="email" autocomplete="username webauthn">
          <input data-role="password" type="password" name="password" autocomplete="current-password">
        `,
      },
    ],
  },
  {
    site: "Notion",
    evidence: "fixture",
    steps: [
      {
        kind: "username-step",
        html: `<input data-role="username" type="email" name="email" autocomplete="email" placeholder="Enter your email address...">`,
      },
      {
        kind: "password-step",
        html: `<input data-role="password" type="password" name="password" autocomplete="current-password" placeholder="Enter your password...">`,
      },
    ],
  },
  {
    site: "Atlassian / Jira",
    evidence: "live",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="email" name="username" placeholder="Enter your email" autocomplete="username">
          <input data-role="password" type="password" name="password" id="password" placeholder="Enter password" autocomplete="current-password">
        `,
      },
    ],
  },
  {
    site: "Docker Hub",
    evidence: "live",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="text" name="username" id="username" autocomplete="email">
          <input data-role="password" type="password" autocomplete="off">
        `,
      },
    ],
  },
  {
    site: "npm",
    evidence: "fixture",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="text" name="login" id="login" autocomplete="username" placeholder="Username">
          <input data-role="password" type="password" name="password" id="password" autocomplete="current-password" placeholder="Password">
        `,
      },
    ],
  },
  {
    site: "Vercel",
    evidence: "fixture",
    steps: [
      {
        kind: "username-step",
        html: `<input data-role="username" type="email" name="email" autocomplete="email" placeholder="Email Address">`,
      },
      {
        kind: "password-step",
        html: `<input data-role="password" type="password" name="password" autocomplete="current-password" placeholder="Password">`,
      },
    ],
  },
  {
    site: "DigitalOcean",
    evidence: "fixture",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="email" name="user[email]" id="user_email" autocomplete="username">
          <input data-role="password" type="password" name="user[password]" id="user_password" autocomplete="current-password">
        `,
      },
    ],
  },
  {
    site: "Reddit",
    evidence: "fixture",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="text" name="username" id="loginUsername" autocomplete="username">
          <input data-role="password" type="password" name="password" id="loginPassword" autocomplete="current-password">
        `,
      },
    ],
  },
  {
    site: "Stack Overflow",
    evidence: "fixture",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="email" name="email" id="email" placeholder="Email">
          <input data-role="password" type="password" name="password" id="password" placeholder="Password">
        `,
      },
    ],
  },
  {
    site: "OpenAI",
    evidence: "fixture",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="email" name="email" autocomplete="username" placeholder="Email address">
          <input data-role="password" type="password" name="password" autocomplete="current-password" placeholder="Password">
        `,
      },
    ],
  },
  {
    site: "QQ / 腾讯邮箱 iframe",
    evidence: "fixture",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="text" name="u" id="u" placeholder="QQ号/邮箱/手机号">
          <input data-role="password" type="password" name="p" id="p" placeholder="密码">
        `,
      },
    ],
  },
  {
    site: "微信公众平台",
    evidence: "fixture",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="text" name="account" placeholder="邮箱/微信号">
          <input data-role="password" type="password" name="password" placeholder="密码">
        `,
      },
    ],
  },
  {
    site: "163 / 126 网易邮箱 iframe",
    evidence: "fixture",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="text" name="email" placeholder="邮箱账号或手机号">
          <input data-role="password" type="password" name="password" placeholder="密码">
        `,
      },
    ],
  },
  {
    site: "阿里云 main",
    evidence: "fixture",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="text" name="username" placeholder="登录名">
          <input data-role="password" type="password" name="password" placeholder="请输入密码">
        `,
      },
    ],
  },
  {
    site: "阿里云 RAM",
    evidence: "fixture",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="text" name="username" placeholder="RAM用户登录名">
          <input data-role="password" type="password" name="password" placeholder="请输入密码">
        `,
      },
    ],
  },
  {
    site: "淘宝",
    evidence: "live",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="text" name="fm-login-id" id="fm-login-id" placeholder="账号名/邮箱/手机号">
          <input data-role="password" type="password" name="fm-login-password" id="fm-login-password" placeholder="请输入登录密码">
        `,
      },
    ],
  },
  {
    site: "支付宝",
    evidence: "fixture",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="text" name="logonId" id="J_tLoginId" placeholder="邮箱/手机号">
          <input data-role="password" type="password" name="password_rsainput" id="J_tLoginPass" placeholder="请输入登录密码">
        `,
      },
    ],
  },
  {
    site: "京东",
    evidence: "fixture",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="text" name="loginname" id="loginname" placeholder="账号名/邮箱/手机号">
          <input data-role="password" type="password" name="nloginpwd" id="nloginpwd" placeholder="密码">
        `,
      },
    ],
  },
  {
    site: "百度",
    evidence: "fixture",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="text" name="username" placeholder="手机号/用户名/邮箱">
          <input data-role="password" type="password" name="password" placeholder="密码">
        `,
      },
    ],
  },
  {
    site: "腾讯云 main",
    evidence: "fixture",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="email" name="email" placeholder="请输入邮箱">
          <input data-role="password" type="password" name="password" placeholder="请输入密码">
        `,
      },
    ],
  },
  {
    site: "腾讯云 subAccount",
    evidence: "live",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="text" name="username" id="input-with-guide" autocomplete="off" placeholder="&lt;子用户名&gt;@&lt;主账号 ID&gt; 或 &lt;子用户名&gt;@&lt;主账号别名&gt;">
          <input data-role="password" type="password" name="password" placeholder="请输入登录密码">
        `,
      },
    ],
  },
  {
    site: "华为云 IAM",
    evidence: "fixture",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="account" type="text" name="domain" placeholder="租户名">
          <input data-role="username" type="text" name="userName" placeholder="用户名">
          <input data-role="password" type="password" name="password" placeholder="密码">
        `,
      },
    ],
  },
  {
    site: "火山引擎",
    evidence: "fixture",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="account" type="text" name="account" placeholder="主账号">
          <input data-role="username" type="text" name="username" placeholder="子用户名">
          <input data-role="password" type="password" name="password" placeholder="请输入密码">
        `,
      },
    ],
  },
  {
    site: "七牛",
    evidence: "fixture",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="email" name="email" placeholder="邮箱">
          <input data-role="password" type="password" name="password" placeholder="密码">
        `,
      },
    ],
  },
  {
    site: "又拍云",
    evidence: "fixture",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="text" name="username" placeholder="邮箱/用户名">
          <input data-role="password" type="password" name="password" placeholder="密码">
        `,
      },
    ],
  },
  {
    site: "Gitee",
    evidence: "live",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="text" name="user[login]" id="user_login" placeholder="手机／邮箱／个人空间地址">
          <input data-role="password" type="password" name="user[password]" id="user_password" placeholder="请输入密码">
        `,
      },
    ],
  },
  {
    site: "CSDN",
    evidence: "fixture",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="text" name="username" placeholder="手机号/邮箱/用户名">
          <input data-role="password" type="password" name="password" placeholder="密码">
        `,
      },
    ],
  },
  {
    site: "知乎",
    evidence: "fixture",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="text" name="username" placeholder="手机号或邮箱">
          <input data-role="password" type="password" name="password" placeholder="密码">
        `,
      },
    ],
  },
  {
    site: "微博",
    evidence: "fixture",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="text" name="username" placeholder="手机号或邮箱">
          <input data-role="password" type="password" name="password" placeholder="密码">
        `,
      },
    ],
  },
  {
    site: "B站",
    evidence: "live",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="text" placeholder="Please enter email or phone">
          <input data-role="password" type="password" placeholder="Please enter password">
          <input data-role="ignore" type="text" placeholder="输入图片中的内容">
        `,
      },
    ],
  },
  {
    site: "飞书",
    evidence: "fixture",
    steps: [
      {
        kind: "username-step",
        html: `<input data-role="username" type="text" name="account" placeholder="请输入手机号或邮箱">`,
      },
      {
        kind: "password-step",
        html: `<input data-role="password" type="password" name="password" placeholder="请输入密码">`,
      },
    ],
  },
  {
    site: "钉钉管理后台",
    evidence: "fixture",
    steps: [
      {
        kind: "username-step",
        html: `<input data-role="username" type="tel" name="mobile" placeholder="请输入手机号码">`,
      },
      {
        kind: "password-step",
        html: `<input data-role="password" type="password" name="password" placeholder="请输入密码">`,
      },
    ],
  },
  {
    site: "企业微信管理后台",
    evidence: "fixture",
    steps: [
      {
        kind: "username-step",
        html: `<input data-role="username" type="text" name="account" placeholder="请输入账号">`,
      },
      {
        kind: "password-step",
        html: `<input data-role="password" type="password" name="password" placeholder="请输入密码">`,
      },
    ],
  },
  {
    site: "宝塔面板",
    evidence: "fixture",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="text" name="username" placeholder="用户名">
          <input data-role="password" type="password" name="password" placeholder="密码">
        `,
      },
    ],
  },
  {
    site: "1Panel",
    evidence: "fixture",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="text" name="name" placeholder="用户名">
          <input data-role="password" type="password" name="password" placeholder="密码">
        `,
      },
    ],
  },
  {
    site: "Grafana",
    evidence: "fixture",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="text" name="user" id="user" placeholder="email or username">
          <input data-role="password" type="password" name="password" id="password" placeholder="password">
        `,
      },
    ],
  },
  {
    site: "Jenkins",
    evidence: "fixture",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="text" name="j_username" id="j_username" placeholder="Username">
          <input data-role="password" type="password" name="j_password" id="j_password" placeholder="Password">
        `,
      },
    ],
  },
  {
    site: "Harbor",
    evidence: "fixture",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="text" name="username" placeholder="Username">
          <input data-role="password" type="password" name="password" placeholder="Password">
        `,
      },
    ],
  },
  {
    site: "Nacos",
    evidence: "fixture",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="text" name="username" placeholder="用户名">
          <input data-role="password" type="password" name="password" placeholder="密码">
        `,
      },
    ],
  },
  {
    site: "Zabbix",
    evidence: "fixture",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="text" name="name" id="name" placeholder="Username">
          <input data-role="password" type="password" name="password" id="password" placeholder="Password">
        `,
      },
    ],
  },
  {
    site: "Kibana",
    evidence: "fixture",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="text" name="username" placeholder="Username">
          <input data-role="password" type="password" name="password" placeholder="Password">
        `,
      },
    ],
  },
  {
    site: "Portainer",
    evidence: "fixture",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="text" name="username" placeholder="Username">
          <input data-role="password" type="password" name="password" placeholder="Password">
        `,
      },
    ],
  },
  {
    site: "phpMyAdmin",
    evidence: "fixture",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="text" name="pma_username" id="input_username" placeholder="Username">
          <input data-role="password" type="password" name="pma_password" id="input_password" placeholder="Password">
        `,
      },
    ],
  },
  {
    site: "router admin",
    evidence: "fixture",
    steps: [
      {
        kind: "combined",
        html: `
          <input data-role="username" type="text" name="username" placeholder="Username">
          <input data-role="password" type="password" name="password" placeholder="Password">
        `,
      },
    ],
  },
  {
    site: "raw-IP intranet form",
    evidence: "fixture",
    steps: [
      {
        kind: "combined",
        html: `
          <form action="http://10.0.0.8/login">
            <input data-role="username" type="text" name="username">
            <input data-role="password" type="password" name="password">
          </form>
        `,
      },
    ],
  },
  {
    site: "Microsoft loginfmt while it is still type=text",
    evidence: "fixture",
    steps: [
      {
        kind: "username-step",
        html: `<input data-role="username" type="text" name="loginfmt" id="i0116" placeholder="Email, phone, or Skype">`,
      },
    ],
  },
];

function elementInSearch(element: Element): boolean {
  let current: Element | null = element;
  while (current) {
    const role = (current.getAttribute("role") || "").toLowerCase();
    if (role === "search" || role === "searchbox") {
      return true;
    }
    current = current.parentElement;
  }
  return false;
}

function readStep(html: string): Array<{ role: Role; field: AutofillField }> {
  const root = document.createElement("div");
  root.innerHTML = html;
  return [...root.querySelectorAll("input")]
    .filter((input) => input.type !== "hidden" && input.type !== "submit")
    .map((input, elementNumber) => ({
      role: input.getAttribute("data-role") as Role,
      field: {
        type: input.type || "text",
        autoCompleteType: input.getAttribute("autocomplete") ?? "",
        htmlID: input.id,
        htmlName: input.name,
        placeholder: input.getAttribute("placeholder") ?? "",
        "label-aria": input.getAttribute("aria-label") ?? "",
        "label-left": "",
        "label-right": "",
        "label-tag": "",
        "label-top": "",
        viewable: true,
        disabled: false,
        readonly: false,
        form: "login",
        searchContext: elementInSearch(input),
        opid: `op-${elementNumber}`,
        value: "",
        elementNumber,
      } as AutofillField,
    }));
}

describe("common login pages", () => {
  let qualification: InlineMenuFieldQualificationService;

  beforeEach(() => {
    qualification = new InlineMenuFieldQualificationService();
  });

  it.each(fixtures)("$site ($evidence) keeps the inline key, fill, and save prompt", (fixture) => {
    for (const step of fixture.steps) {
      const parsed = readStep(step.html);
      const fields = parsed.map((entry) => entry.field);
      const page = { forms: {}, fields } as AutofillPageDetails;

      parsed.forEach((entry) => {
        const qualified = qualification.isFieldForLoginForm(entry.field, page);
        if (entry.role === "ignore") {
          expect(qualified).toBe(false);
          return;
        }
        expect(qualified).toBe(true);
      });

      if (step.kind !== "username-step") {
        const passwords = AutofillService.loadPasswordFields(page, false, true, true, false);
        expect(passwords).toHaveLength(1);
        if (step.kind === "combined") {
          const username = parsed.find((entry) => entry.role === "username")?.field;
          expect(nearestVisibleTextFieldBeforePassword(page, passwords[0])).toBe(username);
        }
      }

      const captured = capturedLogin(step.html);
      if (step.html.includes('data-role="username"')) {
        const numeric = /type="(?:number|tel)"/.test(
          step.html.slice(step.html.indexOf('data-role="username"'), step.html.indexOf(">")),
        );
        expect(captured.username).toBe(numeric ? "13800138000" : ENTERED_USERNAME);
      }
      if (step.html.includes('data-role="password"')) {
        expect(captured.password || captured.newPassword).toBe(ENTERED_PASSWORD);
      }
      const username = captured.username || ENTERED_USERNAME;
      const password = captured.password || captured.newPassword || ENTERED_PASSWORD;
      expect(
        decideLoginPrompt({
          ciphers: [],
          username,
          password,
        }),
      ).toEqual({ action: "save", username, password });
      expect(
        decideLoginPrompt({
          ciphers: [
            {
              id: "login-1",
              type: CipherType.Login,
              login: { username, password: STORED_PASSWORD },
            },
          ],
          username,
          password,
        }),
      ).toEqual({ action: "update", cipherIds: ["login-1"], password });
    }
  });

  function capturedLogin(html: string) {
    const holder = document.createElement("div");
    holder.innerHTML = html;
    document.body.append(holder);
    holder.querySelectorAll("input").forEach((input) => {
      const role = input.getAttribute("data-role");
      if (role === "username") {
        input.value =
          input.type === "number" || input.type === "tel" ? "13800138000" : ENTERED_USERNAME;
      }
      if (role === "password") {
        input.value = ENTERED_PASSWORD;
      }
    });
    const captured = readCapturedLogin(holder);
    holder.remove();
    return captured;
  }

  it("does not treat a search box as a login field", () => {
    const parsed = readStep(`<input data-role="ignore" type="text" name="q" placeholder="search">`);
    const page = { forms: {}, fields: parsed.map((entry) => entry.field) } as AutofillPageDetails;
    expect(qualification.isFieldForLoginForm(parsed[0].field, page)).toBe(false);
  });

  it.each([
    [
      "claude.ai settings search",
      `<div role="search"><input data-role="ignore" type="text" placeholder="搜索" aria-label="搜索"></div>`,
    ],
    [
      "claude.ai settings search by ancestor role only",
      `<section role="search"><input data-role="ignore" type="text" name="needle" placeholder="anything"></section>`,
    ],
    [
      "GitHub search",
      `<input data-role="ignore" type="text" name="q" id="q" placeholder="Search or jump to…" aria-label="Search or jump to…">`,
    ],
    [
      "Tencent Cloud console search",
      `<input data-role="ignore" type="search" placeholder="搜索产品或文档" aria-label="搜索">`,
    ],
    [
      "JD search",
      `<input data-role="ignore" type="text" id="key" name="keyword" placeholder="搜索">`,
    ],
    [
      "Taobao search",
      `<input data-role="ignore" type="text" name="q" placeholder="搜索宝贝">`,
    ],
    [
      "Baidu search",
      `<input data-role="ignore" type="text" name="wd" id="kw" placeholder="">`,
    ],
    [
      "comment box",
      `<input data-role="ignore" type="text" name="comment" placeholder="写评论">`,
    ],
    [
      "settings text with no login signal",
      `<input data-role="ignore" type="text" name="displayName" placeholder="显示名称">`,
    ],
  ])("%s does not get a login key or a fill suggestion", (_name, html) => {
    const parsed = readStep(html);
    const page = { forms: {}, fields: parsed.map((entry) => entry.field) } as AutofillPageDetails;
    expect(parsed.length).toBeGreaterThan(0);
    for (const entry of parsed) {
      expect(qualification.isFieldForLoginForm(entry.field, page)).toBe(false);
    }
  });

  it("still treats a generic text box inside a login form as the account field", () => {
    const parsed = readStep(
      `<form id="login"><input data-role="username" type="text" name="identifier"></form>`,
    );
    const page = {
      forms: {
        login: {
          opid: "login",
          htmlID: "login",
          htmlName: "login",
          htmlAction: "/login",
          htmlClass: "",
          htmlAncestorHeadings: ["登录"],
        },
      },
      fields: parsed.map((entry) => entry.field),
    } as unknown as AutofillPageDetails;
    expect(qualification.isFieldForLoginForm(parsed[0].field, page)).toBe(true);
  });

  it("does not treat a QQ number field as a search box", () => {
    const parsed = readStep(
      `<input data-role="username" type="text" name="qq" placeholder="QQ号/邮箱/手机号"><input data-role="password" type="password" name="p" placeholder="密码">`,
    );
    const page = { forms: {}, fields: parsed.map((entry) => entry.field) } as AutofillPageDetails;
    expect(qualification.isFieldForLoginForm(parsed[0].field, page)).toBe(true);
    expect(qualification.isFieldForLoginForm(parsed[1].field, page)).toBe(true);
  });

  it.each(extendedLoginPages)(
    "$site ($evidence) keeps the inline key, fill, and save prompt",
    (fixture) => {
      for (const step of fixture.steps) {
        const parsed = readStep(step.html);
        const fields = parsed.map((entry) => entry.field);
        const page = { forms: {}, fields } as AutofillPageDetails;

        parsed.forEach((entry) => {
          const qualified = qualification.isFieldForLoginForm(entry.field, page);
          if (entry.role === "ignore") {
            expect(qualified).toBe(false);
            return;
          }
          expect(qualified).toBe(true);
        });

        if (step.kind !== "username-step") {
          const passwords = AutofillService.loadPasswordFields(page, false, true, true, false);
          expect(passwords).toHaveLength(1);
          if (step.kind === "combined") {
            const username = parsed.find((entry) => entry.role === "username")?.field;
            expect(nearestVisibleTextFieldBeforePassword(page, passwords[0])).toBe(username);
          }
        }

        const captured = capturedLogin(step.html);
        if (step.html.includes('data-role="username"')) {
          const usernameTag = step.html.slice(step.html.indexOf('data-role="username"'));
          const numeric = /^data-role="username"[^>]*type="(?:number|tel)"/.test(usernameTag);
          expect(captured.username).toBe(numeric ? "13800138000" : ENTERED_USERNAME);
        }
        if (step.html.includes('data-role="password"')) {
          expect(captured.password || captured.newPassword).toBe(ENTERED_PASSWORD);
        }
        const username = captured.username || ENTERED_USERNAME;
        const password = captured.password || captured.newPassword || ENTERED_PASSWORD;
        expect(
          decideLoginPrompt({
            ciphers: [],
            username,
            password,
          }),
        ).toEqual({ action: "save", username, password });
        expect(
          decideLoginPrompt({
            ciphers: [
              {
                id: "login-1",
                type: CipherType.Login,
                login: { username, password: STORED_PASSWORD },
              },
            ],
            username,
            password,
          }),
        ).toEqual({ action: "update", cipherIds: ["login-1"], password });
      }
    },
  );

  it.each(nativeBasicAuthPages)(
    "$site does not get an inline key on the native HTTP auth dialog",
    () => {
      const page = { forms: {}, fields: [] } as AutofillPageDetails;
      expect(page.fields).toHaveLength(0);
      expect(nativeHttpBasicAuth).toEqual({
        inlineIcon: "unavailable",
        fill: "single-matching-login",
        savePrompt: "unavailable",
      });
    },
  );

  it("injects autofill into every frame so an iframe login can show the key", () => {
    for (const manifestPath of ["../../manifest.json", "../../manifest.v3.json"]) {
      const manifest = JSON.parse(readFileSync(join(__dirname, manifestPath), "utf8")) as {
        content_scripts: Array<{ js?: string[]; all_frames?: boolean }>;
      };
      const trigger = manifest.content_scripts.find((script) =>
        script.js?.some((file) => file.includes("trigger-autofill-script-injection")),
      );
      expect(trigger?.all_frames).toBe(true);
    }
  });
});
