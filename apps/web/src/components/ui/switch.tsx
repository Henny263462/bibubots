"use client";

import * as S from "@radix-ui/react-switch";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export function Switch({ className, ...props }: ComponentProps<typeof S.Root>) {
  return (
    <S.Root
      className={cn(
        "relative inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full bg-surface-2 transition-colors duration-[160ms] ease-out",
        "border border-border data-[state=checked]:border-transparent data-[state=checked]:bg-accent disabled:opacity-45",
        className,
      )}
      {...props}
    >
      <S.Thumb className="block size-4 translate-x-[3px] rounded-full bg-bg shadow-[0_1px_2px_rgba(0,0,0,0.25)] transition-transform duration-[160ms] ease-out data-[state=checked]:translate-x-[18px]" />
    </S.Root>
  );
}
