"use client";

import { Bot as BotIcon, ShieldCheck, Users } from "lucide-react";
import Link from "next/link";
import { AvatarSvg } from "@/components/bots/bot-avatar";
import { Button } from "@/components/ui/button";
import { useApp } from "@/store/app";

export function Home() {
  const name = useApp((s) => s.user?.name?.split(" ")[0]);
  const pending = useApp((s) => Object.values(s.approvals).filter((a) => a.status === "pending").length);
  const setCreateBotOpen = useApp((s) => s.setCreateBotOpen);
  const setCreateGroupOpen = useApp((s) => s.setCreateGroupOpen);
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-5 px-6 text-center">
      <span className="dark:invert">
        <AvatarSvg appearance={{ color: "#17131F" }} size={88} seed="home" />
      </span>
      <div>
        <h1 className="text-[22px] font-semibold tracking-tight">{name ? `Hallo ${name}` : "Hallo"}</h1>
        <p className="mt-1 text-[14px] text-muted">Wähle links einen Chat oder leg einen neuen Bot an.</p>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        <Button variant="primary" onClick={() => setCreateBotOpen(true)}>
          <BotIcon className="size-4" /> Neuer Bot
        </Button>
        <Button variant="outline" onClick={() => setCreateGroupOpen(true)}>
          <Users className="size-4" /> Neue Gruppe
        </Button>
        {pending > 0 ? (
          <Button variant="outline" asChild>
            <Link href="/approvals">
              <ShieldCheck className="size-4" /> {pending} {pending === 1 ? "Freigabe wartet" : "Freigaben warten"}
            </Link>
          </Button>
        ) : null}
      </div>
    </div>
  );
}
