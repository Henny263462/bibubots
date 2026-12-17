"use client";

import { Folder, Monitor, SquareTerminal } from "lucide-react";
import { useState } from "react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { useApp, type BoxTab } from "@/store/app";
import { DesktopView } from "./desktop-view";
import { FileBrowser } from "./file-browser";
import { Terminals } from "./terminals";

const isTab = (v: string | null): v is BoxTab => v === "desktop" || v === "files" || v === "terminal";

/** "Box" section of the settings: the person's own desktop, files and terminals in their box. */
export function BoxView() {
  const target = useApp((s) => s.boxTarget);
  const [tab, setTab] = useState<BoxTab>(target?.tab ?? "files");
  // Desktop and terminals stay mounted after the first visit (live sessions).
  const [seen, setSeen] = useState<Set<BoxTab>>(() => new Set([tab]));

  const show = (v: BoxTab) => {
    setTab(v);
    setSeen((s) => (s.has(v) ? s : new Set(s).add(v)));
  };

  // Follow jump requests (openBox) while the section is open.
  const [seenKey, setSeenKey] = useState(target?.key);
  if (target && target.key !== seenKey) {
    setSeenKey(target.key);
    show(target.tab);
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-12 shrink-0 items-center border-b border-border px-3 md:px-4">
        <Tabs value={tab} onValueChange={(v) => isTab(v) && show(v)}>
          <TabsList>
            <TabsTrigger value="files">
              <Folder /> Dateien
            </TabsTrigger>
            <TabsTrigger value="terminal">
              <SquareTerminal /> Terminal
            </TabsTrigger>
            <TabsTrigger value="desktop">
              <Monitor /> Desktop
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
      <div className="relative min-h-0 flex-1">
        <section className={cn("absolute inset-0", tab !== "files" && "hidden")}>
          <FileBrowser target={target} />
        </section>
        {seen.has("terminal") ? (
          <section className={cn("absolute inset-0", tab !== "terminal" && "hidden")}>
            <Terminals visible={tab === "terminal"} />
          </section>
        ) : null}
        {seen.has("desktop") ? (
          <section className={cn("absolute inset-0", tab !== "desktop" && "hidden")}>
            <DesktopView visible={tab === "desktop"} />
          </section>
        ) : null}
      </div>
    </div>
  );
}
