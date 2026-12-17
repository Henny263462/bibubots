"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useApp } from "@/store/app";

/** Old links (/box, /box?tab=…&path=…) open the Box section of the settings dialog. */
export default function BoxRedirect() {
  const router = useRouter();
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tab = params.get("tab");
    useApp.getState().openBox({
      tab: tab === "desktop" || tab === "terminal" || tab === "files" ? tab : undefined,
      path: params.get("path") ?? undefined,
    });
    router.replace("/");
  }, [router]);
  return null;
}
