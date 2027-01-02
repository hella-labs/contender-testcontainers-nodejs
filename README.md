<div align="center">

<h1>Contender Testcontainers NodeJS Module</h1>

<a href="https://github.com/hella-labs/contender-testcontainers-nodejs/actions/workflows/ci.yml"><img alt="CI Status" src="https://github.com/hella-labs/contender-testcontainers-nodejs/actions/workflows/ci.yml/badge.svg" /></a>
<a href="https://www.npmjs.com/package/@hellaweb3/contender-testcontainers-nodejs"><img alt="npm version" src="https://img.shields.io/npm/v/%40hellaweb3%2Fcontender-testcontainers-nodejs" /></a>
<a href="https://www.npmjs.com/package/@hellaweb3/contender-testcontainers-nodejs"><img alt="npm downloads" src="https://img.shields.io/npm/dy/%40hellaweb3%2Fcontender-testcontainers-nodejs" /></a>
<a href="https://www.npmjs.com/package/@hellaweb3/contender-testcontainers-nodejs"><img alt="Node.js version" src="https://img.shields.io/node/v/%40hellaweb3%2Fcontender-testcontainers-nodejs?logo=nodedotjs&logoColor=white&color=5fa04e" /></a>
<a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/npm/l/%40hellaweb3%2Fcontender-testcontainers-nodejs" /></a>

</div>

A [Testcontainers](https://testcontainers.com/) module that runs
[flashbots/contender](https://github.com/flashbots/contender), the JSON-RPC
spammer for EVM chains, in Docker for tests.

- **`contender spam` flags** through a fluent, type-safe API, validated as you set them.
- **One-shot runs and fixed-duration bursts** that resolve with totals and per-second progress.
- **`withTarget(node)`** points contender at any started container, such as a
  [Foundry Anvil](https://github.com/hella-labs/foundryanvil-testcontainers-nodejs) node.
- **Clear failures**: contender's exit code and logs in a `ContenderRunError`.

## Install

Requires Node.js 22+ and Docker.

```bash
pnpm add -D @hellaweb3/contender-testcontainers-nodejs @hellaweb3/foundryanvil-testcontainers-nodejs
```

## Quick start

```ts
import {
  AnvilContainer,
  AnvilOptions,
} from "@hellaweb3/foundryanvil-testcontainers-nodejs";
import {
  ContenderContainer,
  Scenario,
  SpamOptions,
} from "@hellaweb3/contender-testcontainers-nodejs";

// Interval mining, so contender sees its transactions land.
const anvil = await new AnvilContainer(
  new AnvilOptions().mining.withBlockTime(1),
).start();
const [{ privateKey }] = await anvil.accounts();

// One-shot: a single spam run to completion.
const result = await new ContenderContainer(
  new SpamOptions()
    .withScenario(Scenario.Transfers)
    .withPrivateKeys(privateKey!)
    .withTps(10)
    .withDuration(2),
)
  .withTarget(anvil)
  .run();

console.log(result.txsSent, result.txsConfirmed, result.txsFailed);

// Fixed-duration burst: --txs-per-second 50 --duration 10.
await new ContenderContainer(
  new SpamOptions()
    .burst({ seconds: 10, tps: 50 })
    .withPrivateKeys(privateKey!),
)
  .withTarget(anvil)
  .run();

await anvil.stop();
```

- `SpamOptions`: `contender spam` flags; bad values and conflicts throw at once.
- `SpamOptions.withReport()`: adds `--report`, so contender generates a report
  of the run after spamming (inside the container's data directory).
- `withTarget(anvil)`: joins the node's Docker network and spams it.
- `run()`: resolves with `txsSent`, `txsConfirmed`, `txsFailed`, `runId` and
  `progress`; throws `ContenderRunError` if contender fails.

For a node outside Docker, use `SpamOptions.withRpcUrl()` instead of `withTarget()`.

## Setup only

`contender setup <testfile>` deploys a scenario's contracts and runs its
one-time setup transactions, without spamming:

```ts
import {
  ContenderSetupContainer,
  SetupOptions,
} from "@hellaweb3/contender-testcontainers-nodejs";

const setup = await new ContenderSetupContainer(
  new SetupOptions("scenario:simple.toml").withPrivateKeys(privateKey!),
)
  .withTarget(anvil)
  .run();

console.log(setup.exitCode, setup.logs);
```

- `SetupOptions`: the required scenario file, `withRpcUrl()` (`--rpc-url`) and
  `withPrivateKeys()` (`--priv-key`), validated like `SpamOptions`.
- `build()` returns the command line without Docker:
  `["contender", "setup", "--priv-key", "0x…", "scenario:simple.toml"]`.
- contender's database lives inside the container and is removed with it;
  the contracts stay deployed on the node.

## Development

```bash
pnpm install
pnpm test:unit   # no Docker needed
pnpm check       # build, lint, unit and e2e tests (Docker)
```

## License

Maintained by [Hella Labs](https://hellalabs.dev/) · [MIT](LICENSE)
