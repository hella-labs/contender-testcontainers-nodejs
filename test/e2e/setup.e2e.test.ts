import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
  AnvilContainer,
  AnvilOptions,
  type StartedAnvilContainer,
} from "@hellaweb3/foundryanvil-testcontainers-nodejs";
import {
  ContenderRunError,
  ContenderSetupContainer,
  SetupOptions,
} from "../../src/index.ts";

describe("contender setup against anvil", () => {
  let anvil: StartedAnvilContainer;
  let funder: string;

  before(async () => {
    anvil = await new AnvilContainer(
      new AnvilOptions().mining.withBlockTime(1).logs.quiet(),
    ).start();
    const [account] = await anvil.accounts();
    assert.ok(account?.privateKey);
    funder = account.privateKey;
  });

  after(async () => {
    await anvil?.stop();
  });

  it("deploys a built-in scenario's contracts", async () => {
    const blockBefore = await anvil.testClient.getBlockNumber();
    const result = await new ContenderSetupContainer(
      new SetupOptions("scenario:simple.toml").withPrivateKeys(funder),
    )
      .withTarget(anvil)
      .run();

    assert.equal(result.exitCode, 0, result.logs);
    assert.deepEqual(result.command.slice(0, 2), ["contender", "setup"]);
    assert.match(result.configuration.rpcUrl, /^http:\/\/[\d.]+:8545$/);
    assert.ok(
      (await anvil.testClient.getBlockNumber()) > blockBefore,
      "setup transactions were mined",
    );
  });

  it("fails with the exit code and logs when the node is unreachable", async () => {
    await assert.rejects(
      new ContenderSetupContainer(new SetupOptions("scenario:simple.toml"))
        .withTarget(anvil, 1)
        .run(),
      (error: unknown) =>
        error instanceof ContenderRunError &&
        error.exitCode !== 0 &&
        (error.logs ?? "").length > 0,
    );
  });
});
