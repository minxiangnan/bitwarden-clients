import { ChangeDetectionStrategy, Component, input } from "@angular/core";
import { FormsModule } from "@angular/forms";

import { JslibModule } from "@bitwarden/angular/jslib.module";
import { CipherType } from "@bitwarden/common/vault/enums";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { LoginView } from "@bitwarden/common/vault/models/view/login.view";
import {
  CardComponent,
  FormFieldModule,
  SectionHeaderComponent,
  SelectModule,
} from "@bitwarden/components";
import { LoginCredentialsViewComponent } from "@bitwarden/vault";

import { PopupHeaderComponent } from "../../platform/popup/layout/popup-header.component";
import { PopupPageComponent } from "../../platform/popup/layout/popup-page.component";
import { GenericPasswordPanelComponent } from "../../vault/popup/components/vault/generic-password/generic-password-panel.component";

const loginCipher = new CipherView();
loginCipher.type = CipherType.Login;
loginCipher.name = "GitHub";
loginCipher.viewPassword = true;
loginCipher.login = new LoginView();
loginCipher.login.username = "minxiangnan";
loginCipher.login.password = "correct-horse";

const folders = [
  { id: "work", name: "工作" },
  { id: "life", name: "生活" },
];

/** Real vault fields, so form screenshots use the same controls as the popup. */
@Component({
  selector: "app-vault-form-preview",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    JslibModule,
    PopupPageComponent,
    PopupHeaderComponent,
    FormFieldModule,
    SelectModule,
    CardComponent,
    SectionHeaderComponent,
    LoginCredentialsViewComponent,
    GenericPasswordPanelComponent,
  ],
  templateUrl: "./vault-form-preview.component.html",
})
export class VaultFormPreviewComponent {
  readonly screen = input.required<string>();
  protected readonly cipher = loginCipher;
  protected readonly folders = folders;
}
