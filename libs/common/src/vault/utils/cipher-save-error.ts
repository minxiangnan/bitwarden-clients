import { ErrorResponse } from "../../models/response/error.response";

const MAX_TOAST_LENGTH = 500;

/**
 * Text to show when saving a cipher fails.
 *
 * The SDK wraps a server rejection as `[400 Bad Request] {"Message":"..."}`. The cipher form
 * used to replace that with a generic "check your network" toast, so a Vaultwarden reason
 * ("out of date", "Data missing", "The Name field is required") never reached the user.
 * Returns null when there is nothing short enough to show; the caller falls back to the
 * generic message.
 */
export function cipherSaveErrorText(error: unknown): string | null {
  const message = errorMessage(error);
  if (message == null) {
    return null;
  }

  const fromBody = messageFromJsonBody(message);
  const text = (fromBody ?? message).replace(/^Error:\s*/u, "").trim();
  if (text.length === 0 || text.length > MAX_TOAST_LENGTH) {
    return null;
  }

  return text;
}

function errorMessage(error: unknown): string | null {
  if (typeof error === "string") {
    return error;
  }
  if (error != null && typeof error === "object" && "message" in error) {
    const message = (error as { message: unknown }).message;
    return typeof message === "string" ? message : null;
  }
  return null;
}

function messageFromJsonBody(message: string): string | null {
  const start = message.indexOf("{");
  if (start < 0) {
    return null;
  }

  try {
    const response = new ErrorResponse(JSON.parse(message.slice(start)), 0);
    const single = response.getSingleMessage();
    return typeof single === "string" && single.length > 0 ? single : null;
  } catch {
    return null;
  }
}
