import type { ToolResult } from "@bibubots/shared";
import type { ScreenManager } from "../screens/screens.js";
import { BrowserTools } from "./browser.js";
import { ComputerTools } from "./computer.js";

/** Dispatch of box-side tools (`tool.exec`). Emits screen activity for every action. */
export class BoxTools {
  readonly browser = new BrowserTools();
  readonly computer = new ComputerTools();

  constructor(private readonly screens: ScreenManager) {}

  async exec(p: { tool: string; args: Record<string, unknown>; botId: string; display: number; tabKey?: string }): Promise<ToolResult> {
    this.screens.activity(p.display);
    let result: ToolResult;
    if (p.tool.startsWith("browser_")) result = await this.browser.exec(p.tool, p.args, p.display, p.tabKey ?? `${p.botId}:main`);
    else if (p.tool.startsWith("computer_")) result = await this.computer.exec(p.tool, p.args, p.display);
    else result = { isError: true, content: [{ type: "text", text: `Unbekanntes Box-Werkzeug ${p.tool}` }] };
    this.screens.activity(p.display);
    return result;
  }
}
