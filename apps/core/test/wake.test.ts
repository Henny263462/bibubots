import { describe, expect, it } from "vitest";
import { decideWake, mentionedInText, type WakeInput } from "../src/services/wake.js";

const bots = [
  { id: "bot_post", name: "Postfach" },
  { id: "bot_rech", name: "Recherche" },
  { id: "bot_chef", name: "Chef Bot" },
];

const base = (over: Partial<WakeInput>): WakeInput => ({
  kind: "group",
  wakeMode: "mention",
  directBotId: null,
  bots,
  author: { kind: "user", id: "usr_a" },
  text: "",
  mentions: [],
  replyToAuthor: null,
  botMessagesLastMinute: 0,
  consecutiveBotMessages: 0,
  limits: { perMinute: 6, maxConsecutive: 8 },
  ...over,
});

describe("group wake rules", () => {
  it("direct chat wakes its bot, but not for its own message", () => {
    expect(decideWake(base({ kind: "direct", directBotId: "bot_post", bots: [bots[0]!] })).botIds).toEqual(["bot_post"]);
    expect(
      decideWake(base({ kind: "direct", directBotId: "bot_post", bots: [bots[0]!], author: { kind: "bot", id: "bot_post" } })).botIds,
    ).toEqual([]);
  });

  it("mention mode wakes only mentioned bots", () => {
    expect(decideWake(base({ text: "hallo zusammen" })).botIds).toEqual([]);
    expect(decideWake(base({ text: "@Recherche schau mal" })).botIds).toEqual(["bot_rech"]);
    expect(decideWake(base({ text: "hey @chef bot, verteil das" })).botIds).toEqual(["bot_chef"]);
    expect(decideWake(base({ mentions: ["bot_post"] })).botIds).toEqual(["bot_post"]);
    expect(decideWake(base({ mentions: ["bot_unknown"] })).botIds).toEqual([]);
  });

  it("does not match partial names", () => {
    expect(mentionedInText("@Postfachxyz", bots)).toEqual([]);
    expect(mentionedInText("@postfach.", bots)).toEqual(["bot_post"]);
  });

  it("reply to a bot wakes that bot", () => {
    expect(decideWake(base({ replyToAuthor: { kind: "bot", id: "bot_rech" } })).botIds).toEqual(["bot_rech"]);
  });

  it("wakeMode all and @alle wake everyone except the author", () => {
    expect(decideWake(base({ wakeMode: "all" })).botIds.sort()).toEqual(["bot_chef", "bot_post", "bot_rech"]);
    expect(decideWake(base({ text: "@alle bitte melden" })).botIds).toHaveLength(3);
    expect(decideWake(base({ wakeMode: "all", author: { kind: "bot", id: "bot_post" }, botMessagesLastMinute: 1, consecutiveBotMessages: 1 })).botIds.sort()).toEqual([
      "bot_chef",
      "bot_rech",
    ]);
  });

  it("loop protection: per-minute limit for bot messages", () => {
    const r = decideWake(base({ author: { kind: "bot", id: "bot_post" }, text: "@Recherche", botMessagesLastMinute: 6, consecutiveBotMessages: 2 }));
    expect(r).toEqual({ botIds: [], blocked: "rate" });
  });

  it("loop protection: consecutive bot messages without a human", () => {
    const r = decideWake(base({ author: { kind: "bot", id: "bot_post" }, text: "@Recherche", botMessagesLastMinute: 1, consecutiveBotMessages: 8 }));
    expect(r).toEqual({ botIds: [], blocked: "consecutive" });
    const ok = decideWake(base({ author: { kind: "bot", id: "bot_post" }, text: "@Recherche", botMessagesLastMinute: 1, consecutiveBotMessages: 7 }));
    expect(ok.botIds).toEqual(["bot_rech"]);
  });

  it("human messages are never blocked", () => {
    const r = decideWake(base({ text: "@Recherche", botMessagesLastMinute: 50, consecutiveBotMessages: 0 }));
    expect(r.botIds).toEqual(["bot_rech"]);
  });
});
