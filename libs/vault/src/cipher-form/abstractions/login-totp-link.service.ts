/**
 * Browser-only bridge between a login's `login.totp` and the authenticator tab.
 * Other clients leave it unprovided and keep the plain secret field.
 */
export type LoginTotpCard =
  | { linked: false }
  | {
      linked: true;
      entryId: string | null;
      name: string;
      issuer: string;
      secret: string;
      period: number;
      algorithm: string;
      digits: number;
      source: string;
    };

export type TotpLinkCandidate = {
  id: string;
  name: string;
  issuer: string;
  secret: string;
  algorithm: string;
  digits: number;
  period: number;
  kind?: string;
  counter?: number;
  loginCipherId?: string;
  loginTitle?: string;
  host?: string;
  notes?: string;
};

export abstract class LoginTotpLinkService {
  abstract card(
    totp: string,
    fallback: { username: string; siteName: string; cipherId: string | null },
  ): LoginTotpCard;

  abstract search(
    query: string,
    hint: { website: string; username: string },
  ): Promise<TotpLinkCandidate[]>;

  abstract adopt(
    candidate: TotpLinkCandidate,
    cipherId: string | null,
  ): { otpauth: string } | { blockedTitle: string };

  abstract create(
    input: string,
    username: string,
    siteName: string,
  ): { otpauth: string } | { error: "invalid" };

  /** Writes `login.totp` now so the authenticator tab updates before the form is saved. */
  abstract apply(otpauth: string, cipherId: string): Promise<void>;

  /** Keeps the authenticator entry and clears the login secret. */
  abstract detach(
    totp: string,
    cipherId: string | null,
    label: { name: string; issuer: string },
  ): Promise<void>;

  abstract openAuthenticator(entryId: string): void;

  abstract copy(code: string): Promise<void>;
}
