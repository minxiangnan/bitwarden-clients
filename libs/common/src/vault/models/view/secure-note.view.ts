import { Jsonify } from "type-fest";

import { SecureNoteView as SdkSecureNoteView } from "@bitwarden/sdk-internal";

import { SecureNoteType } from "../../enums";
import { SecureNote } from "../domain/secure-note";

import { ItemView } from "./item.view";

export class SecureNoteView extends ItemView implements SdkSecureNoteView {
  type: SecureNoteType = SecureNoteType.Generic;

  constructor(n?: SecureNote) {
    super();
    if (!n) {
      return;
    }

    this.type = n.type;
  }

  get subTitle(): string | undefined {
    return undefined;
  }

  static fromJSON(obj: Partial<Jsonify<SecureNoteView>> | undefined): SecureNoteView {
    return Object.assign(new SecureNoteView(), obj);
  }

  /**
   * Converts the SDK SecureNoteView to a SecureNoteView.
   */
  static fromSdkSecureNoteView(obj: SdkSecureNoteView): SecureNoteView {
    const secureNoteView = new SecureNoteView();
    secureNoteView.type = obj.type;

    return secureNoteView;
  }

  /**
   * Converts the SecureNoteView to an SDK SecureNoteView.
   *
   * A plain object: the view class also carries a subtitle getter and linked-field map, which
   * the SDK serializer must not receive. A missing type is the generic note.
   */
  toSdkSecureNoteView(): SdkSecureNoteView {
    return {
      type: this.type ?? 0,
    };
  }
}
