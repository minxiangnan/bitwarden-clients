import { LiveAnnouncer } from "@angular/cdk/a11y";
import { TestBed } from "@angular/core/testing";
import { BehaviorSubject, map, Observable, of } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { UserId } from "@bitwarden/common/types/guid";
import { ToastService } from "@bitwarden/components";
import { PasswordGeneratorComponent } from "@bitwarden/generator-components";
import {
  Algorithm,
  AlgorithmMetadata,
  CredentialGeneratorService,
  GeneratedCredential,
  Type,
} from "@bitwarden/generator-core";
import { GeneratorHistoryService } from "@bitwarden/generator-history";

const userId = "user-1" as UserId;

function metadata(id: string): AlgorithmMetadata {
  return {
    id,
    type: Type.password,
    weight: 1,
    i18nKeys: {
      name: { literal: "密码" },
      generateCredential: { literal: "重新生成" },
      credentialGenerated: { literal: "已生成" },
      credentialType: { literal: "密码" },
      copyCredential: { literal: "复制密码" },
      useCredential: { literal: "使用此密码" },
    },
    capabilities: { autogenerate: true, fields: [] },
  } as AlgorithmMetadata;
}

describe("PasswordGeneratorComponent hold", () => {
  const requests: string[] = [];

  function setup(stored: string | null) {
    requests.length = 0;
    const preferences = new BehaviorSubject({
      password: { algorithm: Algorithm.password as string, updated: new Date(0) },
    });
    TestBed.overrideComponent(PasswordGeneratorComponent, {
      set: { imports: [], template: "" },
    });
    TestBed.configureTestingModule({
      imports: [PasswordGeneratorComponent],
      providers: [
        {
          provide: CredentialGeneratorService,
          useValue: {
            algorithms$: () => of([metadata(Algorithm.password), metadata(Algorithm.passphrase)]),
            preferences: () => Promise.resolve(preferences),
            algorithm: (id: string) => metadata(id),
            generate$: ({ on$ }: { on$: Observable<{ source: string }> }) =>
              on$.pipe(
                map((request) => {
                  requests.push(request.source);
                  return new GeneratedCredential(
                    "fresh-password",
                    Type.password,
                    new Date(),
                    request.source,
                  );
                }),
              ),
          },
        },
        {
          provide: GeneratorHistoryService,
          useValue: {
            credentials$: () => of(stored ? [{ credential: stored, category: "password" }] : []),
            track: jest.fn(async (): Promise<null> => null),
          },
        },
        {
          provide: AccountService,
          useValue: {
            activeAccount$: of({
              id: userId,
              email: "minxiangnan@qq.com",
              emailVerified: true,
              name: "min",
            }),
          },
        },
        { provide: I18nService, useValue: { t: (key: string) => key } },
        { provide: LogService, useValue: { error: jest.fn(), debug: jest.fn() } },
        { provide: ToastService, useValue: { showToast: jest.fn() } },
        {
          provide: LiveAnnouncer,
          useValue: { announce: jest.fn(async (): Promise<void> => undefined) },
        },
      ],
    });
    const fixture = TestBed.createComponent(PasswordGeneratorComponent);
    return { component: fixture.componentInstance, preferences };
  }

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it("shows the stored password and does not generate on open", async () => {
    const { component } = setup("stored-secret");

    await component.ngOnInit();
    await flush();

    expect(component["value$"].value).toBe("stored-secret");
    expect(requests).toEqual([]);
  });

  it("generates only when nothing has been stored", async () => {
    const { component } = setup(null);

    await component.ngOnInit();
    await flush();

    expect(requests).toEqual(["autogenerate"]);
    expect(component["value$"].value).toBe("fresh-password");
  });

  it("keeps the shown password when the algorithm changes", async () => {
    const { component, preferences } = setup("stored-secret");

    await component.ngOnInit();
    await flush();
    preferences.next({ password: { algorithm: Algorithm.passphrase, updated: new Date() } });
    await flush();

    expect(component["value$"].value).toBe("stored-secret");
    expect(requests).toEqual([]);
  });

  it("generates when the user asks", async () => {
    const { component } = setup("stored-secret");

    await component.ngOnInit();
    await flush();
    await component["generate"]("user request");
    await flush();

    expect(requests).toEqual(["user request"]);
    expect(component["value$"].value).toBe("fresh-password");
  });
});

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}
