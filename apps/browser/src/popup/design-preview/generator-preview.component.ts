import { ChangeDetectionStrategy, Component } from "@angular/core";
import { BehaviorSubject, map, Observable, of } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { UserId } from "@bitwarden/common/types/guid";
import { PasswordGeneratorComponent } from "@bitwarden/generator-components";
import {
  Algorithm,
  AlgorithmMetadata,
  CredentialGeneratorService,
  GeneratedCredential,
  Type,
} from "@bitwarden/generator-core";
import { GeneratorHistoryService } from "@bitwarden/generator-history";

const STORED_PASSWORD = "k3-mQ9-vL2p";

const passwordState = {
  length: 14,
  uppercase: true,
  lowercase: true,
  number: true,
  special: true,
  minNumber: 1,
  minSpecial: 1,
  ambiguous: false,
};

const constraints = {
  length: { min: 5, max: 128, recommendation: 14 },
  minNumber: { min: 0, max: 5 },
  minSpecial: { min: 0, max: 5 },
  uppercase: {},
  lowercase: {},
  number: {},
  special: {},
  policyInEffect: false,
};

function metadata(id: string): AlgorithmMetadata {
  return {
    id,
    type: Type.password,
    weight: id === Algorithm.password ? 1 : 2,
    i18nKeys: {
      name: id === Algorithm.password ? "password" : "passphrase",
      generateCredential: "regeneratePassword",
      credentialGenerated: "passwordGenerated",
      credentialType: "password",
      copyCredential: "copyPassword",
      useCredential: "useThisPassword",
    },
    capabilities: { autogenerate: true, fields: [] },
  } as AlgorithmMetadata;
}

function previewSettings() {
  const subject = new BehaviorSubject(passwordState);
  return Object.assign(subject, {
    withConstraints$: new BehaviorSubject({ state: passwordState, constraints }),
  });
}

/** Real password generator with a stored value, so opening does not create a new one. */
@Component({
  selector: "app-generator-preview",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PasswordGeneratorComponent],
  providers: [
    {
      provide: AccountService,
      useValue: {
        activeAccount$: of({
          id: "preview-user" as UserId,
          email: "minxiangnan@qq.com",
          emailVerified: true,
          name: "min",
        }),
      },
    },
    {
      provide: GeneratorHistoryService,
      useValue: {
        credentials$: () => of([{ credential: STORED_PASSWORD, category: "password" }]),
        track: async (): Promise<null> => null,
      },
    },
    {
      provide: CredentialGeneratorService,
      useValue: {
        algorithms$: () => of([metadata(Algorithm.password), metadata(Algorithm.passphrase)]),
        preferences: () =>
          Promise.resolve(
            new BehaviorSubject({
              password: { algorithm: Algorithm.password, updated: new Date(0) },
            }),
          ),
        algorithm: (id: string) => metadata(id),
        settings: () => Promise.resolve(previewSettings()),
        policy$: () => of({ constraints }),
        generate$: ({ on$ }: { on$: Observable<{ source: string }> }) =>
          on$.pipe(
            map(
              (request) =>
                new GeneratedCredential(
                  "FRESH-SHOULD-NOT-SHOW",
                  Type.password,
                  new Date(),
                  request.source,
                ),
            ),
          ),
      },
    },
  ],
  template: `<tools-password-generator />`,
})
export class GeneratorPreviewComponent {}
