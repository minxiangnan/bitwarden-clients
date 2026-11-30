import { insertChildBefore } from "./safe-dom";

describe("insertChildBefore", () => {
  it("inserts before a reference that is still in the container", () => {
    const container = document.createElement("div");
    const reference = document.createElement("span");
    const node = document.createElement("button");
    container.append(reference);

    insertChildBefore(container, node, reference);

    expect(container.firstChild).toBe(node);
    expect(node.nextSibling).toBe(reference);
  });

  it("appends when the page has moved the reference node", () => {
    const container = document.createElement("div");
    const elsewhere = document.createElement("div");
    const reference = document.createElement("span");
    const node = document.createElement("button");
    elsewhere.append(reference);

    expect(() => insertChildBefore(container, node, reference)).not.toThrow();
    expect(container.lastChild).toBe(node);
  });

  it("does not throw when the browser rejects the insert", () => {
    const container = document.createElement("div");
    const node = document.createElement("button");
    jest.spyOn(container, "appendChild").mockImplementation(() => {
      throw new DOMException(
        "The node before which the new node is to be inserted is not a child of this node.",
        "NotFoundError",
      );
    });

    expect(() => insertChildBefore(container, node, null)).not.toThrow();
  });
});
