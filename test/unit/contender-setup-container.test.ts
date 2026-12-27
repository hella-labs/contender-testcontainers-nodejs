import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ContenderConfigurationError,
  ContenderSetupContainer,
  DEFAULT_CONTENDER_IMAGE,
  type RpcTarget,
  SetupOptions,
} from "../../src/index.ts";

const KEY =
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";

function fakeTarget(
  overrides: Partial<{ networks: string[]; ip: string; port: number }> = {},
): RpcTarget {
  const { networks = ["bridge"], ip = "172.17.0.5", port } = overrides;
  return {
    getNetworkNames: () => networks,
    getIpAddress: () => ip,
    ...(port === undefined ? {} : { configuration: { port } }),
  };
}

function createOpts(container: ContenderSetupContainer) {
  const fields = container as unknown as {
    createOpts: { Image: string; Entrypoint?: string[]; Cmd?: string[] };
    networkMode?: string;
  };
  return { ...fields.createOpts, NetworkMode: fields.networkMode };
}

const simple = () =>
  new SetupOptions("scenario:simple.toml").withPrivateKeys(KEY);

describe("ContenderSetupContainer.prepare()", () => {
  it("defaults to the pinned flashbots/contender image, or another", () => {
    assert.equal(
      createOpts(new ContenderSetupContainer(simple())).Image,
      DEFAULT_CONTENDER_IMAGE,
    );
    assert.equal(
      createOpts(new ContenderSetupContainer(simple(), "contender:dev")).Image,
      "contender:dev",
    );
  });

  it("runs `contender setup ...` against withRpcUrl()", () => {
    const container = new ContenderSetupContainer(
      simple().withRpcUrl("http://node.example:8545"),
    );
    const config = container.prepare();
    assert.deepEqual(config.command, [
      "contender",
      "setup",
      "--rpc-url",
      "http://node.example:8545",
      "--priv-key",
      KEY,
      "scenario:simple.toml",
    ]);
    assert.equal(config.networkMode, undefined);
    assert.deepEqual(createOpts(container).Entrypoint, ["contender"]);
    assert.deepEqual(createOpts(container).Cmd, [...config.args]);
  });

  it("withTarget() points contender at a started container on its network", () => {
    const container = new ContenderSetupContainer(simple()).withTarget(
      fakeTarget({ networks: ["my-net"], ip: "10.0.0.7", port: 9545 }),
    );
    const config = container.prepare();
    assert.equal(config.rpcUrl, "http://10.0.0.7:9545");
    assert.equal(config.networkMode, "my-net");
    assert.equal(createOpts(container).NetworkMode, "my-net");
    assert.deepEqual(config.args.slice(0, 3), [
      "setup",
      "--rpc-url",
      "http://10.0.0.7:9545",
    ]);
    assert.equal(config.args.at(-1), "scenario:simple.toml");
  });

  it("withTarget() takes an explicit port, defaulting to 8545", () => {
    assert.equal(
      new ContenderSetupContainer(simple()).withTarget(fakeTarget()).prepare()
        .rpcUrl,
      "http://172.17.0.5:8545",
    );
    assert.equal(
      new ContenderSetupContainer(simple())
        .withTarget(fakeTarget({ port: 9545 }), 7777)
        .prepare().rpcUrl,
      "http://172.17.0.5:7777",
    );
  });

  it("is idempotent and exposes its options", () => {
    const options = simple();
    const container = new ContenderSetupContainer(options).withTarget(
      fakeTarget(),
    );
    assert.equal(container.prepare(), container.prepare());
    assert.equal(container.setupOptions, options);
  });
});

describe("ContenderSetupContainer: configuration errors", () => {
  it("requires a SetupOptions instance", () => {
    assert.throws(
      () => new ContenderSetupContainer({} as SetupOptions),
      /expects a SetupOptions instance/,
    );
  });

  it("requires a node to set up on", () => {
    assert.throws(
      () => new ContenderSetupContainer(simple()).prepare(),
      /no node to set up on; set SetupOptions\.withRpcUrl\(\) or ContenderSetupContainer\.withTarget\(\)/,
    );
  });

  it("rejects withRpcUrl() together with withTarget()", () => {
    assert.throws(
      () =>
        new ContenderSetupContainer(simple().withRpcUrl("http://node:8545"))
          .withTarget(fakeTarget())
          .prepare(),
      (error: unknown) =>
        error instanceof ContenderConfigurationError &&
        error.flag === "--rpc-url" &&
        /conflicts with SetupOptions\.withRpcUrl/.test(error.message),
    );
  });

  it("explains that localhost is the contender container itself", () => {
    assert.throws(
      () =>
        new ContenderSetupContainer(
          simple().withRpcUrl("http://127.0.0.1:8545"),
        ).prepare(),
      /inside the contender container.*withTarget\(\)/s,
    );
  });

  it("rejects a target on no network and an invalid port", () => {
    assert.throws(
      () =>
        new ContenderSetupContainer(simple())
          .withTarget(fakeTarget({ networks: [] }))
          .prepare(),
      /not attached to any Docker network/,
    );
    assert.throws(
      () => new ContenderSetupContainer(simple()).withTarget(fakeTarget(), 0),
      ContenderConfigurationError,
    );
  });

  it("reports a missing test file before Docker is touched", async () => {
    await assert.rejects(
      new ContenderSetupContainer(
        new SetupOptions().withRpcUrl("http://n:1"),
      ).run(),
      /SetupOptions\.build\(\)/,
    );
  });
});
