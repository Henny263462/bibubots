"use client";

import { AnimatePresence, motion } from "motion/react";
import { Button } from "@/components/ui/button";

/** Floating bar that slides in while there are unsaved changes. Overlays content (no layout shift). */
export function SaveBar({ show, saving, onDiscard, onSave }: { show: boolean; saving: boolean; onDiscard: () => void; onSave: () => void }) {
  return (
    <AnimatePresence>
      {show ? (
        <motion.div
          initial={{ y: 16, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 16, opacity: 0 }}
          transition={{ type: "spring", stiffness: 640, damping: 42, opacity: { duration: 0.12 } }}
          className="absolute inset-x-3 bottom-3 z-10 mx-auto flex max-w-[728px] items-center gap-2 rounded-2xl border border-border bg-bg py-2 pr-2 pl-4 shadow-pop"
          role="region"
          aria-label="Ungespeicherte Änderungen"
        >
          <span className="min-w-0 flex-1 truncate text-[13px] text-muted">Nicht gespeichert</span>
          <Button variant="ghost" size="sm" onClick={onDiscard}>
            Verwerfen
          </Button>
          <Button variant="primary" size="sm" loading={saving} onClick={onSave}>
            Speichern
          </Button>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
