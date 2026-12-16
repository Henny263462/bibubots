import type { BotEvent } from "@bibubots/shared";
import type { SessionUpdate, StopReason, ToolCallContent } from "@agentclientprotocol/sdk";
import { clipOutput } from "./titles.js";

type TurnEnd = Extract<BotEvent, { type: "turn.end" }>;

function contentText(content: ToolCallContent[] | null | undefined): string {
  if (!content) return "";
  const parts: string[] = [];
  for (const c of content) {
    if (c.type === "content") {
      if (c.content.type === "text") parts.push(c.content.text);
      else parts.push(`[${c.content.type}]`);
    } else if (c.type === "diff") {
      parts.push(`--- ${c.path}\n${c.newText}`);
    } else if (c.type === "terminal") {
      parts.push(`[Terminal ${c.terminalId}]`);
    }
  }
  return parts.join("\n");
}

/**
 * Maps ACP `session/update` notifications to BotEvents. Text between tool calls is grouped
 * into separate visible messages. Exported for unit tests.
 */
export class AcpEventMapper {
  private segment = 0;
  private texts = new Map<string, string>();
  private order: string[] = [];
  private lastWasTool = false;
  private toolNames = new Map<string, string>();
  private ended = new Set<string>();

  constructor(private readonly runId: string) {}

  private key(messageId: string | null | undefined): string {
    if (messageId) return messageId;
    if (this.lastWasTool) {
      this.segment++;
      this.lastWasTool = false;
    }
    return `${this.runId}:${this.segment}`;
  }

  /** Name used for approvals: ACP tool name, kind or title. */
  toolName(toolCallId: string): string | undefined {
    return this.toolNames.get(toolCallId);
  }

  map(update: SessionUpdate): BotEvent[] {
    switch (update.sessionUpdate) {
      case "agent_message_chunk": {
        if (update.content.type !== "text") return [];
        const key = this.key(update.messageId);
        if (!this.texts.has(key)) this.order.push(key);
        this.texts.set(key, (this.texts.get(key) ?? "") + update.content.text);
        return [{ type: "text.delta", messageKey: key, text: update.content.text }];
      }
      case "agent_thought_chunk": {
        if (update.content.type !== "text") return [];
        return [{ type: "thinking.delta", messageKey: `${this.key(update.messageId)}:thought`, text: update.content.text }];
      }
      case "tool_call": {
        this.lastWasTool = true;
        const tool = update.name ?? update.kind ?? "tool";
        this.toolNames.set(update.toolCallId, tool);
        const events: BotEvent[] = [
          { type: "tool.start", callId: update.toolCallId, tool, title: update.title || tool, input: update.rawInput },
        ];
        events.push(...this.finishTool(update.toolCallId, update.status, update.content, update.rawOutput));
        return events;
      }
      case "tool_call_update": {
        this.lastWasTool = true;
        const events: BotEvent[] = [];
        if (!this.toolNames.has(update.toolCallId)) {
          const tool = update.name ?? update.kind ?? "tool";
          this.toolNames.set(update.toolCallId, tool);
          events.push({ type: "tool.start", callId: update.toolCallId, tool, title: update.title || tool, input: update.rawInput });
        }
        const out = contentText(update.content);
        if (out && update.status !== "completed" && update.status !== "failed") {
          events.push({ type: "tool.update", callId: update.toolCallId, output: clipOutput(out) });
        }
        events.push(...this.finishTool(update.toolCallId, update.status, update.content, update.rawOutput));
        return events;
      }
      case "plan":
        return [{ type: "plan", entries: update.entries.map((e) => ({ content: e.content, status: e.status })) }];
      case "usage_update": {
        const cost = update.cost && update.cost.currency.toUpperCase() === "USD" ? update.cost.amount : undefined;
        return [
          {
            type: "usage",
            ...(cost !== undefined ? { costUsd: cost } : {}),
            limits: update.size > 0 ? [{ label: "Kontext", usedPercent: Math.round((update.used / update.size) * 100) }] : undefined,
          },
        ];
      }
      default:
        return [];
    }
  }

  private finishTool(id: string, status: string | null | undefined, content: ToolCallContent[] | null | undefined, rawOutput: unknown): BotEvent[] {
    if ((status !== "completed" && status !== "failed") || this.ended.has(id)) return [];
    this.ended.add(id);
    const events: BotEvent[] = [];
    let output = contentText(content);
    if (!output && rawOutput !== undefined && rawOutput !== null) output = typeof rawOutput === "string" ? rawOutput : JSON.stringify(rawOutput);
    events.push({ type: "tool.end", callId: id, status: status === "failed" ? "error" : "done", output: clipOutput(output) });
    if (status === "completed") {
      for (const c of content ?? []) {
        if (c.type === "diff") events.push({ type: "file.change", path: c.path, change: c.oldText == null ? "create" : "edit" });
      }
    }
    return events;
  }

  /** Mark a tool call as denied (permission rejected). */
  deny(id: string): BotEvent[] {
    if (this.ended.has(id)) return [];
    this.ended.add(id);
    return [{ type: "tool.end", callId: id, status: "denied" }];
  }

  /** text.done events for all text segments + the final turn.end. */
  end(stopReason: StopReason | "error"): BotEvent[] {
    const events: BotEvent[] = this.order.map((k) => ({ type: "text.done", messageKey: k, text: this.texts.get(k) ?? "" }));
    const last = this.order[this.order.length - 1];
    const finalText = last ? this.texts.get(last) : undefined;
    let end: TurnEnd;
    switch (stopReason) {
      case "end_turn":
        end = { type: "turn.end", reason: "completed", ...(finalText ? { finalText } : {}) };
        break;
      case "cancelled":
        end = { type: "turn.end", reason: "interrupted", ...(finalText ? { finalText } : {}) };
        break;
      case "max_tokens":
      case "max_turn_requests":
        end = { type: "turn.end", reason: "limit", ...(finalText ? { finalText } : {}) };
        break;
      default:
        end = { type: "turn.end", reason: "error", ...(finalText ? { finalText } : {}) };
    }
    events.push(end);
    return events;
  }
}
