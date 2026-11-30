import { cipherSaveErrorText } from "./cipher-save-error";

describe("cipherSaveErrorText", () => {
  it("reads the server Message out of an SDK error", () => {
    const error = new Error(
      '[400 Bad Request] {"Message":"The client copy of this cipher is out of date. Resync the client and try again."}',
    );

    expect(cipherSaveErrorText(error)).toBe(
      "The client copy of this cipher is out of date. Resync the client and try again.",
    );
  });

  it("reads the first validation error", () => {
    const error = new Error(
      '[400 Bad Request] {"Message":"The model state is invalid.","ValidationErrors":{"Name":["The Name field is required."]}}',
    );

    expect(cipherSaveErrorText(error)).toBe("The Name field is required.");
  });

  it("keeps a plain error message", () => {
    expect(cipherSaveErrorText(new Error("Data missing"))).toBe("Data missing");
  });

  it("returns null when there is no message", () => {
    expect(cipherSaveErrorText(null)).toBeNull();
    expect(cipherSaveErrorText({})).toBeNull();
    expect(cipherSaveErrorText(new Error(" ".repeat(20) + "x".repeat(600)))).toBeNull();
  });
});
