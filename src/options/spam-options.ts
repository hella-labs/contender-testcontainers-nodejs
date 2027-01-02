import { ContenderConfigurationError } from "../errors.ts";
import { privateKeys, rpcUrl, testFile } from "./validation.ts";

/** Executable started in the container. */
export const CONTENDER_EXECUTABLE = "contender";
/** contender's default `--duration`. */
export const DEFAULT_DURATION = 10;
/** `--report-interval` set unless overridden: feeds `SpamResult.progress`. */
export const DEFAULT_REPORT_INTERVAL = 1;

/** Built-in scenarios (`contender spam <scenario>`), no scenario file needed. */
export const Scenario = {
  Transfers: "transfers",
  FillBlock: "fill-block",
  Revert: "revert",
  Storage: "storage",
  Stress: "stress",
  Erc20: "erc20",
  UniV2: "uni-v2",
  Blobs: "blobs",
  SetCode: "set-code",
  EthFunctions: "eth-functions",
} as const;
export type Scenario = (typeof Scenario)[keyof typeof Scenario];

/** Transaction types (`--tx-type`). */
export const TxType = {
  Legacy: "legacy",
  Eip1559: "eip1559",
  Eip4844: "eip4844",
  Eip7702: "eip7702",
} as const;
export type TxType = (typeof TxType)[keyof typeof TxType];

/** Send rate: `--txs-per-second` or `--txs-per-block`. */
export interface SpamRate {
  readonly per: "second" | "block";
  readonly count: number;
}

/** Validated, immutable result of {@link SpamOptions.build}. */
export interface SpamConfiguration {
  /** Arguments without the executable, e.g. `["spam", "--txs-per-second", "50", ..., "transfers"]`. */
  readonly args: readonly string[];
  /** `["contender", ...args]`. */
  readonly command: readonly string[];
  /** Built-in scenario or scenario file. */
  readonly scenario: string;
  readonly rate: SpamRate;
  /** Seconds (per-second rate) or blocks (per-block rate). */
  readonly duration: number;
  /** `rate.count * duration`. */
  readonly expectedTransactions: number;
  readonly rpcUrl?: string;
  /** Whether contender generates a report after spamming (`--report`). */
  readonly report: boolean;
}

const SCENARIOS = new Set<string>(Object.values(Scenario));
const TX_TYPES = new Set<string>(Object.values(TxType));
const ENV_KEY = /^[A-Za-z_]\w*$/;

type ValueFlag =
  | "--txs-per-second"
  | "--txs-per-block"
  | "--duration"
  | "--rpc-url"
  | "--pending-timeout"
  | "--accounts-per-agent"
  | "--min-balance"
  | "--seed"
  | "--tx-type"
  | "--report-interval";

/** Order of the flags on the command line. */
const FLAG_ORDER: readonly ValueFlag[] = [
  "--txs-per-second",
  "--txs-per-block",
  "--duration",
  "--rpc-url",
  "--pending-timeout",
  "--accounts-per-agent",
  "--min-balance",
  "--seed",
  "--tx-type",
  "--report-interval",
];

const RATE_METHODS = {
  "--txs-per-second": "withTxsPerSecond",
  "--txs-per-block": "withTxsPerBlock",
} as const;

/**
 * `contender spam` flags, fluently. Invalid values and conflicts throw at once
 * ({@link ContenderConfigurationError}); a missing rate throws at `build()`.
 * @example new SpamOptions().withScenario(Scenario.Transfers).burst({ seconds: 10, tps: 50 })
 */
export class SpamOptions {
  readonly #values = new Map<ValueFlag, string>();
  readonly #privateKeys: string[] = [];
  readonly #env: string[] = [];
  #scenario?: Scenario;
  #scenarioFile?: string;
  #report = false;

  /** A built-in scenario (default {@link Scenario.Transfers}). */
  public withScenario(scenario: Scenario): this {
    if (!SCENARIOS.has(scenario)) {
      throw this.error(
        "withScenario",
        `unknown scenario "${String(scenario)}"; expected one of ${[...SCENARIOS].join(", ")}`,
      );
    }
    if (this.#scenarioFile !== undefined) {
      throw this.error(
        "withScenario",
        `conflicts with withScenarioFile("${this.#scenarioFile}"); contender runs one scenario`,
      );
    }
    this.#scenario = scenario;
    return this;
  }

  /** A scenario file inside the image, e.g. `"scenario:simple.toml"` ([TESTFILE]). */
  public withScenarioFile(scenarioFile: string): this {
    const file = testFile("SpamOptions.withScenarioFile", scenarioFile);
    if (this.#scenario !== undefined) {
      throw this.error(
        "withScenarioFile",
        `conflicts with withScenario("${this.#scenario}"); contender runs one scenario`,
      );
    }
    this.#scenarioFile = file;
    return this;
  }

  /** JSON-RPC URL of the node to spam (`--rpc-url`). For a container, prefer `ContenderContainer.withTarget()`. */
  public withRpcUrl(url: string): this {
    return this.set("--rpc-url", rpcUrl("SpamOptions.withRpcUrl", url));
  }

  /** Keys that fund the spammer accounts (`--priv-key`, repeatable). */
  public withPrivateKeys(...keys: string[]): this {
    this.#privateKeys.push(...privateKeys("SpamOptions.withPrivateKeys", keys));
    return this;
  }

  /** Transactions per second (`--txs-per-second`). Conflicts with {@link withTxsPerBlock}. */
  public withTxsPerSecond(tps: number): this {
    return this.setRate("--txs-per-second", tps);
  }

  /** Alias of {@link withTxsPerSecond}. */
  public withTps(tps: number): this {
    return this.withTxsPerSecond(tps);
  }

  /** Transactions per block (`--txs-per-block`). Conflicts with {@link withTxsPerSecond}. */
  public withTxsPerBlock(tpb: number): this {
    return this.setRate("--txs-per-block", tpb);
  }

  /** Alias of {@link withTxsPerBlock}. */
  public withTpb(tpb: number): this {
    return this.withTxsPerBlock(tpb);
  }

  /** Seconds, or blocks with a per-block rate (`--duration`, default 10). */
  public withDuration(duration: number): this {
    return this.set(
      "--duration",
      positiveInteger("withDuration", "--duration", duration),
    );
  }

  /**
   * A fixed-duration load burst: `tps` transactions per second for `seconds`
   * (`--txs-per-second <tps> --duration <seconds>`). Replaces any earlier rate.
   */
  public burst({ seconds, tps }: { seconds: number; tps: number }): this {
    const duration = positiveInteger("burst", "--duration", seconds);
    const rate = positiveInteger("burst", "--txs-per-second", tps);
    this.#values.delete("--txs-per-block");
    return this.set("--txs-per-second", rate).set("--duration", duration);
  }

  /** Blocks to wait for pending transactions to land (`--pending-timeout`, default 12). */
  public withPendingTimeout(blocks: number): this {
    return this.set(
      "--pending-timeout",
      integer("withPendingTimeout", "--pending-timeout", blocks, 0),
    );
  }

  /** Accounts generated per agent (`--accounts-per-agent`, default 10). */
  public withAccountsPerAgent(accounts: number): this {
    return this.set(
      "--accounts-per-agent",
      positiveInteger("withAccountsPerAgent", "--accounts-per-agent", accounts),
    );
  }

  /** Minimum balance of each spammer account, with units, e.g. `"0.01 ether"` (`--min-balance`). */
  public withMinBalance(amount: string): this {
    return this.set(
      "--min-balance",
      nonEmpty("withMinBalance", "--min-balance", amount),
    );
  }

  /** Seed for generated transactions (`--seed`). */
  public withSeed(seed: string | number | bigint): this {
    return this.set("--seed", nonEmpty("withSeed", "--seed", String(seed)));
  }

  /** Transaction type (`--tx-type`, default eip1559). */
  public withTxType(txType: TxType): this {
    if (!TX_TYPES.has(txType)) {
      throw this.error(
        "withTxType",
        `--tx-type must be one of ${[...TX_TYPES].join(", ")}, got "${String(txType)}"`,
        "--tx-type",
      );
    }
    return this.set("--tx-type", txType);
  }

  /** Seconds between JSON progress reports (`--report-interval`, default here 1). */
  public withReportInterval(seconds: number): this {
    return this.set(
      "--report-interval",
      positiveInteger("withReportInterval", "--report-interval", seconds),
    );
  }

  /**
   * Generates a report of the run after spamming (`--report`, alias of
   * `--gen-report`). contender writes it to its data directory inside the
   * container. Pass `false` to turn it off again.
   */
  public withReport(enabled: boolean = true): this {
    if (typeof enabled !== "boolean") {
      throw this.error(
        "withReport",
        `--report takes a boolean, got ${typeof enabled} ${String(enabled)}`,
        "--report",
      );
    }
    this.#report = enabled;
    return this;
  }

  /** Overrides a scenario parameter (`--env KEY=VALUE`). */
  public withEnv(key: string, value: string | number | bigint): this {
    if (typeof key !== "string" || !ENV_KEY.test(key)) {
      throw this.error(
        "withEnv",
        `--env key must be an identifier, got "${String(key)}"`,
        "--env",
      );
    }
    this.#env.push(`${key}=${String(value)}`);
    return this;
  }

  /** Validates the options and returns the command line (no Docker). */
  public build(overrides: { rpcUrl?: string } = {}): SpamConfiguration {
    const values = new Map(this.#values);
    if (overrides.rpcUrl !== undefined)
      values.set("--rpc-url", overrides.rpcUrl);
    if (!values.has("--report-interval")) {
      values.set("--report-interval", String(DEFAULT_REPORT_INTERVAL));
    }
    const perBlock = values.get("--txs-per-block");
    const perSecond = values.get("--txs-per-second");
    const count = perBlock ?? perSecond;
    if (count === undefined) {
      throw new ContenderConfigurationError(
        "SpamOptions.build(): set a rate with withTxsPerSecond() or withTxsPerBlock() (or burst()); contender requires one",
        {
          flag: "--txs-per-second",
          relatedFlags: ["--txs-per-block"],
        },
      );
    }

    const scenario = this.#scenarioFile ?? this.#scenario ?? Scenario.Transfers;
    const args = ["spam"];
    for (const flag of FLAG_ORDER) {
      const value = values.get(flag);
      if (value !== undefined) args.push(flag, value);
    }
    // --priv-key and --env repeat; keep them after the single-valued flags.
    const priv = this.#privateKeys.flatMap((key) => ["--priv-key", key]);
    const env = this.#env.flatMap((pair) => ["--env", pair]);
    const rpcIndex = args.indexOf("--rpc-url");
    const insertAt = rpcIndex === -1 ? args.length : rpcIndex + 2;
    args.splice(insertAt, 0, ...priv);
    if (this.#report) args.push("--report");
    args.push(...env, scenario);

    const duration = Number(values.get("--duration") ?? DEFAULT_DURATION);
    return Object.freeze({
      args: Object.freeze(args),
      command: Object.freeze([CONTENDER_EXECUTABLE, ...args]),
      scenario,
      rate: Object.freeze({
        per: perBlock === undefined ? "second" : "block",
        count: Number(count),
      }),
      duration,
      expectedTransactions: Number(count) * duration,
      rpcUrl: values.get("--rpc-url"),
      report: this.#report,
    });
  }

  private setRate(
    flag: "--txs-per-second" | "--txs-per-block",
    value: number,
  ): this {
    const other =
      flag === "--txs-per-second" ? "--txs-per-block" : "--txs-per-second";
    if (this.#values.has(other)) {
      throw new ContenderConfigurationError(
        `SpamOptions.${RATE_METHODS[flag]}(): ${flag} conflicts with ${RATE_METHODS[other]}() (${other}); contender takes one rate`,
        { flag, relatedFlags: [other] },
      );
    }
    return this.set(flag, positiveInteger(RATE_METHODS[flag], flag, value));
  }

  private set(flag: ValueFlag, value: string): this {
    this.#values.set(flag, value);
    return this;
  }

  private error(
    method: string,
    message: string,
    flag?: string,
  ): ContenderConfigurationError {
    return new ContenderConfigurationError(
      `SpamOptions.${method}(): ${message}`,
      {
        flag,
      },
    );
  }
}

function integer(
  method: string,
  flag: string,
  value: number,
  min: number,
): string {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < min
  ) {
    const what = min === 0 ? "a non-negative integer" : "a positive integer";
    throw new ContenderConfigurationError(
      `SpamOptions.${method}(): ${flag} must be ${what}, got ${String(value)}`,
      { flag },
    );
  }
  return String(value);
}

function positiveInteger(method: string, flag: string, value: number): string {
  return integer(method, flag, value, 1);
}

function nonEmpty(method: string, flag: string, value: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new ContenderConfigurationError(
      `SpamOptions.${method}(): ${flag} must be a non-empty string`,
      { flag },
    );
  }
  return value;
}
