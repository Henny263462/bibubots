import { createAuth, type Auth, type AuthUser } from "./auth.js";
import { BoxManager } from "./box/manager.js";
import type { Config } from "./config.js";
import { openDatabase, type Database, type Db } from "./db/index.js";
import { auditLog } from "./db/schema.js";
import { Hub } from "./hub.js";
import { newId } from "./ids.js";
import { Gateway } from "./mcp/gateway.js";
import { ApprovalService } from "./services/approvals.js";
import { BotService } from "./services/bots.js";
import { ChatService } from "./services/chat.js";
import { MemoryService, RoutineService, SkillService, UndoService } from "./services/content.js";
import { ConnectorRuntime } from "./box/connectors.js";
import { ConnectorClient } from "./services/connector-client.js";
import { connectorPort } from "./services/extensions/connector-port.js";
import { ExtensionService } from "./services/extensions/service.js";
import { HarnessService } from "./services/harness.js";
import { HarnessInstallService } from "./services/harness-install.js";
import { StorageService } from "./services/storage.js";
import { UsageService } from "./services/usage.js";
import { Orchestrator } from "./services/orchestrator.js";
import { PushService } from "./services/push.js";
import { Scheduler, SummaryService } from "./services/scheduler.js";
import { ScreenService } from "./services/screens.js";
import { SettingsService } from "./services/settings.js";
import { TaskService } from "./services/tasks.js";
import { logger, setLogLevel } from "./util.js";

const log = logger("core");

/** Service container. Services reference each other lazily through `core`. */
export class Core {
  readonly db: Db;
  readonly auth: Auth;
  readonly hub = new Hub();
  readonly settings: SettingsService;
  readonly chat: ChatService;
  readonly bots: BotService;
  readonly approvals: ApprovalService;
  readonly boxes: BoxManager;
  readonly orchestrator: Orchestrator;
  readonly tasks: TaskService;
  readonly screens: ScreenService;
  readonly gateway: Gateway;
  readonly push: PushService;
  readonly scheduler: Scheduler;
  readonly summaries: SummaryService;
  readonly memory: MemoryService;
  readonly skills: SkillService;
  readonly routines: RoutineService;
  readonly undo: UndoService;
  readonly harness: HarnessService;
  readonly installs: HarnessInstallService;
  readonly storage: StorageService;
  readonly usage: UsageService;
  readonly extensions: ExtensionService;

  private constructor(
    readonly config: Config,
    readonly database: Database,
  ) {
    this.db = database.db;
    this.settings = new SettingsService(this);
    this.chat = new ChatService(this);
    this.bots = new BotService(this);
    this.approvals = new ApprovalService(this);
    this.boxes = new BoxManager(this);
    this.orchestrator = new Orchestrator(this);
    this.tasks = new TaskService(this);
    this.screens = new ScreenService(this);
    this.gateway = new Gateway(this);
    this.push = new PushService(this);
    this.scheduler = new Scheduler(this);
    this.summaries = new SummaryService(this);
    this.memory = new MemoryService(this);
    this.skills = new SkillService(this);
    this.routines = new RoutineService(this);
    this.undo = new UndoService(this);
    this.harness = new HarnessService(this);
    this.installs = new HarnessInstallService(this);
    this.storage = new StorageService(this);
    this.usage = new UsageService(this);
    this.extensions = new ExtensionService(this);
    // Local (stdio) MCP servers run in a per-person connector container (or CONNECTOR_URL in dev).
    if (config.boxRuntime === "docker" || process.env.CONNECTOR_URL) {
      this.extensions.connector = connectorPort(new ConnectorClient(new ConnectorRuntime(config)));
    }
    this.auth = createAuth(config, this.db, {
      onUserCreated: async (userId) => {
        await this.settings.updateUser(userId, {});
        if (config.boxRuntime === "external") {
          const box = await this.boxes.boxRow(userId, null);
          log.info(`external box for new user: BOX_ID=${box.id} BOX_TOKEN=${this.boxes.externalToken(box.id)}`);
        }
      },
    });
  }

  static async create(config: Config): Promise<Core> {
    setLogLevel(config.logLevel);
    const database = await openDatabase(config.databaseUrl);
    await database.migrate();
    return new Core(config, database);
  }

  /** Recovery + background work. */
  async start() {
    await this.settings.instance();
    await this.orchestrator.recover();
    await this.tasks.recover();
    await this.boxes.startup();
    if (!this.config.disableBackground) await this.scheduler.start();
    log.info(`core ready (db ${this.database.kind}, boxes ${this.config.boxRuntime})`);
  }

  /** Resolve the user from a session cookie or `Authorization: Bearer`. */
  async resolveUser(headers: Headers): Promise<AuthUser | null> {
    const session = await this.auth.api.getSession({ headers }).catch(() => null);
    if (!session?.user) return null;
    const u = session.user as { id: string; email: string; name: string; role?: string | null; banned?: boolean | null };
    if (u.banned) return null;
    return { id: u.id, email: u.email, name: u.name, role: u.role === "admin" ? "admin" : "user" };
  }

  async audit(e: { userId: string; botId: string | null; taskId: string | null; kind: string; tool: string; input: unknown; outcome: string }) {
    try {
      await this.db.insert(auditLog).values({
        id: newId("aud"),
        userId: e.userId,
        botId: e.botId,
        taskId: e.taskId,
        kind: e.kind,
        tool: e.tool,
        input: (e.input ?? null) as object,
        outcome: e.outcome,
      });
    } catch (err) {
      log.warn("audit insert failed", err);
    }
  }

  async close() {
    this.scheduler.stop();
    this.orchestrator.shutdown();
    this.tasks.shutdown();
    this.boxes.closeAll();
    await this.database.close();
  }
}
