import { BotAppearance, type AvatarState } from "@bibubots/shared";

/**
 * Platform-neutral 2D bot figures, based on the Bibu logo: a round body with two
 * rounded square eyes looking up-right. `renderAvatar` returns plain SVG nodes in a
 * 100×100 viewBox; web renders them with React DOM, mobile with react-native-svg.
 * Nodes carry an `anim` hint; clients implement the hints with short, calm motion.
 */

export type AvatarNodeKind = "circle" | "ellipse" | "rect" | "path" | "text";
export type AvatarAnim = "blink" | "look" | "bob" | "pulse" | "pop" | "float" | "none";

export interface AvatarNode {
  kind: AvatarNodeKind;
  /** SVG attributes in camelCase (fill, stroke, strokeWidth, cx, cy, r, x, y, width, height, rx, d, transform, opacity, fontSize, text). */
  attrs: Record<string, string | number>;
  role: "body" | "pattern" | "eye" | "mouth" | "accessory" | "fx";
  anim?: AvatarAnim;
}

export interface AvatarRender {
  viewBox: "0 0 100 100";
  nodes: AvatarNode[];
  /** Clip path for the body (patterns are clipped to it). */
  bodyPath: string;
}

export const PALETTE = [
  "#17131F", // Bibu ink (default)
  "#0A0A0A",
  "#3A3A3A",
  "#8F8F8F",
  "#E9E9E9",
  "#FFFFFF",
  "#2F6FEB",
  "#12A150",
  "#F5A524",
  "#E5484D",
  "#8E4EC6",
  "#0EA5A4",
] as const;

const BODY_R = 40;
const C = 50;

function luminance(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m?.[1]) return 0;
  const n = Number.parseInt(m[1], 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
}

/** Eye/feature color that contrasts with the body. */
export const featureColor = (bodyColor: string) => (luminance(bodyColor) > 0.45 ? "#0A0A0A" : "#FFFFFF");

function bodyPath(shape: BotAppearance["body"]): string {
  switch (shape) {
    case "squircle":
      return "M50 10 C82 10 90 18 90 50 C90 82 82 90 50 90 C18 90 10 82 10 50 C10 18 18 10 50 10 Z";
    case "blob":
      return "M52 9 C76 10 92 26 90 52 C88 76 72 92 48 90 C24 88 9 74 10 50 C11 26 28 8 52 9 Z";
    case "capsule":
      return "M30 12 H70 A20 20 0 0 1 90 32 V68 A20 20 0 0 1 70 88 H30 A20 20 0 0 1 10 68 V32 A20 20 0 0 1 30 12 Z";
    default:
      return `M${C} ${C - BODY_R} A${BODY_R} ${BODY_R} 0 1 1 ${C - 0.01} ${C - BODY_R} Z`;
  }
}

interface EyeGeom {
  x: number;
  y: number;
}

function eyeCenters(gazeDeg: number, state: AvatarState): [EyeGeom, EyeGeom] {
  let g = gazeDeg;
  let dist = 15;
  if (state === "thinking") g = 80;
  if (state === "working") g = 10;
  if (state === "sleeping" || state === "error") dist = 4;
  const rad = (g * Math.PI) / 180;
  const cx = C + Math.cos(rad) * dist;
  const cy = C - Math.sin(rad) * dist;
  // Eyes are 16 apart, the pair slanted by −8° like the logo.
  const slant = (-8 * Math.PI) / 180;
  const dx = Math.cos(slant) * 8;
  const dy = Math.sin(slant) * 8;
  return [
    { x: cx - dx, y: cy - dy },
    { x: cx + dx, y: cy + dy },
  ];
}

function eyeNodes(a: BotAppearance, state: AvatarState, color: string): AvatarNode[] {
  const [l, r] = eyeCenters(a.gaze, state);
  const out: AvatarNode[] = [];
  for (const e of [l, r]) {
    if (state === "error") {
      out.push({
        kind: "path",
        role: "eye",
        attrs: { d: `M${e.x - 4} ${e.y - 4} L${e.x + 4} ${e.y + 4} M${e.x + 4} ${e.y - 4} L${e.x - 4} ${e.y + 4}`, stroke: color, strokeWidth: 2.6, strokeLinecap: "round", fill: "none" },
      });
      continue;
    }
    if (state === "sleeping" || a.eyes === "sleepy") {
      out.push({
        kind: "path",
        role: "eye",
        anim: state === "sleeping" ? "none" : "blink",
        attrs: { d: `M${e.x - 5} ${e.y} Q${e.x} ${e.y + (state === "sleeping" ? 3 : -3)} ${e.x + 5} ${e.y}`, stroke: color, strokeWidth: 2.6, strokeLinecap: "round", fill: "none" },
      });
      continue;
    }
    if (state === "done") {
      out.push({
        kind: "path",
        role: "eye",
        attrs: { d: `M${e.x - 5} ${e.y + 2} Q${e.x} ${e.y - 5} ${e.x + 5} ${e.y + 2}`, stroke: color, strokeWidth: 2.8, strokeLinecap: "round", fill: "none" },
      });
      continue;
    }
    const anim: AvatarAnim = state === "working" ? "look" : "blink";
    if (a.eyes === "round") {
      out.push({ kind: "circle", role: "eye", anim, attrs: { cx: e.x, cy: e.y, r: 5, fill: color } });
    } else if (a.eyes === "wide") {
      out.push({ kind: "rect", role: "eye", anim, attrs: { x: e.x - 6, y: e.y - 4, width: 12, height: 8, rx: 3.5, fill: color, transform: `rotate(-8 ${e.x} ${e.y})` } });
    } else {
      out.push({ kind: "rect", role: "eye", anim, attrs: { x: e.x - 5.6, y: e.y - 5.6, width: 11.2, height: 11.2, rx: 3, fill: color, transform: `rotate(-8 ${e.x} ${e.y})` } });
    }
  }
  return out;
}

function mouthNode(a: BotAppearance, state: AvatarState, color: string): AvatarNode | null {
  const [l, r] = eyeCenters(a.gaze, state);
  const mx = (l.x + r.x) / 2;
  const my = (l.y + r.y) / 2 + 14;
  const shape = state === "done" ? "smile" : state === "error" ? "flat" : a.mouth;
  switch (shape) {
    case "smile":
      return { kind: "path", role: "mouth", attrs: { d: `M${mx - 6} ${my} Q${mx} ${my + 5} ${mx + 6} ${my}`, stroke: color, strokeWidth: 2.4, strokeLinecap: "round", fill: "none" } };
    case "flat":
      return { kind: "path", role: "mouth", attrs: { d: `M${mx - 5} ${my + 1} L${mx + 5} ${my + 1}`, stroke: color, strokeWidth: 2.4, strokeLinecap: "round", fill: "none" } };
    case "o":
      return { kind: "circle", role: "mouth", attrs: { cx: mx, cy: my + 1, r: 2.6, fill: color } };
    default:
      return null;
  }
}

function accessoryNodes(a: BotAppearance, color: string): AvatarNode[] {
  const ink = color;
  switch (a.accessory) {
    case "glasses": {
      const [l, r] = eyeCenters(a.gaze, "idle");
      return [
        { kind: "circle", role: "accessory", attrs: { cx: l.x, cy: l.y, r: 8.5, fill: "none", stroke: ink, strokeWidth: 1.8 } },
        { kind: "circle", role: "accessory", attrs: { cx: r.x, cy: r.y, r: 8.5, fill: "none", stroke: ink, strokeWidth: 1.8 } },
        { kind: "path", role: "accessory", attrs: { d: `M${l.x + 8.5} ${l.y - 0.5} L${r.x - 8.5} ${r.y + 0.5}`, stroke: ink, strokeWidth: 1.8, fill: "none" } },
      ];
    }
    case "headset":
      return [
        { kind: "path", role: "accessory", attrs: { d: "M14 50 A36 36 0 0 1 86 50", fill: "none", stroke: "#0A0A0A", strokeWidth: 3.5, strokeLinecap: "round" } },
        { kind: "rect", role: "accessory", attrs: { x: 7, y: 44, width: 9, height: 16, rx: 4, fill: "#0A0A0A" } },
        { kind: "rect", role: "accessory", attrs: { x: 84, y: 44, width: 9, height: 16, rx: 4, fill: "#0A0A0A" } },
        { kind: "path", role: "accessory", attrs: { d: "M12 60 Q16 76 34 76", fill: "none", stroke: "#0A0A0A", strokeWidth: 2.2, strokeLinecap: "round" } },
      ];
    case "cap":
      return [
        { kind: "path", role: "accessory", attrs: { d: "M18 30 Q50 0 82 30 Z", fill: "#0A0A0A" } },
        { kind: "path", role: "accessory", attrs: { d: "M60 28 Q80 24 96 30 Q80 34 60 32 Z", fill: "#0A0A0A" } },
      ];
    case "bow":
      return [
        { kind: "path", role: "accessory", attrs: { d: "M50 14 L38 6 L38 22 Z M50 14 L62 6 L62 22 Z", fill: "#E5484D" } },
        { kind: "circle", role: "accessory", attrs: { cx: 50, cy: 14, r: 3, fill: "#E5484D" } },
      ];
    case "antenna":
      return [
        { kind: "path", role: "accessory", attrs: { d: "M50 10 L50 1", stroke: "#0A0A0A", strokeWidth: 2.2, strokeLinecap: "round" } },
        { kind: "circle", role: "accessory", anim: "pulse", attrs: { cx: 50, cy: 2, r: 3, fill: "#F5A524" } },
      ];
    case "crown":
      return [{ kind: "path", role: "accessory", attrs: { d: "M33 14 L38 2 L44 10 L50 0 L56 10 L62 2 L67 14 Z", fill: "#F5A524" } }];
    default:
      return [];
  }
}

function patternNodes(a: BotAppearance, color: string): AvatarNode[] {
  const fill = color;
  if (a.pattern === "dots") {
    const pts = [
      [28, 66],
      [40, 76],
      [24, 52],
      [72, 72],
      [60, 82],
    ];
    return pts.map(([x, y]) => ({ kind: "circle" as const, role: "pattern" as const, attrs: { cx: x!, cy: y!, r: 2.4, fill, opacity: 0.25 } }));
  }
  if (a.pattern === "stripe") {
    return [{ kind: "path", role: "pattern", attrs: { d: "M8 70 L92 58 L92 66 L8 78 Z", fill, opacity: 0.18 } }];
  }
  return [];
}

function fxNodes(state: AvatarState, color: string): AvatarNode[] {
  switch (state) {
    case "thinking":
      return [
        { kind: "circle", role: "fx", anim: "pulse", attrs: { cx: 82, cy: 16, r: 3, fill: color } },
        { kind: "circle", role: "fx", anim: "pulse", attrs: { cx: 90, cy: 8, r: 2, fill: color } },
      ];
    case "waiting":
      return [{ kind: "text", role: "fx", anim: "bob", attrs: { x: 80, y: 20, fontSize: 22, fontWeight: 700, fill: color, text: "?" } }];
    case "sleeping":
      return [{ kind: "text", role: "fx", anim: "float", attrs: { x: 78, y: 22, fontSize: 14, fontWeight: 700, fill: color, text: "z" } }];
    default:
      return [];
  }
}

/** Build the figure. `fxColor` is the color for effects outside the body (use the theme text color). */
export function renderAvatar(input: Partial<BotAppearance> | undefined, state: AvatarState = "idle", fxColor = "#0A0A0A"): AvatarRender {
  const a = BotAppearance.parse(input ?? {});
  const feature = featureColor(a.color);
  const path = bodyPath(a.body);
  const nodes: AvatarNode[] = [
    { kind: "path", role: "body", anim: state === "done" ? "pop" : state === "working" ? "bob" : "none", attrs: { d: path, fill: a.color } },
    ...patternNodes(a, feature),
    ...eyeNodes(a, state, feature),
  ];
  const mouth = mouthNode(a, state, feature);
  if (mouth) nodes.push(mouth);
  nodes.push(...accessoryNodes(a, feature), ...fxNodes(state, fxColor));
  return { viewBox: "0 0 100 100", nodes, bodyPath: path };
}

/** Static SVG string (favicons, notifications, server-side). */
export function avatarToSvg(input: Partial<BotAppearance> | undefined, state: AvatarState = "idle", size = 64, fxColor = "#0A0A0A"): string {
  const { nodes } = renderAvatar(input, state, fxColor);
  const attr = (k: string, v: string | number) => `${k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}="${String(v).replace(/"/g, "&quot;")}"`;
  const body = nodes
    .map((n) => {
      const { text, ...rest } = n.attrs;
      const attrs = Object.entries(rest).map(([k, v]) => attr(k, v)).join(" ");
      return n.kind === "text" ? `<text ${attrs}>${String(text ?? "")}</text>` : `<${n.kind} ${attrs}/>`;
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${size}" height="${size}">${body}</svg>`;
}

/** Deterministic random look from a seed (e.g. bot name) for new bots. */
export function randomAppearance(seed: string): BotAppearance {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  const pick = <T,>(arr: readonly T[]) => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    return arr[Math.abs(h) % arr.length]!;
  };
  return BotAppearance.parse({
    body: pick(["round", "round", "squircle", "blob", "capsule"] as const),
    color: pick(PALETTE),
    eyes: pick(["square", "square", "round", "wide"] as const),
    mouth: pick(["none", "none", "smile", "flat"] as const),
    accessory: pick(["none", "none", "glasses", "headset", "cap", "bow", "antenna", "crown"] as const),
    pattern: pick(["none", "none", "dots", "stripe"] as const),
    gaze: 35,
  });
}

export const AVATAR_OPTIONS = {
  body: ["round", "squircle", "blob", "capsule"],
  eyes: ["square", "round", "wide", "sleepy"],
  mouth: ["none", "smile", "flat", "o"],
  accessory: ["none", "glasses", "headset", "cap", "bow", "antenna", "crown"],
  pattern: ["none", "dots", "stripe"],
  color: PALETTE,
} as const;
