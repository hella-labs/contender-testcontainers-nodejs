import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ContenderConfigurationError,
  SetupOptions,
  SpamOptions,
} from "../../src/index.ts";

const KEY =
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
const KEY2 =
  "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d";

function configError(flag?: string) {
  return (error: unknown) => {
    assert.ok(error instanceof ContenderConfigurationError);
    assert.equal(error.flag, flag);
    return true;
  };
}

describe("SetupOptions: command construction", () => {
  it("builds `contender setup <testfile>`", () => {
    const config = new SetupOptions("scenario:simple.toml").build();
    assert.deepEqual(config.args, ["setup", "scenario:simple.toml"]);
    assert.deepEqual(config.command, [
      "contender",
      "setup",
      "scenario:simple.toml",
    ]);
    assert.equal(config.testFile, "scenario:simple.toml");
    assert.equal(config.rpcUrl, undefined);
  });

  it("puts --rpc-url and repeated --priv-key before the test file", () => {
    const config = new SetupOptions()
      .withScenarioFile("/scenarios/uniV2.toml")
      .withRpcUrl("http://node:8545")
      .withPrivateKeys(KEY)
      .withPrivateKeys(KEY2)
      .build();
    assert.deepEqual(config.args, [
      "setup",
      "--rpc-url",
      "http://node:8545",
      "--priv-key",
      KEY,
      "--priv-key",
      KEY2,
      "/scenarios/uniV2.toml",
    ]);
    assert.equal(config.rpcUrl, "http://node:8545");
  });

  it("withPrivateKeys() takes several keys at once", () => {
    const { args } = new SetupOptions("scenario:simple.toml")
      .withPrivateKeys(KEY, KEY2)
      .build();
    assert.deepEqual(args.slice(1, -1), [
      "--priv-key",
      KEY,
      "--priv-key",
      KEY2,
    ]);
  });

  it("the last withScenarioFile() / withRpcUrl() wins", () => {
    const config = new SetupOptions("scenario:a.toml")
      .withScenarioFile("scenario:b.toml")
      .withRpcUrl("http://a:1")
      .withRpcUrl("wss://b:2")
      .build();
    assert.equal(config.testFile, "scenario:b.toml");
    assert.equal(config.rpcUrl, "wss://b:2");
  });

  it("build({ rpcUrl }) overrides the configured URL", () => {
    const config = new SetupOptions("scenario:simple.toml").build({
      rpcUrl: "http://10.0.0.7:8545",
    });
    assert.deepEqual(config.args, [
      "setup",
      "--rpc-url",
      "http://10.0.0.7:8545",
      "scenario:simple.toml",
    ]);
  });

  it("returns a frozen configuration", () => {
    const config = new SetupOptions("scenario:simple.toml").build();
    assert.ok(Object.isFrozen(config));
    assert.ok(Object.isFrozen(config.args));
    assert.ok(Object.isFrozen(config.command));
  });
});

describe("SetupOptions: validation", () => {
  it("requires a test file at build()", () => {
    assert.throws(
      () => new SetupOptions().withPrivateKeys(KEY).build(),
      (error: unknown) =>
        configError()(error) &&
        /SetupOptions\.build\(\).*withScenarioFile\(\)/.test(
          (error as Error).message,
        ),
    );
  });

  for (const bad of ["", "   "]) {
    it(`rejects the empty test file ${JSON.stringify(bad)}`, () => {
      assert.throws(
        () => new SetupOptions(bad),
        /SetupOptions\.withScenarioFile\(\): requires a non-empty scenario file/,
      );
      assert.throws(
        () => new SetupOptions().withScenarioFile(bad),
        configError(),
      );
    });
  }

  for (const bad of ["node:8545", "ftp://node", "not a url", ""]) {
    it(`rejects --rpc-url ${JSON.stringify(bad)}`, () => {
      assert.throws(
        () => new SetupOptions().withRpcUrl(bad),
        configError("--rpc-url"),
      );
    });
  }

  for (const bad of [
    "0x1234",
    KEY.slice(2),
    `${KEY}00`,
    `0x${"g".repeat(64)}`,
  ]) {
    it(`rejects --priv-key ${bad.slice(0, 12)}…`, () => {
      assert.throws(
        () => new SetupOptions().withPrivateKeys(KEY, bad),
        configError("--priv-key"),
      );
    });
  }

  it("a rejected key adds none of the keys passed with it", () => {
    const options = new SetupOptions("scenario:simple.toml");
    assert.throws(() => options.withPrivateKeys(KEY, "0x12"));
    assert.deepEqual(options.build().args, ["setup", "scenario:simple.toml"]);
  });

  it("validates exactly as SpamOptions does, apart from the class name", () => {
    const messageOf = (fn: () => unknown) => {
      try {
        fn();
      } catch (error) {
        return (error as Error).message.replace(/^\w+Options\./, "");
      }
      assert.fail("expected a throw");
    };
    assert.equal(
      messageOf(() => new SetupOptions().withRpcUrl("ftp://x")),
      messageOf(() => new SpamOptions().withRpcUrl("ftp://x")),
    );
    assert.equal(
      messageOf(() => new SetupOptions().withPrivateKeys("0x1")),
      messageOf(() => new SpamOptions().withPrivateKeys("0x1")),
    );
  });
});
