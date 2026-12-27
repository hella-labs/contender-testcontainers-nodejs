import { ContenderConfigurationError } from "../errors.ts";
import { CONTENDER_EXECUTABLE } from "./spam-options.ts";
import { privateKeys, rpcUrl, testFile } from "./validation.ts";

/** Validated, immutable result of {@link SetupOptions.build}. */
export interface SetupConfiguration {
  /** Arguments without the executable, e.g. `["setup", "--rpc-url", "http://node:8545", "scenario:simple.toml"]`. */
  readonly args: readonly string[];
  /** `["contender", ...args]`. */
  readonly command: readonly string[];
  /** The scenario file argument ([TESTFILE]). */
  readonly testFile: string;
  readonly rpcUrl?: string;
}

/**
 * `contender setup <testfile>` flags, fluently: deploys a scenario's contracts
 * and runs its one-time setup transactions. Invalid values throw at once
 * ({@link ContenderConfigurationError}); a missing test file throws at `build()`.
 * @example new SetupOptions("scenario:simple.toml").withPrivateKeys(key)
 */
export class SetupOptions {
  readonly #privateKeys: string[] = [];
  #testFile?: string;
  #rpcUrl?: string;

  /** @param scenarioFile optional shorthand for {@link withScenarioFile}. */
  constructor(scenarioFile?: string) {
    if (scenarioFile !== undefined) this.withScenarioFile(scenarioFile);
  }

  /** The scenario file to set up ([TESTFILE], required), e.g. `"scenario:simple.toml"` or a path inside the image. */
  public withScenarioFile(scenarioFile: string): this {
    this.#testFile = testFile("SetupOptions.withScenarioFile", scenarioFile);
    return this;
  }

  /** JSON-RPC URL of the node to set up on (`--rpc-url`). For a container, prefer `ContenderSetupContainer.withTarget()`. */
  public withRpcUrl(url: string): this {
    this.#rpcUrl = rpcUrl("SetupOptions.withRpcUrl", url);
    return this;
  }

  /** Keys that fund the agent accounts and sign setup transactions (`--priv-key`, repeatable). */
  public withPrivateKeys(...keys: string[]): this {
    this.#privateKeys.push(
      ...privateKeys("SetupOptions.withPrivateKeys", keys),
    );
    return this;
  }

  /** Validates the options and returns the command line (no Docker). */
  public build(overrides: { rpcUrl?: string } = {}): SetupConfiguration {
    if (this.#testFile === undefined) {
      throw new ContenderConfigurationError(
        'SetupOptions.build(): set the scenario file with withScenarioFile() (or new SetupOptions("scenario:...")); contender setup requires one',
      );
    }
    const url = overrides.rpcUrl ?? this.#rpcUrl;
    const args = ["setup"];
    if (url !== undefined) args.push("--rpc-url", url);
    for (const key of this.#privateKeys) args.push("--priv-key", key);
    args.push(this.#testFile);
    return Object.freeze({
      args: Object.freeze(args),
      command: Object.freeze([CONTENDER_EXECUTABLE, ...args]),
      testFile: this.#testFile,
      rpcUrl: url,
    });
  }
}
