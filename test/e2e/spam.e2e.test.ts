import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
  AnvilContainer,
  AnvilOptions,
  type StartedAnvilContainer,
} from "@hellaweb3/foundryanvil-testcontainers-nodejs";
import {
  ContenderContainer,
  ContenderRunError,
  Scenario,
  SpamOptions,
} from "../../src/index.ts";

/** Counts the transactions anvil has mined. */
async function minedTransactions(anvil: StartedAnvilContainer) {
  const latest = await anvil.testClient.getBlockNumber();
  let total = 0;
  for (let n = 0n; n <= latest; n++) {
    total += await anvil.testClient.getBlockTransactionCount({
      blockNumber: n,
    });
  }
  return total;
}

describe("contender spam against anvil", () => {
  let anvil: StartedAnvilContainer;
  let funder: string;

  before(async () => {
    // Interval mining, so contender's pending-receipt wait sees new blocks.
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

  it("one-shot: a single spam run to completion", async () => {
    const before = await minedTransactions(anvil);
    const result = await new ContenderContainer(
      new SpamOptions()
        .withScenario(Scenario.Transfers)
        .withPrivateKeys(funder)
        .withTps(10)
        .withDuration(2)
        .withPendingTimeout(3),
    )
      .withTarget(anvil)
      .run();

    assert.equal(result.exitCode, 0);
    assert.equal(typeof result.runId, "number");
    assert.ok(result.txsSent > 0, result.logs);
    assert.equal(result.txsFailed, 0);
    assert.equal(result.txsConfirmed, result.txsSent);
    assert.match(result.configuration.rpcUrl, /^http:\/\/[\d.]+:8545$/);
    // Spam plus funding transactions landed on the node.
    const landed = (await minedTransactions(anvil)) - before;
    assert.ok(landed >= result.txsConfirmed, `${landed} mined`);
  });

  it("fixed-duration burst: --duration 5 --tps 20", async () => {
    const result = await new ContenderContainer(
      new SpamOptions()
        .burst({ seconds: 5, tps: 20 })
        .withPrivateKeys(funder)
        .withPendingTimeout(3),
    )
      .withTarget(anvil)
      .run();

    const { expectedTransactions, duration } = result.configuration;
    assert.equal(expectedTransactions, 100);
    assert.ok(
      result.txsSent >= expectedTransactions * 0.75 &&
        result.txsSent <= expectedTransactions,
      `sent ${result.txsSent} of ${expectedTransactions}`,
    );
    assert.equal(result.txsConfirmed, result.txsSent);
    assert.ok(result.progress.length >= duration, "a report per second");
  });

  it("fails with the exit code and logs when the node is unreachable", async () => {
    await assert.rejects(
      new ContenderContainer(new SpamOptions().withTps(1).withDuration(1))
        .withTarget(anvil, 1)
        .run(),
      (error: unknown) =>
        error instanceof ContenderRunError &&
        error.exitCode === 1 &&
        /Connection refused/.test(error.logs ?? ""),
    );
  });
});
