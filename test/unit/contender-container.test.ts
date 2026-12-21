import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ContainerExitWaitStrategy,
  ContenderConfigurationError,
  ContenderContainer,
  ContenderRunError,
  DEFAULT_CONTENDER_IMAGE,
  type RpcTarget,
  SpamOptions,
} from "../../src/index.ts";

/** A started node on a Docker network, as `StartedAnvilContainer` is. */
function fakeTarget(
  overrides: Partial<{ networks: string[]; ip: string; port: number }> = {},
): RpcTarget {
  const { networks = ["bridge"], ip = "172.17.0.5", port } = overrides;
  return {
    getNetworkNames: () => networks,
    getIpAddress: (network: string) => {
      assert.equal(network, networks[0]);
      return ip;
    },
    ...(port === undefined ? {} : { configuration: { port } }),
  };
}

/** GenericContainer keeps the Docker create options in protected fields. */
function createOpts(container: ContenderContainer) {
  const fields = container as unknown as {
    createOpts: { Image: string; Entrypoint?: string[]; Cmd?: string[] };
    networkMode?: string;
  };
  return { ...fields.createOpts, NetworkMode: fields.networkMode };
}

const burst = () => new SpamOptions().burst({ seconds: 10, tps: 50 });

describe("ContenderContainer.prepare()", () => {
  it("defaults to the pinned flashbots/contender image", () => {
    const container = new ContenderContainer(burst());
    assert.equal(createOpts(container).Image, DEFAULT_CONTENDER_IMAGE);
    assert.equal(DEFAULT_CONTENDER_IMAGE, "flashbots/contender:0.10.3");
  });

  it("accepts another image", () => {
    const container = new ContenderContainer(
      burst(),
      "flashbots/contender:latest",
    );
    assert.equal(createOpts(container).Image, "flashbots/contender:latest");
  });

  it("runs `contender spam ...` against withRpcUrl()", () => {
    const container = new ContenderContainer(
      burst().withRpcUrl("http://node.example:8545"),
    );
    const config = container.prepare();
    assert.equal(config.rpcUrl, "http://node.example:8545");
    assert.equal(config.networkMode, undefined);
    assert.deepEqual(createOpts(container).Entrypoint, ["contender"]);
    assert.deepEqual(createOpts(container).Cmd, [...config.args]);
    assert.deepEqual(config.command, ["contender", ...config.args]);
    assert.equal(config.args[0], "spam");
  });

  it("withTarget() points contender at a started container on its network", () => {
    const container = new ContenderContainer(burst()).withTarget(
      fakeTarget({ networks: ["my-net", "bridge"], ip: "10.0.0.7" }),
    );
    const config = container.prepare();
    assert.equal(config.rpcUrl, "http://10.0.0.7:8545");
    assert.equal(config.networkMode, "my-net");
    assert.equal(createOpts(container).NetworkMode, "my-net");
    const args = config.args;
    assert.equal(args[args.indexOf("--rpc-url") + 1], "http://10.0.0.7:8545");
    assert.equal(args.at(-1), "transfers");
  });

  it("withTarget() uses the target's configured port, or an explicit one", () => {
    const fromTarget = new ContenderContainer(burst())
      .withTarget(fakeTarget({ port: 9545 }))
      .prepare();
    assert.equal(fromTarget.rpcUrl, "http://172.17.0.5:9545");
    const explicit = new ContenderContainer(burst())
      .withTarget(fakeTarget({ port: 9545 }), 7777)
      .prepare();
    assert.equal(explicit.rpcUrl, "http://172.17.0.5:7777");
  });

  it("is idempotent", () => {
    const container = new ContenderContainer(burst()).withTarget(fakeTarget());
    assert.deepEqual(container.prepare(), container.prepare());
  });

  it("exposes the options it was created with", () => {
    const options = burst();
    assert.equal(new ContenderContainer(options).spamOptions, options);
  });
});

describe("ContenderContainer: configuration errors", () => {
  it("requires an SpamOptions instance", () => {
    assert.throws(
      () => new ContenderContainer({} as SpamOptions),
      /expects a SpamOptions instance/,
    );
  });

  it("requires a node to spam", () => {
    assert.throws(
      () => new ContenderContainer(burst()).prepare(),
      (error: unknown) =>
        error instanceof ContenderConfigurationError &&
        /withRpcUrl\(\) or ContenderContainer\.withTarget\(\)/.test(
          error.message,
        ),
    );
  });

  it("rejects withRpcUrl() together with withTarget()", () => {
    assert.throws(
      () =>
        new ContenderContainer(burst().withRpcUrl("http://node:8545"))
          .withTarget(fakeTarget())
          .prepare(),
      (error: unknown) =>
        error instanceof ContenderConfigurationError &&
        error.flag === "--rpc-url",
    );
  });

  for (const host of ["localhost", "127.0.0.1", "[::1]"]) {
    it(`explains that ${host} is the contender container itself`, () => {
      assert.throws(
        () =>
          new ContenderContainer(
            burst().withRpcUrl(`http://${host}:8545`),
          ).prepare(),
        /inside the contender container.*withTarget\(\)/s,
      );
    });
  }

  it("rejects a target on no network", () => {
    assert.throws(
      () =>
        new ContenderContainer(burst())
          .withTarget(fakeTarget({ networks: [] }))
          .prepare(),
      /not attached to any Docker network/,
    );
  });

  it("rejects an invalid port", () => {
    assert.throws(
      () => new ContenderContainer(burst()).withTarget(fakeTarget(), 0),
      ContenderConfigurationError,
    );
  });

  it("reports spam option errors before Docker is touched", async () => {
    await assert.rejects(
      new ContenderContainer(new SpamOptions().withRpcUrl("http://n:1")).run(),
      ContenderConfigurationError,
    );
  });
});

describe("ContainerExitWaitStrategy", () => {
  const client = (state: Record<string, unknown>) =>
    ({
      getContainer: () => ({
        inspect: () => Promise.resolve({ State: state }),
      }),
    }) as unknown as Parameters<
      ContainerExitWaitStrategy["checkStartupState"]
    >[0];

  it("waits while the container is created or running", async () => {
    const strategy = new ContainerExitWaitStrategy();
    for (const Status of ["created", "running", "restarting"]) {
      assert.equal(
        await strategy.checkStartupState(client({ Status }), "id"),
        "PENDING",
      );
    }
    assert.equal(strategy.exitCode, undefined);
  });

  it("succeeds on exit, whatever the code, and records it", async () => {
    const strategy = new ContainerExitWaitStrategy();
    assert.equal(
      await strategy.checkStartupState(
        client({ Status: "exited", ExitCode: 1 }),
        "id",
      ),
      "SUCCESS",
    );
    assert.equal(strategy.exitCode, 1);
  });
});

describe("ContenderRunError", () => {
  it("carries the command, exit code and logs", () => {
    const error = new ContenderRunError("failed", {
      command: ["contender", "spam"],
      exitCode: 1,
      logs: "boom",
    });
    assert.equal(error.name, "ContenderRunError");
    assert.deepEqual(error.command, ["contender", "spam"]);
    assert.equal(error.exitCode, 1);
    assert.equal(error.logs, "boom");
  });
});
