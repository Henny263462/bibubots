"use client";

import { ArrowLeft, Folder, Monitor, SquareTerminal } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { IconButton } from "@/components/ui/icon-button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { DesktopView } from "./desktop-view";
import { FileBrowser } from "./file-browser";
import { Terminals } from "./terminals";

type Tab = "desktop" | "files" | "terminal";
const isTab = (v: string | null): v is Tab => v === "desktop" || v === "files" || v === "terminal";

/** "Box" page: the person's own desktop, files and terminals in their box. */
export function BoxPage() {
  const params = useSearchParams();
  const router = useRouter();
  const initial = params.get("tab");
  const [tab, setTab] = useState<Tab>(isTab(initial) ? initial : "files");
  // Desktop and terminals stay mounted after the first visit (live sessions).
  const [seen, setSeen] = useState<Set<Tab>>(() => new Set([tab]));

  const change = (v: string) => {
    if (!isTab(v)) return;
    setTab(v);
    setSeen((s) => (s.has(v) ? s : new Set(s).add(v)));
    router.replace(`/box?tab=${v}`, { scroll: false });
  };

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-2 md:px-6">
        <IconButton label="Zurück" className="md:hidden" asChild>
          <Link href="/">
            <ArrowLeft />
          </Link>
        </IconButton>
        <h1 className="min-w-0 flex-1 truncate text-[15px] font-semibold">Box</h1>
        <Tabs value={tab} onValueChange={change}>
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
      </header>
      <div className="relative min-h-0 flex-1">
        <section className={cn("absolute inset-0", tab !== "files" && "hidden")}>
          <FileBrowser />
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
