import { CipherType } from "@bitwarden/common/vault/enums";

import AutofillField from "../models/autofill-field";
import AutofillPageDetails from "../models/autofill-page-details";
import AutofillService from "../services/autofill.service";
import { InlineMenuFieldQualificationService } from "../services/inline-menu-field-qualification.service";

import { decideLoginPrompt, readCapturedLogin } from "./login-prompt";
import { nearestVisibleTextFieldBeforePassword } from "./qualification";

/**
 * Login pages that must keep the inline key, a fill into the account box, and
 * a save/update prompt. Field markup follows the live pages (Tencent sub-account
 * captured from cloud.tencent.com/login/subAccount, including the s_url variant,
 * which renders the same form after the EdgeOne check).
 */
type FieldRole = "username" | "password" | "account" | "ignore";

type PageCase = {
  site: string;
  fields: Array<Partial<AutofillField> & { role: FieldRole }>;
};

const ENTERED_USERNAME = "alice@100012345678";
const ENTERED_PASSWORD = "login-secret";
const STORED_PASSWORD = "previous-secret";

const pages: PageCase[] = [
  {
    site: "Tencent Cloud main login (email step)",
    fields: [
      { role: "username", type: "email", htmlName: "email", placeholder: "请输入邮箱" },
      { role: "password", type: "password", htmlName: "password", placeholder: "请输入密码" },
    ],
  },
  {
    site: "Tencent Cloud sub-account login",
    fields: [
      {
        role: "username",
        htmlID: "input-with-guide",
        htmlName: "username",
        placeholder: "<子用户名>@<主账号 ID> 或 <子用户名>@<主账号别名>",
      },
      { role: "password", type: "password", htmlName: "password", placeholder: "请输入登录密码" },
    ],
  },
  {
    site: "Tencent Cloud sub-account login with s_url",
    fields: [
      {
        role: "username",
        htmlID: "input-with-guide",
        htmlName: "username",
        placeholder: "<子用户名>@<主账号 ID> 或 <子用户名>@<主账号别名>",
      },
      { role: "password", type: "password", htmlName: "password", placeholder: "请输入登录密码" },
    ],
  },
  {
    site: "Tencent Cloud sub-account while the password box is still type=text",
    fields: [
      {
        role: "username",
        htmlID: "input-with-guide",
        placeholder: "<子用户名>@<主账号 ID> 或 <子用户名>@<主账号别名>",
      },
      { role: "password", type: "text", htmlName: "password", placeholder: "请输入登录密码" },
    ],
  },
  {
    site: "Aliyun main login",
    fields: [
      { role: "username", htmlName: "username", placeholder: "登录名" },
      { role: "password", type: "password", htmlName: "password", placeholder: "请输入密码" },
    ],
  },
  {
    site: "Aliyun RAM sub-user login",
    fields: [
      { role: "username", htmlName: "username", placeholder: "RAM用户登录名" },
      { role: "password", type: "password", htmlName: "password", placeholder: "请输入密码" },
    ],
  },
  {
    site: "Huawei Cloud IAM user login",
    fields: [
      { role: "account", htmlName: "domain", placeholder: "租户名" },
      { role: "username", htmlName: "userName", placeholder: "用户名" },
      { role: "password", type: "password", htmlName: "password", placeholder: "密码" },
    ],
  },
  {
    site: "Baidu AI Cloud login",
    fields: [
      { role: "username", htmlName: "username", placeholder: "用户名" },
      { role: "password", type: "password", htmlName: "password", placeholder: "密码" },
    ],
  },
  {
    site: "Volcengine sub-user login",
    fields: [
      { role: "account", htmlName: "account", placeholder: "主账号" },
      { role: "username", htmlName: "username", placeholder: "子用户名" },
      { role: "password", type: "password", htmlName: "password", placeholder: "请输入密码" },
    ],
  },
  {
    site: "JD Cloud login",
    fields: [
      { role: "username", htmlName: "username", placeholder: "用户名" },
      { role: "password", type: "password", htmlName: "password", placeholder: "密码" },
    ],
  },
  {
    site: "Qiniu login",
    fields: [
      { role: "username", type: "email", htmlName: "email", placeholder: "邮箱" },
      { role: "password", type: "password", htmlName: "password", placeholder: "密码" },
    ],
  },
  {
    site: "GitHub login",
    fields: [
      {
        role: "username",
        htmlID: "login_field",
        htmlName: "login",
        autoCompleteType: "username",
        placeholder: "Username or email address",
      },
      {
        role: "password",
        type: "password",
        htmlID: "password",
        htmlName: "password",
        autoCompleteType: "current-password",
        placeholder: "Password",
      },
    ],
  },
  {
    site: "GitLab login",
    fields: [
      { role: "username", htmlID: "user_login", htmlName: "user[login]", placeholder: "Username" },
      {
        role: "password",
        type: "password",
        htmlID: "user_password",
        htmlName: "user[password]",
        placeholder: "Password",
      },
    ],
  },
  {
    site: "Gitee login",
    fields: [
      { role: "username", htmlID: "user_login", htmlName: "user[login]", placeholder: "用户名" },
      {
        role: "password",
        type: "password",
        htmlID: "user_password",
        htmlName: "user[password]",
        placeholder: "密码",
      },
    ],
  },
  {
    site: "iframe login",
    fields: [
      { role: "username", htmlName: "username", placeholder: "Username" },
      { role: "password", type: "password", htmlName: "password", placeholder: "Password" },
    ],
  },
  {
    site: "shadow DOM login",
    fields: [
      { role: "username", htmlName: "username", placeholder: "Username" },
      { role: "password", type: "password", htmlName: "password", placeholder: "Password" },
    ],
  },
  {
    site: "intranet admin on a raw IP",
    fields: [
      { role: "username", htmlName: "username", placeholder: "Username" },
      { role: "password", type: "password", htmlName: "password", placeholder: "Password" },
    ],
  },
];

function build(pageCase: PageCase): { page: AutofillPageDetails; fields: AutofillField[] } {
  const fields = pageCase.fields.map((partial, elementNumber) => {
    const rest: Partial<AutofillField> = { ...partial };
    delete (rest as { role?: FieldRole }).role;
    return {
      type: "text",
      autoCompleteType: "off",
      htmlID: "",
      htmlName: "",
      placeholder: "",
      "label-aria": "",
      "label-left": "",
      "label-right": "",
      "label-tag": "",
      "label-top": "",
      viewable: true,
      disabled: false,
      readonly: false,
      form: "login",
      opid: `op-${elementNumber}`,
      value: "",
      elementNumber,
      ...rest,
    } as AutofillField;
  });
  return { page: { forms: {}, fields } as AutofillPageDetails, fields };
}

describe("business login pages", () => {
  let qualification: InlineMenuFieldQualificationService;

  beforeEach(() => {
    qualification = new InlineMenuFieldQualificationService();
  });

  it.each(pages)(
    "$site shows the inline icon, fills the account box, and can save or update",
    ({ site: _site, fields: roles }) => {
      const { page, fields } = build({ site: _site, fields: roles });

      roles.forEach((role, index) => {
        const qualified = qualification.isFieldForLoginForm(fields[index], page);
        if (role.role === "ignore") {
          expect(qualified).toBe(false);
          return;
        }
        expect(qualified).toBe(true);
      });

      const passwords = AutofillService.loadPasswordFields(page, false, true, true, false);
      expect(passwords).toHaveLength(1);
      const filledUsername = nearestVisibleTextFieldBeforePassword(page, passwords[0]);
      const username = fields[roles.findIndex((field) => field.role === "username")];
      expect(filledUsername).toBe(username);

      const holder = document.createElement("div");
      holder.innerHTML = roles
        .map(
          (field) =>
            `<input data-role="${field.role}" type="${field.type ?? "text"}" name="${field.htmlName ?? ""}" id="${field.htmlID ?? ""}" placeholder="${field.placeholder ?? ""}">`,
        )
        .join("");
      document.body.append(holder);
      holder.querySelectorAll("input").forEach((input) => {
        const role = input.getAttribute("data-role");
        if (role === "username") {
          input.value = ENTERED_USERNAME;
        }
        if (role === "password") {
          input.value = ENTERED_PASSWORD;
        }
      });
      const captured = readCapturedLogin(holder);
      holder.remove();
      expect(captured.username).toBe(ENTERED_USERNAME);
      expect(captured.password || captured.newPassword).toBe(ENTERED_PASSWORD);

      expect(
        decideLoginPrompt({
          ciphers: [],
          username: captured.username,
          password: captured.password || captured.newPassword,
        }),
      ).toEqual({
        action: "save",
        username: captured.username,
        password: captured.password || captured.newPassword,
      });

      expect(
        decideLoginPrompt({
          ciphers: [
            {
              id: "login-1",
              type: CipherType.Login,
              login: { username: ENTERED_USERNAME, password: STORED_PASSWORD },
            },
          ],
          username: ENTERED_USERNAME,
          password: ENTERED_PASSWORD,
        }),
      ).toEqual({ action: "update", cipherIds: ["login-1"], password: ENTERED_PASSWORD });
    },
  );

  it("qualifies a two-step login on the username page and again on the password page", () => {
    const username = {
      type: "text",
      autoCompleteType: "username",
      htmlID: "",
      htmlName: "username",
      placeholder: "请输入用户名",
      "label-aria": "",
      "label-tag": "",
      "label-top": "",
      viewable: true,
      disabled: false,
      readonly: false,
      form: "login",
      elementNumber: 0,
      opid: "user",
      value: "",
    } as AutofillField;
    const usernamePage = { forms: {}, fields: [username] } as AutofillPageDetails;
    expect(qualification.isFieldForLoginForm(username, usernamePage)).toBe(true);

    const password = {
      type: "password",
      autoCompleteType: "current-password",
      htmlID: "",
      htmlName: "password",
      placeholder: "请输入密码",
      "label-aria": "",
      "label-tag": "",
      "label-top": "",
      viewable: true,
      disabled: false,
      readonly: false,
      form: "login",
      elementNumber: 0,
      opid: "pass",
      value: "",
    } as AutofillField;
    const passwordPage = { forms: {}, fields: [password] } as AutofillPageDetails;
    expect(qualification.isFieldForLoginForm(password, passwordPage)).toBe(true);
    expect(AutofillService.loadPasswordFields(passwordPage, false, true, true, false)).toEqual([
      password,
    ]);

    expect(
      decideLoginPrompt({
        ciphers: [],
        username: ENTERED_USERNAME,
        password: ENTERED_PASSWORD,
      }).action,
    ).toBe("save");
  });

  it("does not treat a Chinese confirm-password box as the login password", () => {
    const confirmPassword = {
      type: "text",
      autoCompleteType: "",
      htmlID: "",
      htmlName: "confirm",
      placeholder: "确认密码",
      "label-aria": "",
      "label-tag": "",
      "label-top": "",
      viewable: true,
      disabled: false,
      form: "register",
      elementNumber: 0,
      opid: "confirm",
      value: "",
    } as AutofillField;
    const page = { forms: {}, fields: [confirmPassword] } as AutofillPageDetails;

    expect(qualification.isFieldForLoginForm(confirmPassword, page)).toBe(false);
  });

  it("still qualifies the Tencent account box when the first measurement said it was not viewable", () => {
    const username = {
      type: "text",
      autoCompleteType: "off",
      htmlID: "input-with-guide",
      htmlName: "username",
      placeholder: "<子用户名>@<主账号 ID> 或 <子用户名>@<主账号别名>",
      "label-aria": "",
      "label-tag": "",
      "label-top": "",
      viewable: false,
      disabled: false,
      form: undefined,
      elementNumber: 0,
      opid: "user",
    } as AutofillField;
    const password = {
      type: "password",
      autoCompleteType: "",
      htmlID: "",
      htmlName: "password",
      placeholder: "请输入登录密码",
      "label-aria": "",
      "label-tag": "",
      "label-top": "",
      viewable: true,
      form: undefined,
      elementNumber: 1,
      opid: "pass",
    } as AutofillField;
    const page = { forms: {}, fields: [username, password] } as AutofillPageDetails;

    expect(qualification.isFieldForLoginForm(username, page)).toBe(true);
    expect(qualification.isFieldForLoginForm(password, page)).toBe(true);
  });
});
