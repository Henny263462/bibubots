import Docker from "dockerode";
import type { Config } from "../config.js";
import { errorMessage, logger } from "../util.js";

const log = logger("docker");

export interface ContainerSpec {
  boxId: string;
  userId: string;
  botId: string | null;
  token: string;
}

function dockerFromHost(host: string | undefined): Docker {
  if (!host) return new Docker();
  if (host.startsWith("unix://")) return new Docker({ socketPath: host.slice("unix://".length) });
  const url = new URL(host.replace(/^tcp:/, "http:"));
  return new Docker({ host: url.hostname, port: Number(url.port || 2375), protocol: url.protocol === "https:" ? "https" : "http" });
}

/** Creates/starts one hardened container per box via the Docker API (docker-socket-proxy). */
export class DockerRuntime {
  private docker: Docker;

  constructor(private config: Config) {
    this.docker = dockerFromHost(config.dockerHost);
  }

  containerName(boxId: string) {
    return `bibubots-${boxId.toLowerCase().replace(/_/g, "-")}`;
  }

  volumeName(userId: string) {
    return `bibubots-home-${userId.toLowerCase().replace(/_/g, "-")}`;
  }

  /** Private bridge network of one box: only the box and the core are attached (VNC/CDP isolation). */
  networkName(boxId: string) {
    return `bibubots-box-${boxId.toLowerCase()}`;
  }

  /** Host name of the box on its network (for VNC websockify). */
  hostFor(boxId: string) {
    return this.containerName(boxId);
  }

  /**
   * `exists`: container state; `isolated` is false for containers created before per-box
   * networks (attached to anything else than their own network) – those get recreated.
   */
  async exists(boxId: string): Promise<{ id: string; running: boolean; isolated: boolean; outdated: boolean } | null> {
    try {
      const info = await this.docker.getContainer(this.containerName(boxId)).inspect();
      const nets = Object.keys(info.NetworkSettings?.Networks ?? {});
      const current = await this.currentImageId();
      return {
        id: info.Id,
        running: Boolean(info.State?.Running),
        isolated: nets.length === 1 && nets[0] === this.networkName(boxId),
        outdated: current !== null && info.Image !== current,
      };
    } catch {
      return null;
    }
  }

  /** Id of the configured box image, or null if it can't be inspected. */
  private async currentImageId(): Promise<string | null> {
    try {
      return (await this.docker.getImage(this.config.boxImage).inspect()).Id;
    } catch {
      return null;
    }
  }

  /** DNS names the box may use for the core (container name + host of CORE_INTERNAL_URL). */
  private coreAliases(): string[] {
    const aliases = new Set<string>([this.config.coreContainerName]);
    try {
      const host = new URL(this.config.coreInternalUrl).hostname;
      if (host && host !== "localhost" && !/^[\d.]+$/.test(host) && !host.includes(":")) aliases.add(host);
    } catch {
      // ignore
    }
    return [...aliases];
  }

  /** Create the box network if needed and attach the core container to it (idempotent). */
  async ensureNetwork(boxId: string): Promise<void> {
    const name = this.networkName(boxId);
    const network = this.docker.getNetwork(name);
    let info: Docker.NetworkInspectInfo | null = null;
    try {
      info = (await network.inspect()) as Docker.NetworkInspectInfo;
    } catch {
      await this.docker.createNetwork({
        Name: name,
        Driver: "bridge",
        CheckDuplicate: true,
        Labels: { "bibubots.box": boxId },
      });
      log.info(`created network ${name}`);
    }
    const attached = Object.values(info?.Containers ?? {}).some((c) => c.Name === this.config.coreContainerName);
    if (attached) return;
    try {
      await network.connect({ Container: this.config.coreContainerName, EndpointConfig: { Aliases: this.coreAliases() } });
    } catch (e) {
      const msg = errorMessage(e);
      if (!/already exists|already attached/i.test(msg)) {
        throw new Error(`Core-Container „${this.config.coreContainerName}“ konnte nicht mit ${name} verbunden werden (CORE_CONTAINER_NAME prüfen): ${msg}`);
      }
    }
  }

  /** Disconnect the core and remove the box network. */
  async removeNetwork(boxId: string): Promise<void> {
    const network = this.docker.getNetwork(this.networkName(boxId));
    try {
      await network.disconnect({ Container: this.config.coreContainerName, Force: true });
    } catch {
      // not attached
    }
    try {
      await network.remove();
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      if (status !== 404) log.warn(`remove network ${this.networkName(boxId)} failed: ${errorMessage(e)}`);
    }
  }

  async start(boxId: string): Promise<void> {
    await this.docker.getContainer(this.containerName(boxId)).start();
  }

  /** Creates and starts the container. Each user gets one home volume shared by all of their boxes. */
  async create(spec: ContainerSpec): Promise<string> {
    const name = this.containerName(spec.boxId);
    const coreWs = `${this.config.coreInternalUrl.replace(/^http/, "ws")}/box/ws`;
    const container = await this.docker.createContainer({
      name,
      Image: this.config.boxImage,
      Hostname: name,
      Env: [
        `BOX_ID=${spec.boxId}`,
        `BOX_TOKEN=${spec.token}`,
        `CORE_WS_URL=${coreWs}`,
        `CORE_URL=${this.config.coreInternalUrl}`,
        "TZ=Europe/Berlin",
        "LANG=de_DE.UTF-8",
      ],
      Labels: {
        "bibubots.box": spec.boxId,
        "bibubots.user": spec.userId,
        ...(spec.botId ? { "bibubots.bot": spec.botId } : {}),
      },
      HostConfig: {
        NetworkMode: this.networkName(spec.boxId),
        Binds: [`${this.volumeName(spec.userId)}:/home/bibu`],
        Privileged: false,
        CapDrop: ["ALL"],
        SecurityOpt: ["no-new-privileges:true"],
        Memory: this.config.boxMemoryMb * 1024 * 1024,
        MemorySwap: this.config.boxMemoryMb * 1024 * 1024,
        PidsLimit: 2048,
        ShmSize: 1024 * 1024 * 1024,
        RestartPolicy: { Name: "unless-stopped" },
      },
    });
    await container.start();
    log.info(`created box container ${name}`);
    return container.id;
  }

  /** Remove the container; `keepNetwork` when it is recreated right away. */
  async remove(boxId: string, opts: { keepNetwork?: boolean } = {}): Promise<void> {
    try {
      await this.docker.getContainer(this.containerName(boxId)).remove({ force: true });
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      if (status !== 404) log.warn(`remove ${boxId} failed: ${errorMessage(e)}`);
    }
    if (!opts.keepNetwork) await this.removeNetwork(boxId);
  }

  async ping(): Promise<boolean> {
    try {
      await this.docker.ping();
      return true;
    } catch {
      return false;
    }
  }
}
