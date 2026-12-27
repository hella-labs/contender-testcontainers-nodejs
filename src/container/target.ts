import { ContenderConfigurationError } from "../errors.ts";

/** JSON-RPC port assumed for `withTarget()` targets. */
export const DEFAULT_RPC_PORT = 8545;

const LOG_TAIL_LINES = 30;
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "0.0.0.0"]);

/**
 * A started container serving JSON-RPC, such as `StartedAnvilContainer` from
 * `@hellaweb3/foundryanvil-testcontainers-nodejs`.
 */
export interface RpcTarget {
  getNetworkNames(): string[];
  getIpAddress(networkName: string): string;
  /** Port the node listens on inside its container (anvil's `configuration.port`). */
  readonly configuration?: { readonly port: number };
}

export interface Target {
  readonly node: RpcTarget;
  readonly port?: number;
}

/** Names used in error messages, e.g. `ContenderContainer` / `SpamOptions` / `"spam"`. */
export interface Names {
  readonly container: string;
  readonly options: string;
  /** What contender does to the node: `"spam"`, `"set up on"`. */
  readonly verb: string;
}

/** Validates a `withTarget()` port. */
export function checkTargetPort(container: string, port?: number): void {
  if (
    port !== undefined &&
    (!Number.isInteger(port) || port < 1 || port > 65_535)
  ) {
    throw new ContenderConfigurationError(
      `${container}.withTarget(): port must be an integer in 1..65535, got ${String(port)}`,
      { flag: "--rpc-url" },
    );
  }
}

/**
 * The node contender talks to: the target's network address, else the
 * options' own `--rpc-url`. Rejects both, neither, and loopback URLs.
 */
export function resolveRpc(
  names: Names,
  target: Target | undefined,
  ownUrl: string | undefined,
): { rpcUrl: string; networkMode?: string } {
  if (target) {
    if (ownUrl !== undefined) {
      throw new ContenderConfigurationError(
        `${names.container}.withTarget(): conflicts with ${names.options}.withRpcUrl("${ownUrl}"); use one`,
        { flag: "--rpc-url" },
      );
    }
    return resolveTarget(names.container, target);
  }
  if (ownUrl === undefined) {
    throw new ContenderConfigurationError(
      `${names.container}: no node to ${names.verb}; set ${names.options}.withRpcUrl() or ${names.container}.withTarget()`,
      { flag: "--rpc-url" },
    );
  }
  if (LOOPBACK_HOSTS.has(new URL(ownUrl).hostname)) {
    throw new ContenderConfigurationError(
      `${names.container}: --rpc-url ${ownUrl} points inside the contender container itself; for a node in a container use withTarget(), for one on the host use host.docker.internal`,
      { flag: "--rpc-url" },
    );
  }
  return { rpcUrl: ownUrl };
}

function resolveTarget(
  container: string,
  { node, port }: Target,
): { rpcUrl: string; networkMode: string } {
  const networkMode = node.getNetworkNames().at(0);
  if (networkMode === undefined) {
    throw new ContenderConfigurationError(
      `${container}.withTarget(): the target is not attached to any Docker network`,
      { flag: "--rpc-url" },
    );
  }
  const ip = node.getIpAddress(networkMode);
  const targetPort = port ?? node.configuration?.port ?? DEFAULT_RPC_PORT;
  return { rpcUrl: `http://${ip}:${targetPort}`, networkMode };
}

/** Last lines of contender's output, for error messages. */
export function tail(logs: string): string {
  return logs.trimEnd().split("\n").slice(-LOG_TAIL_LINES).join("\n");
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
