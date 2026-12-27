import { text } from "node:stream/consumers";
import { GenericContainer, type StartedTestContainer } from "testcontainers";
import { ContenderRunError } from "../errors.ts";
import {
  CONTENDER_EXECUTABLE,
  type SpamConfiguration,
  SpamOptions,
} from "../options/spam-options.ts";
import { ContainerExitWaitStrategy } from "./exit-wait-strategy.ts";
import { parseSpamOutput, type SpamOutput } from "./spam-output.ts";
import {
  checkTargetPort,
  errorMessage,
  resolveRpc,
  type RpcTarget,
  tail,
  type Target,
} from "./target.ts";

export { DEFAULT_RPC_PORT, type RpcTarget } from "./target.ts";

/** Default image; any image with `contender` on its `PATH` works. */
export const DEFAULT_CONTENDER_IMAGE = "flashbots/contender:0.10.3";

/** Seconds a block is assumed to take when sizing the timeout of per-block runs. */
const ASSUMED_BLOCK_SECONDS = 12;
/** Funding, setup and receipt collection on top of the spam itself. */
const TIMEOUT_SLACK_MS = 120_000;
const NAMES = {
  container: "ContenderContainer",
  options: "SpamOptions",
  verb: "spam",
} as const;

/** {@link SpamConfiguration} with the node contender spams. */
export interface ContenderConfiguration extends SpamConfiguration {
  readonly rpcUrl: string;
  /** Docker network joined to reach a {@link RpcTarget}. */
  readonly networkMode?: string;
}

/** A finished `contender spam` run. */
export interface SpamResult extends SpamOutput {
  readonly exitCode: number;
  readonly command: readonly string[];
  readonly configuration: ContenderConfiguration;
}

/**
 * Testcontainers module for contender: {@link SpamOptions} → one `contender
 * spam` run to completion. `GenericContainer` builders remain available.
 * @example
 * const result = await new ContenderContainer(
 *   new SpamOptions().burst({ seconds: 10, tps: 50 }),
 * ).withTarget(anvil).run();
 */
export class ContenderContainer extends GenericContainer {
  private readonly options: SpamOptions;
  private target?: Target;
  private readonly exitStrategy = new ContainerExitWaitStrategy();
  private configuration?: ContenderConfiguration;

  constructor(
    options: SpamOptions = new SpamOptions(),
    image: string = DEFAULT_CONTENDER_IMAGE,
  ) {
    super(image);
    if (!(options instanceof SpamOptions)) {
      throw new TypeError(
        "ContenderContainer expects a SpamOptions instance as first argument",
      );
    }
    this.options = options;
  }

  /** Options this container was created with. */
  public get spamOptions(): SpamOptions {
    return this.options;
  }

  /**
   * Spams a started container (e.g. a `StartedAnvilContainer`): contender
   * joins its Docker network and uses `http://<its ip>:<port>`. `port`
   * defaults to the target's `configuration.port`, else 8545.
   */
  public withTarget(target: RpcTarget, port?: number): this {
    checkTargetPort(NAMES.container, port);
    this.target = { node: target, port };
    this.configuration = undefined;
    return this;
  }

  /**
   * Validates everything and configures the container, without Docker (idempotent).
   * @throws ContenderConfigurationError
   */
  public prepare(): ContenderConfiguration {
    if (this.configuration) return this.configuration;
    const { rpcUrl, networkMode } = resolveRpc(
      NAMES,
      this.target,
      this.options.build().rpcUrl,
    );
    const spam = this.options.build({ rpcUrl });

    if (networkMode !== undefined) this.withNetworkMode(networkMode);
    this.withEntrypoint([CONTENDER_EXECUTABLE]);
    this.withCommand([...spam.args]);
    this.withWaitStrategy(
      this.exitStrategy.withStartupTimeout(timeoutMs(spam)),
    );
    this.configuration = Object.freeze({
      ...spam,
      rpcUrl,
      networkMode,
    });
    return this.configuration;
  }

  /** Starts contender and resolves once it has exited (see {@link run}). */
  public override async start(): Promise<StartedTestContainer> {
    this.prepare();
    return super.start();
  }

  /**
   * Runs `contender spam` to completion and returns its progress and totals.
   * @throws ContenderConfigurationError for invalid options, before anything starts
   * @throws ContenderRunError when contender fails (with exit code and logs) or Docker does
   */
  public async run(): Promise<SpamResult> {
    const configuration = this.prepare();
    const { command } = configuration;
    let started: StartedTestContainer;
    try {
      started = await this.start();
    } catch (error: unknown) {
      throw new ContenderRunError(
        `Failed to run contender: ${errorMessage(error)}\nCommand: ${command.join(" ")}`,
        { command, cause: error },
      );
    }
    let raw: string;
    try {
      raw = await text(await started.logs());
    } finally {
      await started.stop().catch(() => undefined);
    }
    const output = parseSpamOutput(raw);
    const exitCode = this.exitStrategy.exitCode ?? -1;
    if (exitCode !== 0) {
      throw new ContenderRunError(
        `contender exited with code ${exitCode}\nCommand: ${command.join(" ")}\n${tail(output.logs)}`,
        { command, exitCode, logs: output.logs },
      );
    }
    return { ...output, exitCode, command, configuration };
  }
}

function timeoutMs(spam: SpamConfiguration): number {
  const seconds =
    spam.rate.per === "second"
      ? spam.duration
      : spam.duration * ASSUMED_BLOCK_SECONDS;
  return seconds * 1000 + TIMEOUT_SLACK_MS;
}
