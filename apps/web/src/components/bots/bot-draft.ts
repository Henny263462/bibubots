import { randomAppearance } from "@bibubots/avatar";
import { BotAppearance, type Bot, type BotInput, type Effort, type ToolGroup } from "@bibubots/shared";

/** Editable bot state shared by the create dialog and the profile panel. */
export interface BotDraft {
  name: string;
  role: string;
  description: string;
  instructions: string;
  appearance: BotAppearance;
  harness: string;
  model: string;
  effort?: Effort;
  toolGroups: ToolGroup[];
  templateId?: string;
}

export const DEFAULT_TOOL_GROUPS: ToolGroup[] = ["chat", "tasks", "memory", "routines", "skills", "web"];

export function emptyDraft(defaultHarness: string): BotDraft {
  return {
    name: "",
    role: "",
    description: "",
    instructions: "",
    appearance: randomAppearance(`new-${Date.now()}`),
    harness: defaultHarness,
    model: "",
    toolGroups: DEFAULT_TOOL_GROUPS,
  };
}

export function draftFromInput(input: BotInput, defaultHarness: string): BotDraft {
  return {
    name: input.name ?? "",
    role: input.role ?? "",
    description: input.description ?? "",
    instructions: input.instructions ?? "",
    appearance: BotAppearance.parse({ ...randomAppearance(input.name || "bot"), ...(input.appearance ?? {}) }),
    harness: input.harness ?? defaultHarness,
    model: input.model ?? "",
    effort: input.effort,
    toolGroups: input.toolGroups ?? DEFAULT_TOOL_GROUPS,
    templateId: input.templateId,
  };
}

export function draftFromBot(b: Bot): BotDraft {
  return {
    name: b.name,
    role: b.role,
    description: b.description,
    instructions: b.instructions,
    appearance: b.appearance,
    harness: b.harness,
    model: b.model,
    effort: b.effort,
    toolGroups: b.toolGroups,
  };
}

export function draftToInput(d: BotDraft): BotInput {
  return {
    name: d.name.trim(),
    role: d.role.trim(),
    description: d.description.trim(),
    instructions: d.instructions,
    appearance: d.appearance,
    harness: d.harness || undefined,
    model: d.model || undefined,
    effort: d.effort,
    toolGroups: d.toolGroups,
    templateId: d.templateId,
  };
}
