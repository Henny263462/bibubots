import {
  BotAppearance,
  type Approval,
  type Bot,
  type BotStatus,
  type Effort,
  type Memory,
  type Message,
  type MessagePart,
  type PolicyRule,
  type Reaction,
  type Risk,
  type Role,
  type Routine,
  type Screen,
  type Skill,
  type Task,
  type TaskStatus,
  ALL_TOOL_GROUPS,
  uiText,
  type User,
} from "@bibubots/shared";
import type * as s from "../db/schema.js";
import { iso } from "../util.js";
import type { LeaseState } from "./lease.js";

export type BotRow = typeof s.bots.$inferSelect;
export type ConversationRow = typeof s.conversations.$inferSelect;
export type MessageRow = typeof s.messages.$inferSelect;
export type TaskRow = typeof s.tasks.$inferSelect;
export type ApprovalRow = typeof s.approvals.$inferSelect;
export type ScreenRow = typeof s.screens.$inferSelect;
export type UserRow = typeof s.users.$inferSelect;
export type BoxRow = typeof s.boxes.$inferSelect;
export type RoutineRow = typeof s.routines.$inferSelect;
export type MemoryRow = typeof s.memories.$inferSelect;
export type SkillRow = typeof s.skills.$inferSelect;
export type PolicyRuleRow = typeof s.policyRules.$inferSelect;

export const toUser = (u: UserRow): User => ({
  id: u.id,
  email: u.email,
  name: u.name,
  role: (u.role === "admin" ? "admin" : "user") as Role,
  createdAt: u.createdAt.toISOString(),
});

export const toBot = (b: BotRow): Bot => ({
  id: b.id,
  userId: b.userId,
  name: b.name,
  description: b.description,
  instructions: b.instructions,
  role: b.role,
  appearance: BotAppearance.parse(b.appearance ?? {}),
  harness: b.harness,
  model: b.model,
  ...(b.effort ? { effort: b.effort as Effort } : {}),
  toolGroups: [...ALL_TOOL_GROUPS],
  isolated: b.isolated,
  createdByBotId: b.createdByBotId,
  status: b.status as BotStatus,
  createdAt: b.createdAt.toISOString(),
  archivedAt: iso(b.archivedAt),
});

export const toMessage = (m: MessageRow, reactions: Reaction[] = []): Message => ({
  id: m.id,
  conversationId: m.conversationId,
  taskId: m.taskId,
  author: { kind: m.authorKind as Message["author"]["kind"], id: m.authorId },
  replyToId: m.replyToId,
  parts: (m.parts as MessagePart[]) ?? [],
  reactions,
  status: m.status as Message["status"],
  createdAt: m.createdAt.toISOString(),
});

export const toTask = (t: TaskRow): Task => ({
  id: t.id,
  userId: t.userId,
  botId: t.botId,
  conversationId: t.conversationId,
  title: t.title,
  prompt: t.prompt,
  harness: t.harness,
  model: t.model,
  ...(t.effort ? { effort: t.effort as Effort } : {}),
  status: t.status as TaskStatus,
  result: t.result,
  startedAt: iso(t.startedAt),
  endedAt: iso(t.endedAt),
  budgetSeconds: t.budgetSeconds,
  createdAt: t.createdAt.toISOString(),
});

export const toApproval = (a: ApprovalRow): Approval => ({
  id: a.id,
  userId: a.userId,
  botId: a.botId,
  taskId: a.taskId,
  conversationId: a.conversationId,
  source: a.source as Approval["source"],
  tool: a.tool,
  input: a.input ?? null,
  summary: a.summary,
  ...(a.diff ? { diff: a.diff as { before: string; after: string } } : {}),
  risk: a.risk as Risk,
  status: a.status as Approval["status"],
  createdAt: a.createdAt.toISOString(),
  decidedAt: iso(a.decidedAt),
});

export const toPolicyRule = (r: PolicyRuleRow): PolicyRule => ({
  id: r.id,
  userId: r.userId,
  botId: r.botId,
  toolPattern: r.toolPattern,
  decision: r.decision as PolicyRule["decision"],
  createdFrom: r.createdFrom as PolicyRule["createdFrom"],
});

export const toMemory = (m: MemoryRow): Memory => ({
  id: m.id,
  botId: m.botId,
  content: m.content,
  tags: m.tags,
  createdAt: m.createdAt.toISOString(),
  updatedAt: m.updatedAt.toISOString(),
});

export const toSkill = (s: SkillRow): Skill => ({
  id: s.id,
  botId: s.botId,
  name: s.name,
  description: s.description,
  body: s.body,
  files: (s.files ?? {}) as Record<string, string>,
  source: s.source ?? null,
  pluginId: s.pluginId ?? null,
  enabled: s.enabled,
  createdAt: s.createdAt.toISOString(),
});

export const toRoutine = (r: RoutineRow): Routine => ({
  id: r.id,
  botId: r.botId,
  name: r.name,
  cron: r.cron,
  prompt: r.prompt,
  enabled: r.enabled,
  lastRunAt: iso(r.lastRunAt),
  nextRunAt: iso(r.nextRunAt),
  createdAt: r.createdAt.toISOString(),
});

export const toScreen = (r: ScreenRow): Screen => {
  const st = r.state as LeaseState;
  return {
    id: r.id,
    botId: r.botId,
    kind: r.kind as Screen["kind"],
    display: r.display,
    holder: {
      kind: st.holder.kind,
      id: st.holder.id,
      since: st.holder.since ? new Date(st.holder.since).toISOString() : null,
      reason: st.holder.reason,
    },
    queue: st.queue.map((q) => ({ kind: q.kind, id: q.id, reason: q.reason })),
    vncPath: `/api/screens/${r.id}/vnc`,
  };
};

/** Short preview text of a message for the conversation list. */
export function previewOf(parts: MessagePart[]): string {
  for (const p of parts) {
    if (p.type === "text" && p.text.trim()) return p.text.trim().slice(0, 140);
  }
  for (const p of parts) {
    if (p.type === "attachment") return `📎 ${p.name}`;
    if (p.type === "ui") return (uiText(p.blocks).split("\n")[0] || "Karte").slice(0, 140);
    if (p.type === "task") return "🔄 Auftrag";
    if (p.type === "approval") return "Freigabe nötig";
    if (p.type === "notice") return p.text.slice(0, 140);
  }
  return "";
}

export function textOf(parts: MessagePart[]): string {
  return parts
    .filter((p): p is Extract<MessagePart, { type: "text" }> => p.type === "text")
    .map((p) => p.text)
    .join("\n")
    .trim();
}
