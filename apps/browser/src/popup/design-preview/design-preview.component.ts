import { ChangeDetectionStrategy, Component, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { ActivatedRoute } from "@angular/router";
import { BehaviorSubject, map } from "rxjs";

import {
  GeneratorActive,
  GeneratorInactive,
  SettingsActive,
  SettingsInactive,
  VaultActive,
  VaultInactive,
} from "@bitwarden/assets/svg";
import {
  BottomNavigationButton,
  BottomNavigationComponent,
  ButtonModule,
  FormFieldModule,
  IconModule,
  ItemModule,
} from "@bitwarden/components";

import { catalogExtras } from "../../authenticator/authenticator-groups";
import {
  AuthenticatorActive,
  AuthenticatorInactive,
} from "../../authenticator/authenticator-icons";
import { AuthenticatorEntryView } from "../../authenticator/authenticator.models";
import { AuthenticatorGroupsComponent } from "../../authenticator/popup/authenticator-groups.component";
import { AuthenticatorListComponent } from "../../authenticator/popup/authenticator-list.component";
import { AuthenticatorService } from "../../authenticator/popup/authenticator.service";
import { PopupFooterComponent } from "../../platform/popup/layout/popup-footer.component";
import { PopupHeaderComponent } from "../../platform/popup/layout/popup-header.component";
import { PopupPageComponent } from "../../platform/popup/layout/popup-page.component";

import { GeneratorPreviewComponent } from "./generator-preview.component";
import { UriMatchPreviewComponent } from "./uri-match-preview.component";
import { VaultFormPreviewComponent } from "./vault-form-preview.component";

const previewEntries: AuthenticatorEntryView[] = [
  {
    id: "gh",
    name: "公司统一身份认证平台管理员账号",
    issuer: "GitHub",
    secret: "JBSWY3DPEHPK3PXP",
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    notes: "这是一段完整备注，用来确认名称和备注都会换行显示，而不是被省略号截断。",
    notesExtras: { "zh.totp.group": "work", "zh.totp.order": "1000" },
    favorite: true,
    sortOrder: 1,
    revisionDate: "",
    creationDate: "",
    undecryptable: false,
  },
  {
    id: "google",
    name: "minxiangnan@qq.com",
    issuer: "Google",
    secret: "GEZDGNBVGY3TQOJQ",
    algorithm: "SHA1",
    digits: 8,
    period: 30,
    notes: "",
    notesExtras: { "zh.totp.group": "life", "zh.totp.order": "1000" },
    favorite: false,
    sortOrder: 2,
    revisionDate: "",
    creationDate: "",
    undecryptable: false,
  },
  {
    id: "amazon",
    name: "购物",
    issuer: "Amazon",
    secret: "ORUGS4ZANFZSAYJA",
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    notes: "家庭",
    favorite: false,
    sortOrder: 3,
    revisionDate: "",
    creationDate: "",
    undecryptable: false,
  },
  {
    id: "catalog",
    name: "分组目录",
    issuer: "",
    secret: "ZHGROUPCATALOG",
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    notes: "",
    notesExtras: catalogExtras(
      [
        { id: "work", name: "工作", order: 1000, extras: {} },
        { id: "life", name: "生活", order: 2000, extras: {} },
        { id: "cloud", name: "腾讯云", order: 3000, extras: {} },
        { id: "gmail", name: "谷歌邮箱", order: 4000, extras: {} },
        { id: "ali", name: "阿里云", order: 5000, extras: {} },
        { id: "netease", name: "网易", order: 6000, extras: {} },
        { id: "ms", name: "微软", order: 7000, extras: {} },
        { id: "apple", name: "苹果", order: 8000, extras: {} },
      ],
      { "custom.flag": true },
    ),
    favorite: false,
    sortOrder: 0,
    revisionDate: "2026-11-28",
    creationDate: "",
    undecryptable: false,
  },
];

/** Mock vault so the real authenticator list can render without an account. */
function previewAuthenticator(): AuthenticatorService {
  const orderBySecret = new Map(
    previewEntries.map((entry, index) => [entry.secret, (index + 1) * 1000]),
  );
  return {
    state$: new BehaviorSubject({
      status: "ready" as const,
      entries: previewEntries,
      syncedAt: null,
    }),
    confirmServer: () => Promise.resolve(),
    totpOrderIndex: () =>
      Promise.resolve({
        orderBySecret,
        secretsWithCipher: new Set(previewEntries.map((entry) => entry.secret)),
      }),
    setFavorite: () => Promise.resolve(),
    remove: () => Promise.resolve(),
    move: () => Promise.resolve(),
    writeTotpOrders: () => Promise.resolve(),
  } as unknown as AuthenticatorService;
}

/**
 * Screenshot harness. It is not linked from the product UI.
 * Each `?screen=` paints one popup using the real layout, items, fields, and authenticator list.
 */
@Component({
  selector: "app-design-preview",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    PopupPageComponent,
    PopupHeaderComponent,
    PopupFooterComponent,
    ButtonModule,
    FormFieldModule,
    IconModule,
    ItemModule,
    AuthenticatorGroupsComponent,
    AuthenticatorListComponent,
    BottomNavigationComponent,
    GeneratorPreviewComponent,
    UriMatchPreviewComponent,
    VaultFormPreviewComponent,
  ],
  providers: [{ provide: AuthenticatorService, useFactory: previewAuthenticator }],
  host: { class: "tw-block tw-h-full" },
  templateUrl: "./design-preview.component.html",
})
export class DesignPreviewComponent {
  private readonly route = inject(ActivatedRoute);

  protected readonly screen = toSignal(
    this.route.queryParamMap.pipe(map((params) => params.get("screen") ?? "vault")),
    { initialValue: "vault" },
  );

  protected readonly tabs = [
    { id: "vault", label: "密码库" },
    { id: "authenticator", label: "验证器" },
    { id: "generator", label: "生成器" },
    { id: "settings", label: "设置" },
  ];

  /**
   * Product icons, in product order. The authenticator link points at this preview so the
   * second tab can show the selected state without leaving the page.
   */
  protected readonly tabbarButtons: BottomNavigationButton[] = [
    {
      label: "vault",
      page: "/tabs/vault",
      icon: VaultInactive,
      iconActive: VaultActive,
    },
    {
      label: "authenticator",
      page: "/design-preview",
      icon: AuthenticatorInactive,
      iconActive: AuthenticatorActive,
    },
    {
      label: "generator",
      page: "/tabs/generator",
      icon: GeneratorInactive,
      iconActive: GeneratorActive,
    },
    {
      label: "settings",
      page: "/tabs/settings",
      icon: SettingsInactive,
      iconActive: SettingsActive,
    },
  ];

  protected showBack(): boolean {
    const screen = this.screen();
    return screen === "check-update" || screen === "check-update-new" || screen === "about";
  }

  protected title(): string {
    const titles: Record<string, string> = {
      login: "登录",
      unlock: "解锁",
      vault: "密码库",
      item: "GitHub",
      edit: "编辑",
      generator: "生成器",
      settings: "设置",
      "settings-update": "设置",
      "check-update": "检查更新",
      "check-update-new": "检查更新",
      about: "关于",
      security: "账户安全",
      autofill: "自动填充",
      uri: "URI 匹配",
      dialog: "更新",
      toast: "提示",
      overlay: "自动填充",
      empty: "密码库",
    };
    return titles[this.screen() ?? "vault"] ?? "密码库";
  }

  protected tabId(): string {
    const screen = this.screen();
    if (screen === "generator") {
      return "generator";
    }
    if (screen === "authenticator" || screen === "groups" || screen === "tabbar") {
      return "authenticator";
    }
    if (
      screen === "settings" ||
      screen === "settings-update" ||
      screen === "check-update" ||
      screen === "check-update-new" ||
      screen === "about" ||
      screen === "security" ||
      screen === "autofill"
    ) {
      return "settings";
    }
    return "vault";
  }
}
