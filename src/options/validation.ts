import { ContenderConfigurationError } from "../errors.ts";

const PRIVATE_KEY = /^0x[0-9a-fA-F]{64}$/;
const RPC_PROTOCOLS = new Set(["http:", "https:", "ws:", "wss:"]);

/** `--rpc-url`: an http(s) or ws(s) URL. `where` names the setter, e.g. `"SpamOptions.withRpcUrl"`. */
export function rpcUrl(where: string, url: string): string {
  let parsed: URL | undefined;
  try {
    parsed = new URL(url);
  } catch {
    parsed = undefined;
  }
  if (!parsed || !RPC_PROTOCOLS.has(parsed.protocol)) {
    throw new ContenderConfigurationError(
      `${where}(): --rpc-url must be an http(s) or ws(s) URL, got "${String(url)}"`,
      { flag: "--rpc-url" },
    );
  }
  return url;
}

/** `--priv-key` values: 0x-prefixed 32-byte hex strings. */
export function privateKeys(where: string, keys: readonly string[]): string[] {
  for (const key of keys) {
    if (typeof key !== "string" || !PRIVATE_KEY.test(key)) {
      throw new ContenderConfigurationError(
        `${where}(): --priv-key must be a 0x-prefixed 32-byte hex string`,
        { flag: "--priv-key" },
      );
    }
  }
  return [...keys];
}

/** A scenario file argument ([TESTFILE]), e.g. `"scenario:simple.toml"`. */
export function testFile(where: string, file: string): string {
  if (typeof file !== "string" || file.trim() === "") {
    throw new ContenderConfigurationError(
      `${where}(): requires a non-empty scenario file`,
    );
  }
  return file;
}
