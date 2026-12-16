import type { ToolResult } from "@bibubots/shared";
import { harnessEnv, IS_LINUX } from "../config.js";
import { errMsg } from "../log.js";
import { execFile, sleep } from "../util/proc.js";

const fail = (t: string): ToolResult => ({ isError: true, content: [{ type: "text", text: t }] });

/** xdotool arguments for a scroll at x,y. Pure (tested). */
export function scrollArgs(x: number, y: number, dx: number, dy: number): string[][] {
  const cmds: string[][] = [["mousemove", String(Math.round(x)), String(Math.round(y))]];
  const v = Math.round(dy);
  const h = Math.round(dx);
  if (v) cmds.push(["click", "--repeat", String(Math.abs(v)), "--delay", "30", v > 0 ? "5" : "4"]);
  if (h) cmds.push(["click", "--repeat", String(Math.abs(h)), "--delay", "30", h > 0 ? "7" : "6"]);
  return cmds;
}

export function clickArgs(x: number, y: number, button: string, double: boolean): string[] {
  const b = button === "right" ? "3" : button === "middle" ? "2" : "1";
  return ["mousemove", String(Math.round(x)), String(Math.round(y)), "click", ...(double ? ["--repeat", "2", "--delay", "80"] : []), b];
}

/** Computer use on a virtual display via xdotool + ImageMagick. */
export class ComputerTools {
  private async xdo(display: number, args: string[]): Promise<void> {
    const res = await execFile("xdotool", args, { env: harnessEnv({ display }), timeoutMs: 30_000 });
    if (res.code !== 0) throw new Error(res.stderr.trim() || `xdotool ${args[0]} fehlgeschlagen`);
  }

  async screenshot(display: number): Promise<ToolResult> {
    const env = harnessEnv({ display });
    let res = await execFile("import", ["-window", "root", "png:-"], { env, timeoutMs: 30_000 }).catch(() => null);
    if (!res || res.code !== 0 || !res.stdoutBuf.length) {
      // Fallback: xwd piped through convert.
      const xwd = await execFile("xwd", ["-root", "-silent", "-display", `:${display}`], { env, timeoutMs: 30_000 });
      res = await execFile("convert", ["xwd:-", "png:-"], { env, timeoutMs: 30_000, input: xwd.stdoutBuf });
    }
    if (res.code !== 0 || !res.stdoutBuf.length) return fail(`Screenshot fehlgeschlagen: ${res.stderr.trim()}`);
    return { isError: false, content: [{ type: "image", data: res.stdoutBuf.toString("base64"), mimeType: "image/png" }] };
  }

  /** Action result with a fresh screenshot so the model sees the effect. */
  private async after(display: number, message: string): Promise<ToolResult> {
    await sleep(400);
    const shot = await this.screenshot(display);
    return { isError: false, content: [{ type: "text", text: message }, ...(shot.isError ? [] : shot.content)] };
  }

  async exec(tool: string, args: Record<string, unknown>, display: number): Promise<ToolResult> {
    if (!IS_LINUX) return fail("Computer-Werkzeuge sind nur in der Linux-Box verfügbar.");
    try {
      switch (tool) {
        case "computer_screenshot":
          return await this.screenshot(display);
        case "computer_click": {
          const x = Number(args.x);
          const y = Number(args.y);
          await this.xdo(display, clickArgs(x, y, String(args.button ?? "left"), !!args.double));
          return await this.after(display, `Geklickt bei ${Math.round(x)},${Math.round(y)}.`);
        }
        case "computer_type": {
          await this.xdo(display, ["type", "--delay", "12", "--", String(args.text ?? "")]);
          return await this.after(display, "Getippt.");
        }
        case "computer_key": {
          const keys = String(args.keys ?? "").split(/\s+/).filter(Boolean);
          if (!keys.length) return fail("Keine Tasten angegeben.");
          await this.xdo(display, ["key", "--delay", "40", "--", ...keys]);
          return await this.after(display, `Tasten gedrückt: ${keys.join(" ")}.`);
        }
        case "computer_scroll": {
          for (const cmd of scrollArgs(Number(args.x), Number(args.y), Number(args.dx ?? 0), Number(args.dy ?? 3))) await this.xdo(display, cmd);
          return await this.after(display, "Gescrollt.");
        }
        default:
          return fail(`Unbekanntes Computer-Werkzeug ${tool}`);
      }
    } catch (e) {
      return fail(`Fehler: ${errMsg(e)}`);
    }
  }
}
