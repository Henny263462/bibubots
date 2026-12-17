"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { HASH_TAB } from "@/components/settings/tabs";
import { useApp } from "@/store/app";

/** Old links (/settings, /settings#nutzung …) open the settings dialog over the chat list. */
export default function SettingsPage() {
  const router = useRouter();
  useEffect(() => {
    useApp.getState().openSettings(HASH_TAB[window.location.hash.slice(1)] ?? "general");
    router.replace("/");
  }, [router]);
  return null;
}
