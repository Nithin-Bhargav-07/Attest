import test from "node:test";
import assert from "node:assert/strict";
import { findingStatus } from "../../src/lib/sonar.js";

test("finding status requires an explicit fixed resolution for the original project and issue", async (t) => {
  const originalFetch = globalThis.fetch;
  const originalProject = process.env.SONAR_PROJECT_KEY;
  process.env.SONAR_PROJECT_KEY = "example_project";
  t.after(() => {
    globalThis.fetch = originalFetch;
    if (originalProject === undefined) delete process.env.SONAR_PROJECT_KEY;
    else process.env.SONAR_PROJECT_KEY = originalProject;
  });
  const issue = { key: "issue-1", component: "example_project:app/a.ts", status: "CLOSED", resolution: "FIXED" };
  async function observe(issues: unknown) {
    globalThis.fetch = async (input) => {
      const url = new URL(String(input));
      assert.equal(url.searchParams.get("issues"), "issue-1");
      assert.equal(url.searchParams.get("branch"), "main");
      return new Response(JSON.stringify({ issues }), { status: 200 });
    };
    return findingStatus("issue-1");
  }
  assert.equal((await observe([issue])).verdict, "fixed");
  assert.equal((await observe([{ ...issue, status: "OPEN", resolution: undefined }])).verdict, "open");
  assert.equal((await observe([{ ...issue, resolution: "FALSE-POSITIVE" }])).verdict, "unverified");
  assert.equal((await observe([])).verdict, "unverified");
  assert.equal((await observe([{ ...issue, component: "other:app/a.ts" }])).verdict, "unverified");
  assert.equal((await observe([issue, issue])).verdict, "unverified");
  assert.equal((await observe(null)).verdict, "unverified");
  globalThis.fetch = async () => { throw new Error("network unavailable"); };
  assert.equal((await findingStatus("issue-1")).verdict, "unverified");
});
