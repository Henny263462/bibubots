import Docker from "dockerode";
import type { Config } from "../config.js";
import { hmac, sha256 } from "../ids.js";
import { errorMessage, HttpError, logger, sleep } from "../util.js";

const log = logger("connectors");

/** Where core reaches the connector-agent of one person, and the bearer token for it. */
export interface ConnectorEndpoint {
  baseUrl: string;
  token: string;
}

const AGENT_PORT = 7070;
const HEALTH_TIMEOUT_MS = 45_000;
/** A verified endpoint is trusted this long before Docker is asked again. */
const READY_TTL_MS = 30_000;

function dockerFromHost(host: string | undefined): Docker {
  if (!host) return new Docker();
  if (host.startsWith("unix://")) return new Docker({ socketPath: host.slice("unix://".length) });
  const url = new URL(host.replace(/^tcp:/, "http:"));
  return new Docker({ host: url.hostname, port: Number(url.port || 2375), protocol: url.protocol === "https:" ? "https" : "http" });
}

const statusOf = (e: unknown) => (e as { statusCode?: number }).statusCode;

/**
 * One "connector container" per person: the box image with the connector-agent as entrypoint.
 * It runs the person's local (stdio) MCP servers, holds their sessions on its own volume and is
 * reachable only by core over a private network; boxes never see it or its credentials.
 *
 * BOX_RUNTIME=external (dev/tests): no Docker; CONNECTOR_URL (+ optional CONNECTOR_TOKEN) point at a
 * locally started connector-agent shared by all users.
 */
export class ConnectorRuntime {
  private docker: Docker | null;
  private ensuring = new Map<string, Promise<ConnectorEndpoint>>();
  private ready = new Map<string, number>();
  private readonly memoryMb: number;

  constructor(
    private config: Config,
    private env: NodeJS.ProcessEnv = process.env,
  ) {
    this.docker = config.boxRuntime === "docker" ? dockerFromHost(config.dockerHost) : null;
    const mem = Number(env.CONNECTOR_MEMORY_MB);
    this.memoryMb = Number.isFinite(mem) && mem >= 128 ? mem : 1024;
  }

  private slug(userId: string) {
    return userId.toLowerCase().replace(/_/g, "-");
  }

  containerName(userId: string) {
    return `bibubots-conn-${this.slug(userId)}`;
  }

  volumeName(userId: string) {
    return `bibubots-conn-${this.slug(userId)}`;
  }

  networkName(userId: string) {
    return `bibubots-conn-${this.slug(userId)}`;
  }

  /** Bearer token of a person's connector: HMAC of the auth secret, stable across restarts. */
  token(userId: string): string {
    if (!this.docker && this.env.CONNECTOR_TOKEN) return this.env.CONNECTOR_TOKEN;
    return `bcn_${hmac(this.config.authSecret, `connector:${userId}`)}`;
  }

  /** Forget the cached health of a connector (e.g. after a failed request), so the next ensure checks again. */
  invalidate(userId: string): void {
    this.ready.delete(userId);
  }

  /** Make sure the person's connector runs and answers /health. */
  ensure(userId: string): Promise<ConnectorEndpoint> {
    const until = this.ready.get(userId);
    if (until && until > Date.now()) return Promise.resolve(this.endpoint(userId));
    let p = this.ensuring.get(userId);
    if (!p) {
      p = this.doEnsure(userId).finally(() => this.ensuring.delete(userId));
      this.ensuring.set(userId, p);
    }
    return p;
  }

  private endpoint(userId: string): ConnectorEndpoint {
    if (!this.docker) {
      const url = (this.env.CONNECTOR_URL ?? "").replace(/\/$/, "");
      return { baseUrl: url, token: this.token(userId) };
    }
    return { baseUrl: `http://${this.containerName(userId)}:${AGENT_PORT}`, token: this.token(userId) };
  }

  private async doEnsure(userId: string): Promise<ConnectorEndpoint> {
    const ep = this.endpoint(userId);
    if (!this.docker) {
      if (!ep.baseUrl) throw new HttpError(503, "Lokale Erweiterungen sind hier nicht eingerichtet (CONNECTOR_URL fehlt).");
      await this.waitHealthy(ep, 5_000);
      this.ready.set(userId, Date.now() + READY_TTL_MS);
      return ep;
    }
    try {
      await this.ensureNetwork(userId);
      await this.ensureContainer(userId, ep.token);
      await this.waitHealthy(ep, HEALTH_TIMEOUT_MS);
    } catch (e) {
      if (e instanceof HttpError) throw e;
      log.error(`connector for ${userId} failed`, e);
      throw new HttpError(503, `Der Connector konnte nicht gestartet werden: ${errorMessage(e)}`);
    }
    this.ready.set(userId, Date.now() + READY_TTL_MS);
    return ep;
  }

  private async currentImageId(): Promise<string | null> {
    try {
      return (await this.docker!.getImage(this.config.boxImage).inspect()).Id;
    } catch {
      return null;
    }
  }

  /** Start, keep or recreate the container (new image or different token → recreate; the volume stays). */
  private async ensureContainer(userId: string, token: string): Promise<void> {
    const docker = this.docker!;
    const name = this.containerName(userId);
    const tokenHash = sha256(token).slice(0, 16);
    let info: Docker.ContainerInspectInfo | null = null;
    try {
      info = await docker.getContainer(name).inspect();
    } catch (e) {
      if (statusOf(e) !== 404) throw e;
    }
    if (info) {
      const current = await this.currentImageId();
      const outdated = current !== null && info.Image !== current;
      const wrongToken = info.Config?.Labels?.["bibubots.connector.token"] !== tokenHash;
      const nets = Object.keys(info.NetworkSettings?.Networks ?? {});
      const isolated = nets.length === 1 && nets[0] === this.networkName(userId);
      if (!outdated && !wrongToken && isolated) {
        if (!info.State?.Running) await docker.getContainer(name).start();
        return;
      }
      log.info(`connector ${name}: recreating (${outdated ? "new image" : wrongToken ? "token changed" : "network"})`);
      await docker.getContainer(name).remove({ force: true });
    }
    await this.ensureVolume(userId);
    const container = await docker.createContainer({
      name,
      Image: this.config.boxImage,
      Hostname: name,
      User: "1000:1000",
      Entrypoint: ["/usr/bin/tini", "--"],
      Cmd: ["node", "--enable-source-maps", "/opt/connector-agent/main.js"],
      WorkingDir: "/data",
      Env: [
        `CONNECTOR_TOKEN=${token}`,
        `PORT=${AGENT_PORT}`,
        "DATA_DIR=/data",
        "HOME=/data",
        "NODE_ENV=production",
        "TZ=Europe/Berlin",
        "LANG=de_DE.UTF-8",
        `LOG_LEVEL=${this.config.logLevel}`,
      ],
      Labels: {
        "bibubots.connector": userId,
        "bibubots.user": userId,
        "bibubots.connector.token": tokenHash,
      },
      HostConfig: {
        NetworkMode: this.networkName(userId),
        Binds: [`${this.volumeName(userId)}:/data`],
        Privileged: false,
        CapDrop: ["ALL"],
        SecurityOpt: ["no-new-privileges:true"],
        ReadonlyRootfs: true,
        Tmpfs: { "/tmp": "rw,nosuid,nodev,size=256m" },
        Memory: this.memoryMb * 1024 * 1024,
        MemorySwap: this.memoryMb * 1024 * 1024,
        PidsLimit: 512,
        RestartPolicy: { Name: "unless-stopped" },
      },
    });
    await container.start();
    log.info(`created connector container ${name}`);
  }

  private async ensureVolume(userId: string): Promise<void> {
    const name = this.volumeName(userId);
    try {
      await this.docker!.getVolume(name).inspect();
    } catch (e) {
      if (statusOf(e) !== 404) throw e;
      await this.docker!.createVolume({ Name: name, Labels: { "bibubots.connector": userId } });
    }
  }

  /**
   * Private bridge network of one connector with the core attached. Not internal: the connector
   * needs outbound internet (Proton, npm), but nothing else on the host reaches it.
   */
  private async ensureNetwork(userId: string): Promise<void> {
    const docker = this.docker!;
    const name = this.networkName(userId);
    const network = docker.getNetwork(name);
    let info: Docker.NetworkInspectInfo | null = null;
    try {
      info = (await network.inspect()) as Docker.NetworkInspectInfo;
    } catch {
      await docker.createNetwork({ Name: name, Driver: "bridge", CheckDuplicate: true, Labels: { "bibubots.connector": userId } });
      log.info(`created network ${name}`);
    }
    const attached = Object.values(info?.Containers ?? {}).some((c) => c.Name === this.config.coreContainerName);
    if (attached) return;
    try {
      await network.connect({ Container: this.config.coreContainerName });
    } catch (e) {
      const msg = errorMessage(e);
      if (!/already exists|already attached/i.test(msg)) {
        throw new Error(`Core-Container „${this.config.coreContainerName}“ konnte nicht mit ${name} verbunden werden: ${msg}`);
      }
    }
  }

  private async waitHealthy(ep: ConnectorEndpoint, timeoutMs: number): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    let last = "";
    while (Date.now() < deadline) {
      try {
        const res = await fetch(`${ep.baseUrl}/health`, {
          headers: { authorization: `Bearer ${ep.token}` },
          signal: AbortSignal.timeout(3_000),
        });
        if (res.ok) return;
        if (res.status === 401) throw new HttpError(503, "Der Connector lehnt den Zugang ab (Token passt nicht).");
        last = `HTTP ${res.status}`;
      } catch (e) {
        if (e instanceof HttpError) throw e;
        last = errorMessage(e);
      }
      await sleep(500);
    }
    throw new HttpError(503, `Der Connector antwortet nicht (${last || "Zeitüberschreitung"}).`);
  }

  /** Stop the person's connector (it starts again on the next ensure). */
  async stop(userId: string): Promise<void> {
    this.invalidate(userId);
    if (!this.docker) return;
    try {
      await this.docker.getContainer(this.containerName(userId)).stop({ t: 10 });
    } catch (e) {
      const status = statusOf(e);
      if (status !== 304 && status !== 404) log.warn(`stop connector ${userId} failed: ${errorMessage(e)}`);
    }
  }

  /**
   * Remove container and network. The volume (sessions of connected accounts) is only removed with
   * `{ volume: true }`, e.g. when the person is deleted.
   */
  async remove(userId: string, opts: { volume?: boolean } = {}): Promise<void> {
    this.invalidate(userId);
    if (!this.docker) return;
    const docker = this.docker;
    try {
      await docker.getContainer(this.containerName(userId)).remove({ force: true });
    } catch (e) {
      if (statusOf(e) !== 404) log.warn(`remove connector ${userId} failed: ${errorMessage(e)}`);
    }
    const network = docker.getNetwork(this.networkName(userId));
    try {
      await network.disconnect({ Container: this.config.coreContainerName, Force: true });
    } catch {
      // not attached
    }
    try {
      await network.remove();
    } catch (e) {
      if (statusOf(e) !== 404) log.warn(`remove network ${this.networkName(userId)} failed: ${errorMessage(e)}`);
    }
    if (opts.volume) {
      try {
        await docker.getVolume(this.volumeName(userId)).remove();
      } catch (e) {
        if (statusOf(e) !== 404) log.warn(`remove volume ${this.volumeName(userId)} failed: ${errorMessage(e)}`);
      }
    }
  }
}
