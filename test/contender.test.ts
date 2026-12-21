import assert from "node:assert/strict";
import { text } from "node:stream/consumers";
import { test } from "node:test";
import { ContenderContainer } from "../src/index.ts";

void test("runs contender in a container", async () => {
  const container = await new ContenderContainer(["--version"]).start();
  try {
    const output = await text(await container.logs());
    assert.match(output, /^contender \d+\.\d+\.\d+/m);
  } finally {
    await container.stop();
  }
});
