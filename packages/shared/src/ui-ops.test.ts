import { describe, expect, it } from "vitest";
import { applyUiOps } from "./ui-ops";
import { UiBlock } from "./ui";
import { z } from "zod";

const list = [{ type: "card", title: "Einkauf", children: [{ type: "list", items: [{ title: "Milch" }, { title: "Brot" }] }] }];

describe("applyUiOps", () => {
  it("sets, appends, inserts and removes by path without touching the input", () => {
    const r = applyUiOps(list, [
      { path: "0.children.0.items.0.done", value: true },
      { path: "0.children.0.items.2", value: { title: "Eier" } },
      { path: "0.children.0.items.0", insert: true, value: { title: "Kaffee" } },
      { path: "0.children.0.items.2", remove: true },
    ]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const items = (r.blocks[0] as { children: { items: { title: string; done?: boolean }[] }[] }).children[0]!.items;
    expect(items.map((i) => i.title)).toEqual(["Kaffee", "Milch", "Eier"]);
    expect(items[1]!.done).toBe(true);
    expect(z.array(UiBlock).safeParse(r.blocks).success).toBe(true);
    expect((list[0]!.children[0]!.items[0] as { done?: boolean }).done).toBeUndefined();
  });

  it("explains bad paths", () => {
    const r = applyUiOps(list, [{ path: "0.children.3.items.0.done", value: true }]);
    expect(r.ok).toBe(false);
    expect(applyUiOps(list, [{ path: "__proto__.x", value: 1 }]).ok).toBe(false);
    expect(applyUiOps(list, [{ path: "0.children.0.items.9", value: {} }]).ok).toBe(false);
  });
});
