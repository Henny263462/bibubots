"use client";

import { forwardRef, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Button, type ButtonProps } from "./button";
import { Tooltip } from "./tooltip";

export interface IconButtonProps extends Omit<ButtonProps, "size"> {
  label: string;
  size?: "sm" | "md" | "lg";
  tooltip?: boolean;
  tooltipSide?: "top" | "bottom" | "left" | "right";
  children: ReactNode;
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, size = "md", tooltip = true, tooltipSide, variant = "ghost", className, children, ...props },
  ref,
) {
  const btn = (
    <Button
      ref={ref}
      aria-label={label}
      variant={variant}
      size={size === "sm" ? "icon-sm" : size === "lg" ? "icon-lg" : "icon"}
      className={cn("text-muted hover:text-fg [&_svg]:size-[18px]", size === "sm" && "[&_svg]:size-4", className)}
      {...props}
    >
      {children}
    </Button>
  );
  return tooltip ? (
    <Tooltip content={label} side={tooltipSide}>
      {btn}
    </Tooltip>
  ) : (
    btn
  );
});
