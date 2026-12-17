import * as Clipboard from 'expo-clipboard';
import { Linking, StyleSheet, View } from 'react-native';

import { haptic } from '@/lib/haptics';
import { showToast } from '@/lib/store';
import { useColors } from '@/lib/theme';

import { Icon, type IconName } from '../icon';
import { Press, Txt } from '../ui';
import type { LeafOf } from './basic';
import { ui } from './tokens';

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? '?';
  const last = parts.length > 1 ? parts[parts.length - 1]![0] : '';
  return `${first}${last}`.toUpperCase();
}

async function copy(text: string) {
  await Clipboard.setStringAsync(text);
  haptic.light();
  showToast('success', 'Kopiert');
}

/** Tappable detail row (mailto:, tel:, maps); long press copies the value. */
function ContactRow({ icon, value, url, first }: { icon: IconName; value: string; url?: string; first?: boolean }) {
  const c = useColors();
  return (
    <Press
      onPress={url ? () => void Linking.openURL(url).catch(() => showToast('error', 'Konnte nicht geöffnet werden.')) : undefined}
      onLongPress={() => void copy(value)}
      delayLongPress={350}
      accessibilityRole={url ? 'link' : 'text'}
      accessibilityHint="Lange drücken zum Kopieren"
      style={[styles.contactRow, !first && { borderTopWidth: StyleSheet.hairlineWidth * 2, borderTopColor: c.line }]}>
      <Icon name={icon} size={16} color={c.muted} />
      <Txt variant="small" weight={url ? '500' : '400'} style={{ flex: 1, textDecorationLine: url ? 'underline' : 'none', textDecorationColor: c.line }}>
        {value}
      </Txt>
    </Press>
  );
}

export function ContactBlock({ b }: { b: LeafOf<'contact'> }) {
  const c = useColors();
  const sub = [b.title, b.company].filter(Boolean).join(' · ');
  const rows: { icon: IconName; value: string; url?: string }[] = [];
  if (b.email) rows.push({ icon: 'mail', value: b.email, url: `mailto:${b.email}` });
  if (b.phone) rows.push({ icon: 'phone', value: b.phone, url: `tel:${b.phone.replace(/[^\d+]/g, '')}` });
  if (b.address) rows.push({ icon: 'map-pin', value: b.address, url: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(b.address)}` });
  return (
    <View style={{ gap: 10 }}>
      <View style={ui.row}>
        <View style={[styles.initials, { backgroundColor: c.text }]}>
          <Txt weight="700" color={c.bg} style={{ fontSize: 17 }}>
            {initials(b.name)}
          </Txt>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt weight="700" style={{ fontSize: 17, lineHeight: 22 }} numberOfLines={2}>
            {b.name}
          </Txt>
          {sub ? (
            <Txt variant="small" muted numberOfLines={2}>
              {sub}
            </Txt>
          ) : null}
        </View>
      </View>
      {rows.length ? (
        <View style={[styles.rows, { backgroundColor: c.surface }]}>
          {rows.map((r, i) => (
            <ContactRow key={r.icon} first={i === 0} {...r} />
          ))}
        </View>
      ) : null}
      {b.note ? (
        <Txt variant="small" muted>
          {b.note}
        </Txt>
      ) : null}
    </View>
  );
}

// ---------- event ----------

const MONTHS = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const WEEKDAYS = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];

/** ISO date-time or plain date (YYYY-MM-DD, read as local day). */
function parseWhen(s: string | undefined): { d: Date; dateOnly: boolean } | null {
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim());
  if (m) return { d: new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])), dateOnly: true };
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : { d, dateOnly: false };
}

const hm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const dayLabel = (d: Date) => `${WEEKDAYS[d.getDay()]}, ${d.getDate()}. ${MONTHS[d.getMonth()]}`;
const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

function timeRange(start: ReturnType<typeof parseWhen>, end: ReturnType<typeof parseWhen>, allDay: boolean): string {
  if (!start) return '';
  if (allDay || start.dateOnly) {
    if (end && !sameDay(start.d, end.d)) return `Ganztägig bis ${dayLabel(end.d)}`;
    return 'Ganztägig';
  }
  if (!end) return `${hm(start.d)} Uhr`;
  if (sameDay(start.d, end.d)) return `${hm(start.d)} – ${hm(end.d)} Uhr`;
  return `${hm(start.d)} Uhr – ${dayLabel(end.d)}, ${hm(end.d)} Uhr`;
}

const STATUS: Record<string, string> = { tentative: 'Vorläufig', cancelled: 'Abgesagt' };

export function EventBlock({ b }: { b: LeafOf<'event'> }) {
  const c = useColors();
  const start = parseWhen(b.start);
  const end = parseWhen(b.end);
  const cancelled = b.status === 'cancelled';
  const people = b.attendees?.length ?? 0;
  return (
    <View style={[ui.row, { alignItems: 'flex-start', gap: 12 }]}>
      <View style={[styles.date, { borderColor: c.line, backgroundColor: c.surface }]}>
        <Txt variant="tiny" weight="700" color={cancelled ? c.danger : c.muted} style={{ textTransform: 'uppercase', letterSpacing: 0.6 }}>
          {start ? MONTHS[start.d.getMonth()] : '–'}
        </Txt>
        <Txt weight="700" style={styles.day}>
          {start ? start.d.getDate() : '?'}
        </Txt>
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <View style={[ui.row, { alignItems: 'flex-start' }]}>
          <Txt weight="700" style={[{ flex: 1, fontSize: 16, lineHeight: 21 }, cancelled && { textDecorationLine: 'line-through' }]} muted={cancelled}>
            {b.title}
          </Txt>
          {b.status && STATUS[b.status] ? (
            <View style={[ui.pill, { backgroundColor: c.surface2 }]}>
              <View style={[styles.dot, { backgroundColor: cancelled ? c.danger : c.warning }]} />
              <Txt variant="tiny" weight="600">
                {STATUS[b.status]}
              </Txt>
            </View>
          ) : null}
        </View>
        {start ? (
          <Txt variant="small" muted>
            {dayLabel(start.d)} · {timeRange(start, end, !!b.allDay)}
          </Txt>
        ) : null}
        {b.location ? (
          <View style={[ui.row, { gap: 5, marginTop: 2 }]}>
            <Icon name="map-pin" size={13} color={c.muted} />
            <Txt variant="small" muted style={{ flex: 1 }} numberOfLines={2}>
              {b.location}
            </Txt>
          </View>
        ) : null}
        {people ? (
          <View style={[ui.row, { gap: 5 }]}>
            <Icon name="users" size={13} color={c.muted} />
            <Txt variant="small" muted style={{ flex: 1 }} numberOfLines={1}>
              {people === 1 ? '1 Teilnehmer' : `${people} Teilnehmende`}
              {people <= 3 ? `: ${b.attendees!.join(', ')}` : ''}
            </Txt>
          </View>
        ) : null}
        {b.note ? (
          <Txt variant="small" style={{ marginTop: 4 }}>
            {b.note}
          </Txt>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  initials: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  rows: { borderRadius: 12, overflow: 'hidden' },
  contactRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 10, minHeight: 44 },
  date: { width: 54, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth * 2, alignItems: 'center', paddingTop: 6, paddingBottom: 4 },
  day: { fontSize: 24, lineHeight: 28, letterSpacing: -0.5, fontVariant: ['tabular-nums'] },
  dot: { width: 6, height: 6, borderRadius: 3 },
});
