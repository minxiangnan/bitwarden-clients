import { readFileSync } from "node:fs";

import { ISSUE_LOG, expect, test } from "./extension";

const EXTENSION_ID = "pchdkkpmcahbbojjppmjjcfnnpdlajak";

test("release gate fails when the extension logged an error or warning", async ({
  extensionContext,
  sink,
}) => {
  const page = await extensionContext.newPage();
  let developer = "developerPrivate unavailable";
  try {
    await page.goto("chrome://extensions/");
    developer = await page.evaluate(async (extensionId) => {
      const chromeApi = (
        globalThis as {
          chrome?: {
            developerPrivate?: {
              getExtensionsInfo?: () => Promise<Array<Record<string, unknown>>>;
            };
          };
        }
      ).chrome;
      const getInfo = chromeApi?.developerPrivate?.getExtensionsInfo;
      if (!getInfo) {
        return "developerPrivate unavailable";
      }
      const infos = await getInfo();
      const ours = infos.find((item) => item.id === extensionId);
      if (!ours) {
        return "extension missing from developerPrivate";
      }
      return JSON.stringify({
        runtime: (ours.runtimeErrors as unknown[]) ?? [],
        manifest: (ours.manifestErrors as unknown[]) ?? [],
      });
    }, EXTENSION_ID);
  } catch (error) {
    developer = `chrome://extensions unavailable: ${error instanceof Error ? error.message : error}`;
  } finally {
    await page.close();
  }

  console.log(`developerPrivate: ${developer}`);
  const disk = readFileSync(ISSUE_LOG, "utf8").trim();
  expect(disk, `${disk}\n${developer}`).toBe("");
  expect(sink.errors, sink.errors.join("\n")).toEqual([]);
  expect(sink.pageErrors, sink.pageErrors.join("\n")).toEqual([]);
  if (developer.startsWith("{")) {
    const parsed = JSON.parse(developer) as { runtime: unknown[]; manifest: unknown[] };
    expect(parsed.runtime, developer).toEqual([]);
    expect(parsed.manifest, developer).toEqual([]);
  }
});
