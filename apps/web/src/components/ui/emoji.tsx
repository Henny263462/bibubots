import { cn } from "@/lib/utils";

/** Fluent Emoji 3D images (public/emoji, 96×96) for the quick reactions; keys without VS16. */
const FILES: Record<string, string> = {
  "👍": "thumbs_up",
  "❤": "red_heart",
  "😂": "joy",
  "😮": "open_mouth",
  "🙏": "folded_hands",
  "✅": "check",
};

export function emojiImage(emoji: string): string | null {
  const file = FILES[emoji.replace(/️/g, "")];
  return file ? `/emoji/${file}.png` : null;
}

/** A reaction emoji: 3D image when we ship one, else the native glyph. */
export function Emoji({ emoji, size = 18, className }: { emoji: string; size?: number; className?: string }) {
  const src = emojiImage(emoji);
  if (src) {
    return (
      <img
        src={src}
        alt={emoji}
        width={size}
        height={size}
        draggable={false}
        decoding="async"
        className={cn("inline-block shrink-0 select-none", className)}
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <span
      role="img"
      aria-label={emoji}
      className={cn("inline-flex shrink-0 items-center justify-center leading-none select-none", className)}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.86) }}
    >
      {emoji}
    </span>
  );
}
