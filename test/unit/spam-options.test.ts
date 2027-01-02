import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ContenderConfigurationError,
  Scenario,
  SpamOptions,
  TxType,
} from "../../src/index.ts";

const KEY =
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";

function configError(flag?: string) {
  return (error: unknown) => {
    assert.ok(error instanceof ContenderConfigurationError);
    if (flag) assert.equal(error.flag, flag);
    return true;
  };
}

describe("SpamOptions: one-shot spam", () => {
  it("builds a simple spam run of the transfers scenario", () => {
    const config = new SpamOptions().withTxsPerSecond(10).build();
    assert.deepEqual(config.args, [
      "spam",
      "--txs-per-second",
      "10",
      "--report-interval",
      "1",
      "transfers",
    ]);
    assert.deepEqual(config.command, ["contender", ...config.args]);
    assert.equal(config.scenario, Scenario.Transfers);
    assert.deepEqual(config.rate, { per: "second", count: 10 });
    assert.equal(config.duration, 10);
    assert.equal(config.rpcUrl, undefined);
  });

  it("chains every setter into flags before the scenario", () => {
    const config = new SpamOptions()
      .withScenario(Scenario.FillBlock)
      .withRpcUrl("http://node:8545")
      .withPrivateKeys(KEY)
      .withTps(20)
      .withDuration(3)
      .withPendingTimeout(2)
      .withAccountsPerAgent(5)
      .withMinBalance("1 ether")
      .withSeed(42)
      .withTxType(TxType.Legacy)
      .withReportInterval(2)
      .withEnv("testAddr", "0x13")
      .build();
    assert.deepEqual(config.args, [
      "spam",
      "--txs-per-second",
      "20",
      "--duration",
      "3",
      "--rpc-url",
      "http://node:8545",
      "--priv-key",
      KEY,
      "--pending-timeout",
      "2",
      "--accounts-per-agent",
      "5",
      "--min-balance",
      "1 ether",
      "--seed",
      "42",
      "--tx-type",
      "legacy",
      "--report-interval",
      "2",
      "--env",
      "testAddr=0x13",
      "fill-block",
    ]);
    assert.equal(config.rpcUrl, "http://node:8545");
    assert.equal(config.duration, 3);
  });

  it("sends per block with withTxsPerBlock / withTpb", () => {
    const config = new SpamOptions().withTpb(7).build();
    assert.deepEqual(config.rate, { per: "block", count: 7 });
    assert.deepEqual(config.args.slice(1, 3), ["--txs-per-block", "7"]);
  });

  it("runs a scenario file such as scenario:simple.toml", () => {
    const config = new SpamOptions()
      .withScenarioFile("scenario:simple.toml")
      .withTps(1)
      .build();
    assert.equal(config.scenario, "scenario:simple.toml");
    assert.equal(config.args.at(-1), "scenario:simple.toml");
  });

  it("appends private keys across calls", () => {
    const other = `0x${"1".repeat(64)}`;
    const args = new SpamOptions()
      .withPrivateKeys(KEY)
      .withPrivateKeys(other)
      .withTps(1)
      .build().args;
    assert.deepEqual(
      args.filter((_, i) => args[i - 1] === "--priv-key"),
      [KEY, other],
    );
  });

  it("is reusable: setters replace earlier values", () => {
    const options = new SpamOptions().withTps(1).withDuration(1);
    options.withTps(5).withDuration(2);
    const config = options.build();
    assert.deepEqual(config.rate, { per: "second", count: 5 });
    assert.equal(config.duration, 2);
  });
});

describe("SpamOptions: --report", () => {
  it("is off by default", () => {
    const config = new SpamOptions().withTps(1).build();
    assert.equal(config.report, false);
    assert.ok(!config.args.includes("--report"));
  });

  it("withReport() emits --report once, before --env and the scenario", () => {
    const config = new SpamOptions()
      .withScenario(Scenario.Erc20)
      .withRpcUrl("http://node:8545")
      .withPrivateKeys(KEY)
      .withTps(5)
      .withReport()
      .withReport()
      .withEnv("a", 1)
      .build();
    assert.deepEqual(config.args, [
      "spam",
      "--txs-per-second",
      "5",
      "--rpc-url",
      "http://node:8545",
      "--priv-key",
      KEY,
      "--report-interval",
      "1",
      "--report",
      "--env",
      "a=1",
      "erc20",
    ]);
    assert.equal(config.report, true);
    assert.deepEqual(config.command, ["contender", ...config.args]);
  });

  it("is a flag without a value, also with a scenario file", () => {
    const { args } = new SpamOptions()
      .withScenarioFile("scenario:simple.toml")
      .withTps(1)
      .withReport(true)
      .build();
    assert.deepEqual(args.slice(-2), ["--report", "scenario:simple.toml"]);
  });

  it("withReport(false) turns it off again", () => {
    const config = new SpamOptions()
      .withTps(1)
      .withReport()
      .withReport(false)
      .build();
    assert.equal(config.report, false);
    assert.ok(!config.args.includes("--report"));
  });

  it("works with burst()", () => {
    const { args } = new SpamOptions()
      .burst({ seconds: 2, tps: 3 })
      .withReport()
      .build();
    assert.deepEqual(args.slice(-2), ["--report", "transfers"]);
  });

  for (const bad of ["yes", 1, null] as unknown[]) {
    it(`rejects the non-boolean ${JSON.stringify(bad)}`, () => {
      assert.throws(
        () => new SpamOptions().withReport(bad as boolean),
        (error: unknown) =>
          configError("--report")(error) &&
          /SpamOptions\.withReport\(\): --report takes a boolean/.test(
            (error as Error).message,
          ),
      );
    });
  }
});

describe("SpamOptions: fixed-duration bursts", () => {
  it("burst() sets --duration and --txs-per-second together", () => {
    const config = new SpamOptions().burst({ seconds: 10, tps: 50 }).build();
    assert.deepEqual(config.args.slice(1, 5), [
      "--txs-per-second",
      "50",
      "--duration",
      "10",
    ]);
    assert.deepEqual(config.rate, { per: "second", count: 50 });
    assert.equal(config.duration, 10);
    assert.equal(config.expectedTransactions, 500);
  });

  it("replaces a per-block rate", () => {
    const config = new SpamOptions()
      .withTpb(3)
      .burst({ seconds: 2, tps: 5 })
      .build();
    assert.deepEqual(config.rate, { per: "second", count: 5 });
    assert.ok(!config.args.includes("--txs-per-block"));
  });

  it("validates its arguments", () => {
    assert.throws(
      () => new SpamOptions().burst({ seconds: 0, tps: 5 }),
      configError("--duration"),
    );
    assert.throws(
      () => new SpamOptions().burst({ seconds: 1, tps: 1.5 }),
      configError("--txs-per-second"),
    );
  });
});

describe("SpamOptions: validation", () => {
  it("requires a rate at build()", () => {
    assert.throws(
      () => new SpamOptions().build(),
      (error: unknown) =>
        configError("--txs-per-second")(error) &&
        /withTxsPerSecond\(\) or withTxsPerBlock\(\)/.test(
          (error as Error).message,
        ),
    );
  });

  it("rejects --txs-per-second together with --txs-per-block at once", () => {
    assert.throws(
      () => new SpamOptions().withTps(1).withTpb(1),
      (error: unknown) =>
        configError("--txs-per-block")(error) &&
        (error as ContenderConfigurationError).relatedFlags.includes(
          "--txs-per-second",
        ),
    );
    assert.throws(
      () => new SpamOptions().withTpb(1).withTps(1),
      configError("--txs-per-second"),
    );
  });

  it("rejects a scenario together with a scenario file", () => {
    assert.throws(
      () =>
        new SpamOptions()
          .withScenario(Scenario.Revert)
          .withScenarioFile("scenario:simple.toml"),
      configError(),
    );
    assert.throws(
      () =>
        new SpamOptions()
          .withScenarioFile("scenario:simple.toml")
          .withScenario(Scenario.Revert),
      configError(),
    );
  });

  for (const [name, set, flag] of [
    ["tps 0", (o: SpamOptions) => o.withTps(0), "--txs-per-second"],
    ["tps NaN", (o: SpamOptions) => o.withTps(Number.NaN), "--txs-per-second"],
    ["tpb -1", (o: SpamOptions) => o.withTpb(-1), "--txs-per-block"],
    ["duration 1.5", (o: SpamOptions) => o.withDuration(1.5), "--duration"],
    [
      "pending timeout -1",
      (o: SpamOptions) => o.withPendingTimeout(-1),
      "--pending-timeout",
    ],
    [
      "accounts 0",
      (o: SpamOptions) => o.withAccountsPerAgent(0),
      "--accounts-per-agent",
    ],
    [
      "report interval 0",
      (o: SpamOptions) => o.withReportInterval(0),
      "--report-interval",
    ],
    ["rpc url", (o: SpamOptions) => o.withRpcUrl("node:8545"), "--rpc-url"],
    [
      "private key",
      (o: SpamOptions) => o.withPrivateKeys("0x12"),
      "--priv-key",
    ],
    ["min balance", (o: SpamOptions) => o.withMinBalance(" "), "--min-balance"],
    ["seed", (o: SpamOptions) => o.withSeed(""), "--seed"],
    [
      "tx type",
      (o: SpamOptions) => o.withTxType("eip9999" as TxType),
      "--tx-type",
    ],
    [
      "scenario",
      (o: SpamOptions) => o.withScenario("nope" as Scenario),
      undefined,
    ],
    ["scenario file", (o: SpamOptions) => o.withScenarioFile(""), undefined],
    ["env key", (o: SpamOptions) => o.withEnv("a=b", "c"), "--env"],
  ] as const) {
    it(`rejects an invalid ${name}`, () => {
      assert.throws(() => set(new SpamOptions()), configError(flag));
    });
  }

  it("allows a pending timeout of 0 blocks", () => {
    const args = new SpamOptions()
      .withTps(1)
      .withPendingTimeout(0)
      .build().args;
    assert.ok(args.join(" ").includes("--pending-timeout 0"));
  });

  it("errors name the method and the flag", () => {
    assert.throws(
      () => new SpamOptions().withDuration(-3),
      /SpamOptions\.withDuration\(\): --duration must be a positive integer, got -3/,
    );
  });
});
