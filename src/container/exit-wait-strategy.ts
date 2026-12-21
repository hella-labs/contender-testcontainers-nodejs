import { StartupCheckStrategy, type StartupStatus } from "testcontainers";

type DockerClient = Parameters<StartupCheckStrategy["checkStartupState"]>[0];

const RUNNING = new Set(["created", "running", "restarting", "paused"]);

/**
 * Ready once the container has exited, whatever its exit code (recorded in
 * {@link exitCode}), so a failed run still yields its logs.
 */
export class ContainerExitWaitStrategy extends StartupCheckStrategy {
  /** Exit code, once exited. */
  public exitCode?: number;

  public override async checkStartupState(
    dockerClient: DockerClient,
    containerId: string,
  ): Promise<StartupStatus> {
    const { State } = await dockerClient.getContainer(containerId).inspect();
    if (RUNNING.has(State.Status)) return "PENDING";
    this.exitCode = State.ExitCode;
    return "SUCCESS";
  }
}
