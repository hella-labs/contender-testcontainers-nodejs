import { GenericContainer, Wait } from "testcontainers";

export const CONTENDER_IMAGE = "flashbots/contender:0.10.3";

/**
 * Runs one `contender` CLI command (the image's entrypoint) to completion.
 * `start()` resolves once the container has exited successfully.
 */
export class ContenderContainer extends GenericContainer {
  constructor(args: string[] = ["--version"], image = CONTENDER_IMAGE) {
    super(image);
    this.withCommand(args).withWaitStrategy(Wait.forOneShotStartup());
  }
}
