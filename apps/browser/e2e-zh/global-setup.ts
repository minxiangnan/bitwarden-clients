import { writeFileSync } from "node:fs";

import { ISSUE_LOG } from "./extension";

export default function globalSetup() {
  writeFileSync(ISSUE_LOG, "");
}
