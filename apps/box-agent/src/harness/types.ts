import type { BotEvent, HarnessAuthState, HarnessDef, ModelInfo, Risk, TurnStartParams } from "@bibubots/shared";

/** Parsed turn params with box-local paths already resolved. */
export type TurnParams = TurnStartParams & { localCwd: string };

export interface ApprovalAsk {
  tool: string;
  input: unknown;
  summary: string;
  risk: Risk;
}

export interface ApprovalDecision {
  decision: "allow" | "deny";
  message?: string;
}

/** Everything an adapter needs for one run. */
export interface RunContext {
  runId: string;
  params: TurnParams;
  /** Emit an approval.request event and wait for core's answer (or abort → deny). */
  requestApproval(ask: ApprovalAsk): Promise<ApprovalDecision>;
  /** Aborted when the run must stop (interrupt, budget, shutdown). */
  signal: AbortSignal;
}

/** A running turn. `events` must end with exactly one `turn.end` (the run manager adds one if missing). */
export interface HarnessTurn {
  events: AsyncIterable<BotEvent>;
  /** Push extra user input into the running turn. Returns false if unsupported or too late. */
  steer(text: string): Promise<boolean>;
  /** Ask the harness to stop; the event stream should then finish with `turn.end` reason interrupted. */
  interrupt(): Promise<void>;
}

/** Internal harness adapter interface (claude, codex, acp). */
export interface HarnessAdapter {
  readonly kind: HarnessDef["kind"];
  startTurn(ctx: RunContext): HarnessTurn;
  authStatus(def: HarnessDef): Promise<HarnessAuthState>;
  listModels(def: HarnessDef): Promise<ModelInfo[]>;
  /** PTY command for an interactive subscription login, or null if unsupported. */
  loginCommand(def: HarnessDef): Promise<{ file: string; args: string[]; env: Record<string, string> } | null>;
  logout(def: HarnessDef): Promise<boolean>;
}
