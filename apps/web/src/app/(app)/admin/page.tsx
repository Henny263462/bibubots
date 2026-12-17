"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useApp } from "@/store/app";

/** Old links (/admin) open the Verwaltung section of the settings dialog. */
export default function AdminRedirect() {
  const router = useRouter();
  useEffect(() => {
    useApp.getState().openSettings("admin");
    router.replace("/");
  }, [router]);
  return null;
}
