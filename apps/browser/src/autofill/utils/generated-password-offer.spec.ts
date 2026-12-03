import AutofillField from "../models/autofill-field";
import AutofillPageDetails from "../models/autofill-page-details";

import { isLoginShapedForm, shouldOfferGeneratedPassword } from "./generated-password-offer";

function field(partial: Partial<AutofillField>): AutofillField {
  return {
    opid: partial.htmlID || partial.htmlName || "field",
    type: "text",
    htmlName: "",
    htmlID: "",
    placeholder: "",
    autoCompleteType: "",
    form: "login",
    viewable: true,
    elementNumber: 0,
    ...partial,
  } as AutofillField;
}

function page(partial: Partial<AutofillPageDetails>): AutofillPageDetails {
  return {
    title: "",
    url: "http://192.168.11.11/admin",
    documentUrl: "http://192.168.11.11/admin",
    forms: {
      login: {
        opid: "login",
        htmlName: "login",
        htmlID: "login-form",
        htmlAction: "/login",
        htmlMethod: "post",
        htmlClass: "",
        htmlAncestorHeadings: [],
      },
    },
    fields: [],
    collectedTimestamp: 0,
    actionTexts: [],
    ...partial,
  };
}

const username = field({
  htmlName: "username",
  htmlID: "username",
  placeholder: "用户名",
  type: "text",
  elementNumber: 0,
});

describe("generated password offer", () => {
  it("does not offer a generated password on a login form whose password autocomplete is new-password", () => {
    const password = field({
      htmlName: "password",
      htmlID: "password",
      placeholder: "密码",
      type: "password",
      autoCompleteType: "new-password",
      elementNumber: 1,
      "label-tag": "请联系管理员重置密码",
      "aria-describedby": "请联系管理员重置密码",
    });
    const details = page({
      title: "密码登录",
      url: "http://192.168.11.11/admin/login",
      fields: [username, password],
      actionTexts: ["登录", "请联系管理员重置密码"],
    });

    expect(isLoginShapedForm(password, details)).toBe(true);
    expect(shouldOfferGeneratedPassword(password, details)).toBe(false);
  });

  it("does not offer a generated password on a normal login form with no saved match", () => {
    const password = field({
      htmlName: "password",
      htmlID: "password",
      placeholder: "密码",
      type: "password",
      autoCompleteType: "off",
      elementNumber: 1,
    });
    const details = page({
      title: "登录",
      fields: [username, password],
      actionTexts: ["登录"],
    });

    expect(isLoginShapedForm(password, details)).toBe(true);
    expect(shouldOfferGeneratedPassword(password, details)).toBe(false);
  });

  it("treats one password plus a username as a login form when the page never says 登录", () => {
    const password = field({
      htmlName: "password",
      htmlID: "password",
      type: "password",
      autoCompleteType: "new-password",
      elementNumber: 1,
    });
    const details = page({
      title: "管理后台",
      url: "http://192.168.11.11/admin",
      forms: {
        login: {
          opid: "login",
          htmlName: "form",
          htmlID: "form",
          htmlAction: "/submit",
          htmlMethod: "post",
          htmlClass: "",
          htmlAncestorHeadings: [],
        },
      },
      fields: [username, password],
      actionTexts: [],
    });

    expect(isLoginShapedForm(password, details)).toBe(true);
    expect(shouldOfferGeneratedPassword(password, details)).toBe(false);
  });

  it("offers a generated password on a registration form with a confirm password field", () => {
    const password = field({
      htmlName: "password",
      htmlID: "password",
      placeholder: "密码",
      type: "password",
      elementNumber: 1,
    });
    const confirm = field({
      htmlName: "confirm",
      htmlID: "confirm",
      placeholder: "确认密码",
      type: "password",
      elementNumber: 2,
    });
    const details = page({
      title: "注册",
      url: "http://example.com/register",
      fields: [username, password, confirm],
      actionTexts: ["注册"],
    });

    expect(isLoginShapedForm(confirm, details)).toBe(false);
    expect(shouldOfferGeneratedPassword(confirm, details)).toBe(true);
    expect(shouldOfferGeneratedPassword(password, details)).toBe(true);
  });

  it("offers a generated password on a change-password form and not on the current password", () => {
    const current = field({
      htmlName: "current",
      htmlID: "current",
      placeholder: "当前密码",
      type: "password",
      autoCompleteType: "current-password",
      elementNumber: 0,
    });
    const next = field({
      htmlName: "next",
      htmlID: "next",
      placeholder: "新密码",
      type: "password",
      autoCompleteType: "new-password",
      elementNumber: 1,
    });
    const details = page({
      title: "修改密码",
      url: "http://example.com/account/password",
      fields: [current, next],
      actionTexts: ["保存"],
    });

    expect(shouldOfferGeneratedPassword(current, details)).toBe(false);
    expect(shouldOfferGeneratedPassword(next, details)).toBe(true);
  });

  it("offers a generated password on a reset form with one new password and no username", () => {
    const password = field({
      htmlName: "password",
      htmlID: "password",
      placeholder: "新密码",
      type: "password",
      autoCompleteType: "new-password",
      form: "",
    });
    const details = page({
      title: "重置密码",
      url: "http://example.com/reset-password",
      forms: {},
      fields: [password],
      actionTexts: ["重置密码"],
    });

    expect(isLoginShapedForm(password, details)).toBe(false);
    expect(shouldOfferGeneratedPassword(password, details)).toBe(true);
  });

  it("offers a generated password for autocomplete=new-password when the form is not a login form", () => {
    const password = field({
      htmlName: "password",
      htmlID: "password",
      placeholder: "密码",
      type: "password",
      autoCompleteType: "new-password",
      form: "",
    });
    const details = page({
      title: "注册",
      url: "http://example.com/register",
      forms: {},
      fields: [username, password],
      actionTexts: ["注册"],
    });

    expect(isLoginShapedForm(password, details)).toBe(false);
    expect(shouldOfferGeneratedPassword(password, details)).toBe(true);
  });
});
