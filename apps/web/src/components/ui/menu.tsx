"use client";

import * as CM from "@radix-ui/react-context-menu";
import * as DM from "@radix-ui/react-dropdown-menu";
import { Check, ChevronRight } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

const content =
  "anim-pop z-[75] min-w-[200px] overflow-hidden rounded-2xl border border-border bg-bg p-1.5 shadow-pop select-none";
const item =
  "relative flex h-9 w-full cursor-default items-center gap-2.5 rounded-xl px-2.5 text-[13.5px] outline-none transition-colors duration-[120ms] " +
  "data-[highlighted]:bg-hover data-[disabled]:pointer-events-none data-[disabled]:opacity-40 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted";
const danger = "text-danger [&_svg]:!text-danger";
const sep = "mx-1 my-1 h-px bg-border";
const labelCls = "px-2.5 pt-1.5 pb-1 text-[11px] font-medium tracking-wide text-muted uppercase";

// ----- Dropdown -----
export const Dropdown = DM.Root;
export const DropdownTrigger = DM.Trigger;
export function DropdownContent({ className, align = "end", sideOffset = 6, ...props }: ComponentProps<typeof DM.Content>) {
  return (
    <DM.Portal>
      <DM.Content align={align} sideOffset={sideOffset} className={cn(content, className)} {...props} />
    </DM.Portal>
  );
}
export function DropdownItem({ className, destructive, ...props }: ComponentProps<typeof DM.Item> & { destructive?: boolean }) {
  return <DM.Item className={cn(item, destructive && danger, className)} {...props} />;
}
export const DropdownSeparator = () => <DM.Separator className={sep} />;
export const DropdownLabel = ({ children }: { children: ReactNode }) => <DM.Label className={labelCls}>{children}</DM.Label>;
export const DropdownRadioGroup = DM.RadioGroup;
export function DropdownRadioItem({ className, children, ...props }: ComponentProps<typeof DM.RadioItem>) {
  return (
    <DM.RadioItem className={cn(item, "pr-8", className)} {...props}>
      {children}
      <DM.ItemIndicator className="absolute right-2.5">
        <Check className="!text-fg" />
      </DM.ItemIndicator>
    </DM.RadioItem>
  );
}
export const DropdownSub = DM.Sub;
export function DropdownSubTrigger({ className, children, ...props }: ComponentProps<typeof DM.SubTrigger>) {
  return (
    <DM.SubTrigger className={cn(item, "data-[state=open]:bg-hover", className)} {...props}>
      {children}
      <ChevronRight className="ml-auto" />
    </DM.SubTrigger>
  );
}
export function DropdownSubContent({ className, ...props }: ComponentProps<typeof DM.SubContent>) {
  return (
    <DM.Portal>
      <DM.SubContent sideOffset={6} className={cn(content, className)} {...props} />
    </DM.Portal>
  );
}

// ----- Context menu -----
export const ContextMenu = CM.Root;
export const ContextMenuTrigger = CM.Trigger;
export function ContextMenuContent({ className, ...props }: ComponentProps<typeof CM.Content>) {
  return (
    <CM.Portal>
      <CM.Content className={cn(content, className)} {...props} />
    </CM.Portal>
  );
}
export function ContextMenuItem({ className, destructive, ...props }: ComponentProps<typeof CM.Item> & { destructive?: boolean }) {
  return <CM.Item className={cn(item, destructive && danger, className)} {...props} />;
}
export const ContextMenuSeparator = () => <CM.Separator className={sep} />;
export const ContextMenuSub = CM.Sub;
export function ContextMenuSubTrigger({ className, children, ...props }: ComponentProps<typeof CM.SubTrigger>) {
  return (
    <CM.SubTrigger className={cn(item, "data-[state=open]:bg-hover", className)} {...props}>
      {children}
      <ChevronRight className="ml-auto" />
    </CM.SubTrigger>
  );
}
export function ContextMenuSubContent({ className, ...props }: ComponentProps<typeof CM.SubContent>) {
  return (
    <CM.Portal>
      <CM.SubContent sideOffset={6} className={cn(content, className)} {...props} />
    </CM.Portal>
  );
}
