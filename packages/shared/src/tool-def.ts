import type { z } from "zod";
import type { Risk, ToolGroup } from "./entities";

export interface ToolDef<S extends z.ZodTypeAny = z.ZodTypeAny> {
  name: string;
  group: ToolGroup | "meta";
  risk: Risk;
  alwaysLoad?: boolean;
  box?: boolean;
  /** Needs the exclusive screen lease (computer use). */
  needsScreen?: boolean;
  description: string;
  input: S;
}

export const def = <S extends z.ZodTypeAny>(d: ToolDef<S>) => d;
