import type { UiWeatherCondition } from '@bibubots/shared';
import { StyleSheet, View } from 'react-native';

import { useColors } from '@/lib/theme';

import { Txt } from '../ui';
import type { LeafOf } from './basic';
import { ui } from './tokens';
import { WeatherIcon } from './weather-icon';

/** German fallback when the bot sends no summary. */
const CONDITION_LABEL: Record<UiWeatherCondition, string> = {
  clear: 'Sonnig',
  'clear-night': 'Klar',
  'partly-cloudy': 'Teils bewölkt',
  cloudy: 'Bewölkt',
  fog: 'Nebel',
  drizzle: 'Nieselregen',
  rain: 'Regen',
  thunder: 'Gewitter',
  snow: 'Schnee',
  sleet: 'Schneeregen',
  wind: 'Windig',
};

const deg = (v: number) => `${Math.round(v)}°`;

export function WeatherBlock({ b }: { b: LeafOf<'weather'> }) {
  const c = useColors();
  const details = [
    b.feelsLike !== undefined ? `Gefühlt ${deg(b.feelsLike)}` : null,
    b.humidity !== undefined ? `Feuchte ${Math.round(b.humidity)} %` : null,
    b.windKmh !== undefined ? `Wind ${Math.round(b.windKmh)} km/h` : null,
  ].filter(Boolean);
  const summary = b.summary || CONDITION_LABEL[b.condition] || '';
  return (
    <View style={{ gap: 12 }} accessible accessibilityLabel={`Wetter ${b.location}: ${deg(b.temperature)}${b.unit ?? 'C'}, ${summary}`}>
      <View style={[ui.row, { alignItems: 'flex-start' }]}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt variant="small" weight="600" muted numberOfLines={1}>
            {b.location}
          </Txt>
          <Txt style={styles.temp}>{deg(b.temperature)}</Txt>
          <Txt weight="500" numberOfLines={1}>
            {summary}
          </Txt>
          {b.high !== undefined || b.low !== undefined ? (
            <Txt variant="small" muted style={{ fontVariant: ['tabular-nums'] }}>
              {[b.high !== undefined ? `H: ${deg(b.high)}` : null, b.low !== undefined ? `T: ${deg(b.low)}` : null].filter(Boolean).join('  ')}
            </Txt>
          ) : null}
        </View>
        <WeatherIcon condition={b.condition} size={72} color={c.text} />
      </View>
      {details.length ? (
        <Txt variant="tiny" muted>
          {details.join(' · ')}
        </Txt>
      ) : null}
      {b.forecast?.length ? (
        <View style={[styles.forecast, { borderTopColor: c.line }]}>
          {b.forecast.map((f, i) => (
            <View key={i} style={styles.day} accessible accessibilityLabel={`${f.label}: ${CONDITION_LABEL[f.condition] ?? ''}, ${deg(f.high)} / ${deg(f.low)}`}>
              <Txt variant="tiny" muted weight="600" numberOfLines={1}>
                {f.label}
              </Txt>
              <WeatherIcon condition={f.condition} size={24} color={c.text} animated={false} strokeWidth={1.8} />
              <Txt variant="tiny" weight="700" style={{ fontVariant: ['tabular-nums'] }}>
                {deg(f.high)}
              </Txt>
              <Txt variant="tiny" muted style={{ fontVariant: ['tabular-nums'] }}>
                {deg(f.low)}
              </Txt>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  temp: { fontSize: 52, lineHeight: 58, fontWeight: '300', letterSpacing: -2, fontVariant: ['tabular-nums'] },
  forecast: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth * 2, paddingTop: 10 },
  day: { flex: 1, alignItems: 'center', gap: 3 },
});
