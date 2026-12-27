import { text } from "node:stream/consumers";
import { GenericContainer, type StartedTestContainer } from "testcontainers";
import { ContenderRunError } from "../errors.ts";
import {
  type SetupConfiguration,
  SetupOptions,
} from "../options/setup-options.ts";
import { CONTENDER_EXECUTABLE } from "../options/spam-options.ts";
import { DEFAULT_CONTENDER_IMAGE } from "./contender-container.ts";
import { ContainerExitWaitStrategy } from "./exit-wait-strategy.ts";
import { stripAnsi } from "./spam-output.ts";
import {
  checkTargetPort,
  errorMessage,
  resolveRpc,
  type RpcTarget,
  tail,
  type Target,
} from "./target.ts";

/** How long `contender setup` may run before the wait gives up. */
export const DEFAULT_SETUP_TIMEOUT_MS = 120_000;

const NAMES = {
  container: "ContenderSetupContainer",
  options: "SetupOptions",
  verb: "set up on",
} as const;

/** {@link SetupConfiguration} with the node contender sets up on. */
export interface ContenderSetupConfiguration extends SetupConfiguration {
  readonly rpcUrl: string;
  /** Docker network joined to reach a {@link RpcTarget}. */
  readonly networkMode?: string;
}

/** A finished `contender setup` run. */
export interface SetupResult {
  readonly exitCode: number;
  readonly command: readonly string[];
  readonly configuration: ContenderSetupConfiguration;
  /** Container output without ANSI colours. */
  readonly logs: string;
}

/**
 * Testcontainers module for `contender setup`: {@link SetupOptions} → one run
 * that deploys a scenario's contracts and setup transactions on the node.
 * `GenericContainer` builders remain available, e.g. to copy a scenario file in.
 * @example
 * await new ContenderSetupContainer(
 *   new SetupOptions("scenario:simple.toml").withPrivateKeys(key),
 * ).withTarget(anvil).run();
 */
export class ContenderSetupContainer extends GenericContainer {
  private readonly options: SetupOptions;
  private target?: Target;
  private readonly exitStrategy = new ContainerExitWaitStrategy();
  private configuration?: ContenderSetupConfiguration;

  constructor(options: SetupOptions, image: string = DEFAULT_CONTENDER_IMAGE) {
    super(image);
    if (!(options instanceof SetupOptions)) {
      throw new TypeError(
        "ContenderSetupContainer expects a SetupOptions instance as first argument",
      );
    }
    this.options = options;
  }

  /** Options this container was created with. */
  public get setupOptions(): SetupOptions {
    return this.options;
  }

  /**
   * Sets up on a started container (e.g. a `StartedAnvilContainer`): contender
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
  public prepare(): ContenderSetupConfiguration {
    if (this.configuration) return this.configuration;
    const { rpcUrl, networkMode } = resolveRpc(
      NAMES,
      this.target,
      this.options.build().rpcUrl,
    );
    const setup = this.options.build({ rpcUrl });

    if (networkMode !== undefined) this.withNetworkMode(networkMode);
    this.withEntrypoint([CONTENDER_EXECUTABLE]);
    this.withCommand([...setup.args]);
    this.withWaitStrategy(
      this.exitStrategy.withStartupTimeout(DEFAULT_SETUP_TIMEOUT_MS),
    );
    this.configuration = Object.freeze({ ...setup, rpcUrl, networkMode });
    return this.configuration;
  }

  /** Starts contender and resolves once it has exited (see {@link run}). */
  public override async start(): Promise<StartedTestContainer> {
    this.prepare();
    return super.start();
  }

  /**
   * Runs `contender setup` to completion.
   * @throws ContenderConfigurationError for invalid options, before anything starts
   * @throws ContenderRunError when contender fails (with exit code and logs) or Docker does
   */
  public async run(): Promise<SetupResult> {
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
    let logs: string;
    try {
      logs = stripAnsi(await text(await started.logs()));
    } finally {
      await started.stop().catch(() => undefined);
    }
    const exitCode = this.exitStrategy.exitCode ?? -1;
    if (exitCode !== 0) {
      throw new ContenderRunError(
        `contender exited with code ${exitCode}\nCommand: ${command.join(" ")}\n${tail(logs)}`,
        { command, exitCode, logs },
      );
    }
    return { exitCode, command, configuration, logs };
  }
}
