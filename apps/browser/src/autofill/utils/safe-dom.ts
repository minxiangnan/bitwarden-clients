/**
 * Inserts a node before a reference node when that reference is still a child
 * of the container. A page re-render can move the reference between the
 * mutation and this call; insertBefore then throws NotFoundError. Fall back
 * to append, and swallow a hierarchy error so it cannot become an uncaught
 * extension error.
 */
function isDirectChild(container: Node, node: Node | null): boolean {
  if (!node?.parentNode) {
    return false;
  }
  if (node.parentNode === container) {
    return true;
  }
  // A test double can wrap the container in a proxy. contains() still reaches
  // the underlying node; a direct child is inside the container while its
  // parent is not.
  try {
    return container.contains(node) && !container.contains(node.parentNode);
  } catch {
    return false;
  }
}

export function insertChildBefore(container: Node, node: Node, reference: Node | null): void {
  if (reference && (reference.parentNode === container || safeContains(container, reference))) {
    try {
      container.insertBefore(node, reference);
      return;
    } catch (error) {
      // The reference was not a direct child. Fall through to append.
      // eslint-disable-next-line no-console -- content script; LogService is unavailable
      console.debug("Skipped a DOM insert after the page moved the node.", error);
    }
  }

  try {
    if (!isDirectChild(container, node)) {
      container.appendChild(node);
    }
  } catch (error) {
    // eslint-disable-next-line no-console -- content script; LogService is unavailable
    console.debug("Skipped a DOM insert after the page moved the node.", error);
  }
}

function safeContains(container: Node, node: Node): boolean {
  try {
    return container.contains(node);
  } catch {
    return false;
  }
}
