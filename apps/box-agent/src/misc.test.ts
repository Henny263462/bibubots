import path from "node:path";
import { describe, expect, it } from "vitest";
import { boxPath } from "./config.js";
import { backoffDelay } from "./connection.js";
import { isInside, resolveLexical } from "./files.js";
import { parseVersion } from "./harness/detect.js";
import { detectDeviceCode, detectNeedsInput, detectUrl, displayText, stripAnsi } from "./login/parse.js";
import { allocateDisplay, portsFor } from "./screens/screens.js";
import { clickArgs, scrollArgs } from "./tools/computer.js";
import { AsyncQueue } from "./util/async-queue.js";

describe("AsyncQueue", () => {
  it("delivers buffered and later items, then ends", async () => {
    const q = new AsyncQueue<number>();
    q.push(1);
    setTimeout(() => {
      q.push(2);
      q.close();
    }, 5);
    const got: number[] = [];
    for await (const v of q) got.push(v);
    expect(got).toEqual([1, 2]);
    expect(q.push(3)).toBe(false);
  });

  it("propagates failure", async () => {
    const q = new AsyncQueue<number>();
    setTimeout(() => q.fail(new Error("boom")), 5);
    await expect(q.next()).rejects.toThrow("boom");
  });
});

describe("backoff", () => {
  it("grows and caps", () => {
    expect(backoffDelay(0, 1000, 30_000, () => 1)).toBe(1000);
    expect(backoffDelay(3, 1000, 30_000, () => 1)).toBe(8000);
    expect(backoffDelay(10, 1000, 30_000, () => 1)).toBe(30_000);
    expect(backoffDelay(10, 1000, 30_000, () => 0)).toBe(15_000);
  });
});

describe("paths", () => {
  const home = path.resolve("/srv/box");
  it("maps /home/bibu to BOX_HOME", () => {
    expect(boxPath("/home/bibu/bots/b1", home)).toBe(path.join(home, "bots", "b1"));
    expect(boxPath("bots/b1", home)).toBe(path.join(home, "bots", "b1"));
  });
  it("rejects traversal", () => {
    expect(resolveLexical("/home/bibu/shared/a.txt", home)).toBe(path.join(home, "shared", "a.txt"));
    expect(() => resolveLexical("../etc/passwd", home)).toThrow();
    expect(() => resolveLexical("/home/bibu/../x", home)).toThrow();
    expect(() => resolveLexical("/etc/passwd", home)).toThrow();
    expect(() => resolveLexical("a\0b", home)).toThrow();
    expect(isInside(home, home)).toBe(true);
    expect(isInside(home, `${home}-other`)).toBe(false);
  });
});

describe("login parsing", () => {
  it("strips ansi and finds urls", () => {
    const raw = "\x1b[1mBrowser didn't open?\x1b[0m Use the url below:\r\n\x1b]8;;https://claude.ai/oauth/authorize?code=true&x=1\x07https://claude.ai/oauth/authorize?code=true&x=1\x1b]8;;\x07\r\n\r\nPaste code here if prompted > ";
    const text = stripAnsi(raw);
    expect(text).not.toContain("\x1b");
    expect(detectUrl(raw, text)).toBe("https://claude.ai/oauth/authorize?code=true&x=1");
    expect(detectNeedsInput(text)).toBe(true);
    expect(displayText("a\n\n\n\nb")).toBe("a\n\nb");
  });

  it("finds codex device codes", () => {
    const text = stripAnsi("Follow these steps:\n1. Open https://auth.openai.com/codex/device\n2. Enter this one-time code\n   ABCD-12345\n");
    expect(detectUrl("", text)).toBe("https://auth.openai.com/codex/device");
    expect(detectDeviceCode(text)).toBe("ABCD-12345");
    expect(detectNeedsInput("Waiting for login…")).toBe(false);
  });
});

describe("screens and computer", () => {
  it("allocates displays and ports", () => {
    expect(allocateDisplay([])).toBe(1);
    expect(allocateDisplay([1, 2, 4])).toBe(3);
    expect(portsFor(3)).toEqual({ vncPort: 6083, rfbPort: 5903, cdpPort: 9203 });
  });
  it("builds xdotool args", () => {
    expect(clickArgs(10.4, 20.6, "right", true)).toEqual(["mousemove", "10", "21", "click", "--repeat", "2", "--delay", "80", "3"]);
    expect(scrollArgs(5, 5, -2, 3)).toEqual([
      ["mousemove", "5", "5"],
      ["click", "--repeat", "3", "--delay", "30", "5"],
      ["click", "--repeat", "2", "--delay", "30", "6"],
    ]);
  });
  it("parses versions", () => {
    expect(parseVersion("2.1.348 (Claude Code)")).toBe("2.1.348");
    expect(parseVersion("codex-cli 0.130.0")).toBe("0.130.0");
    expect(parseVersion("nothing")).toBeUndefined();
  });
});
