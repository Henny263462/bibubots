import { Image } from 'expo-image';
import { memo } from 'react';
import { Text } from 'react-native';

/** Fluent Emoji 3D (MIT, Microsoft), 96×96 – the reactions we offer render identically on every device. */
const IMAGES: Record<string, number> = {
  '👍': require('../../assets/emoji/thumbs_up.png'),
  '❤': require('../../assets/emoji/red_heart.png'),
  '😂': require('../../assets/emoji/joy.png'),
  '😮': require('../../assets/emoji/open_mouth.png'),
  '🙏': require('../../assets/emoji/folded_hands.png'),
  '✅': require('../../assets/emoji/check.png'),
};

/** Strips variation selectors and skin-tone modifiers so "❤️" and "❤" share one image. */
const normalize = (e: string) => e.replace(/[︎️]|\uD83C[\uDFFB-\uDFFF]/g, '');

export function hasEmojiImage(emoji: string): boolean {
  return normalize(emoji) in IMAGES;
}

/** One emoji at `size` pt: 3D image when we ship one, otherwise the system glyph. */
export const Emoji = memo(function Emoji({ emoji, size = 20 }: { emoji: string; size?: number }) {
  const src = IMAGES[normalize(emoji)];
  if (src !== undefined) {
    return <Image source={src} style={{ width: size, height: size }} contentFit="contain" accessibilityLabel={emoji} accessible cachePolicy="memory" />;
  }
  // Glyphs render a little larger than their font size; 0.86 keeps them on the image grid.
  return <Text style={{ fontSize: Math.round(size * 0.86), lineHeight: size + 2, width: size + 2, textAlign: 'center' }}>{emoji}</Text>;
});
