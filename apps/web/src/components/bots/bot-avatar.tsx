"use client";

import { renderAvatar, type AvatarNode } from "@bibubots/avatar";
import type { AvatarState, BotAppearance } from "@bibubots/shared";
import { memo, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { cn, hashString } from "@/lib/utils";
import { botAvatarState, useApp } from "@/store/app";

function NodeEl({ node }: { node: AvatarNode }) {
  const { text, ...attrs } = node.attrs;
  const props = attrs as Record<string, string | number>;
  switch (node.kind) {
    case "circle":
      return <circle {...props} />;
    case "ellipse":
      return <ellipse {...props} />;
    case "rect":
      return <rect {...props} />;
    case "path":
      return <path {...props} />;
    case "text":
      return (
        <text {...props} style={{ fontFamily: "var(--font-sans)" }}>
          {String(text ?? "")}
        </text>
      );
  }
}

/** Pure SVG rendering of a bot figure with CSS-implemented animation hints. */
export const AvatarSvg = memo(function AvatarSvg({
  appearance,
  state = "idle",
  size = 40,
  seed = "bibu",
  className,
  animate = true,
}: {
  appearance: Partial<BotAppearance> | undefined;
  state?: AvatarState;
  size?: number;
  seed?: string;
  className?: string;
  animate?: boolean;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const render = useMemo(() => renderAvatar(appearance, state, "currentColor"), [appearance, state]);
  const h = hashString(seed);
  const style = {
    width: size,
    height: size,
    "--av-delay": `${-((h % 5000) / 1000).toFixed(2)}s`,
    "--av-blink-dur": `${(4.6 + ((h >> 8) % 2400) / 1000).toFixed(2)}s`,
  } as CSSProperties;

  const body = render.nodes.find((n) => n.role === "body");
  const patterns = render.nodes.filter((n) => n.role === "pattern");
  const eyes = render.nodes.filter((n) => n.role === "eye");
  const rest = render.nodes.filter((n) => n.role === "mouth" || n.role === "accessory");
  const fx = render.nodes.filter((n) => n.role === "fx");
  const eyeAnim = animate ? eyes.find((e) => e.anim && e.anim !== "none")?.anim : undefined;
  const bodyAnim = animate ? body?.anim : undefined;

  const wrap = (anim: string | undefined, children: ReactNode, key?: string) =>
    anim && anim !== "none" ? (
      <g key={key} className={`av-${anim}`}>
        {children}
      </g>
    ) : (
      <g key={key}>{children}</g>
    );

  const figure = (
    <>
      {body ? <NodeEl node={body} /> : null}
      {patterns.length ? <g clipPath={`url(#${uid}-clip)`}>{patterns.map((n, i) => <NodeEl key={i} node={n} />)}</g> : null}
      {wrap(eyeAnim === "blink" || eyeAnim === "look" ? eyeAnim : undefined, eyes.map((n, i) => <NodeEl key={i} node={n} />))}
      {rest.map((n, i) => wrap(animate ? n.anim : undefined, <NodeEl node={n} />, `r${i}`))}
    </>
  );

  return (
    <svg
      viewBox={render.viewBox}
      className={cn("av shrink-0 overflow-visible text-fg", className)}
      style={style}
      aria-hidden
    >
      <defs>
        <clipPath id={`${uid}-clip`}>
          <path d={render.bodyPath} />
        </clipPath>
      </defs>
      {bodyAnim === "bob" || bodyAnim === "pop" ? (
        <g key={bodyAnim} className={`av-${bodyAnim}`}>
          {figure}
        </g>
      ) : (
        figure
      )}
      {fx.map((n, i) => wrap(animate ? n.anim : undefined, <NodeEl node={n} />, `fx${i}`))}
    </svg>
  );
});

/** Live avatar state for a bot, including a short transient "done" after work ends. */
export function useBotAvatarState(botId: string): AvatarState {
  const base = useApp((s) => botAvatarState(s, botId));
  const [done, setDone] = useState(false);
  const prev = useRef(base);
  useEffect(() => {
    const was = prev.current;
    prev.current = base;
    if ((was === "working" || was === "thinking") && base === "idle") {
      setDone(true);
      const t = setTimeout(() => setDone(false), 1400);
      return () => clearTimeout(t);
    }
    if (base !== "idle") setDone(false);
  }, [base]);
  return done && base === "idle" ? "done" : base;
}

const dotTone: Partial<Record<AvatarState, string>> = {
  idle: "bg-success",
  done: "bg-success",
  thinking: "bg-fg status-pulse",
  working: "bg-fg status-pulse",
  waiting: "bg-warning status-pulse",
  error: "bg-danger",
  sleeping: "bg-muted",
};

export function StatusDot({ state, size = 10, className }: { state: AvatarState; size?: number; className?: string }) {
  return (
    <span
      className={cn("absolute right-0 bottom-0 rounded-full ring-2 ring-bg", dotTone[state] ?? "bg-muted", className)}
      style={{ width: size, height: size }}
    />
  );
}

/** Avatar of a bot from the store, with live state and optional status dot. */
export function BotAvatar({
  botId,
  size = 40,
  statusDot,
  className,
  animate = true,
}: {
  botId: string;
  size?: number;
  statusDot?: boolean;
  className?: string;
  animate?: boolean;
}) {
  const appearance = useApp((s) => s.bots[botId]?.appearance);
  const state = useBotAvatarState(botId);
  return (
    <span className={cn("relative inline-flex shrink-0", className)} style={{ width: size, height: size }}>
      <AvatarSvg appearance={appearance} state={state} size={size} seed={botId} animate={animate} />
      {statusDot ? <StatusDot state={state} size={Math.max(8, Math.round(size * 0.24))} /> : null}
    </span>
  );
}

/** Overlapping avatars for group chats. */
export function GroupAvatar({ botIds, size = 44 }: { botIds: string[]; size?: number }) {
  const ids = botIds.slice(0, 3);
  const small = Math.round(size * (ids.length > 2 ? 0.56 : 0.66));
  const positions =
    ids.length <= 1
      ? [{ left: (size - small) / 2, top: (size - small) / 2 }]
      : ids.length === 2
        ? [
            { left: 0, top: 0 },
            { left: size - small, top: size - small },
          ]
        : [
            { left: (size - small) / 2, top: 0 },
            { left: 0, top: size - small },
            { left: size - small, top: size - small },
          ];
  return (
    <span className="relative inline-block shrink-0 rounded-full bg-surface-2" style={{ width: size, height: size }}>
      {ids.map((id, i) => (
        <span key={id} className="absolute" style={positions[i]}>
          <BotAvatar botId={id} size={small} animate={false} />
        </span>
      ))}
    </span>
  );
}
