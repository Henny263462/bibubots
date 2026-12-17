import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { useColors } from '@/lib/theme';

import { Txt } from '../ui';
import type { LeafOf } from './basic';
import { PieChart } from './chart-pie';
import { PLOT_H, XyChart } from './chart-xy';
import { fmtNum, seriesColor } from './tokens';

type Chart = LeafOf<'chart'>;

function Swatch({ color, line }: { color: string; line?: boolean }) {
  return <View style={[line ? styles.swLine : styles.swBox, { backgroundColor: color }]} />;
}

/** Values of the tapped label, one per series (text ink; the swatch carries identity). */
function Readout({ b, sel }: { b: Chart; sel: number | null }) {
  const c = useColors();
  if (sel === null) {
    return (
      <Txt variant="tiny" muted style={styles.readout}>
        Tippe auf einen Wert
      </Txt>
    );
  }
  return (
    <View style={[styles.readout, styles.readRow]}>
      <Txt variant="tiny" weight="700">
        {b.labels[sel]}
      </Txt>
      {b.series.map((s, i) =>
        s.values[sel] !== undefined ? (
          <View key={i} style={styles.readItem}>
            <Swatch color={seriesColor(c.text, i)} line={b.kind !== 'bar'} />
            {b.series.length > 1 ? (
              <Txt variant="tiny" muted numberOfLines={1}>
                {s.name}
              </Txt>
            ) : null}
            <Txt variant="tiny" weight="600" style={{ fontVariant: ['tabular-nums'] }}>
              {fmtNum(s.values[sel]!, b.unit)}
            </Txt>
          </View>
        ) : null,
      )}
    </View>
  );
}

export function ChartBlock({ b }: { b: Chart }) {
  const c = useColors();
  const [width, setWidth] = useState(0);
  const [sel, setSel] = useState<number | null>(null);
  const pie = b.kind === 'pie' || b.kind === 'donut';
  return (
    <View style={{ gap: 8 }} onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))} accessibilityLabel={`Diagramm${b.title ? `: ${b.title}` : ''}`}>
      {b.title ? (
        <Txt variant="small" weight="700">
          {b.title}
          {b.unit && !pie ? (
            <Txt variant="tiny" muted>
              {'  '}in {b.unit}
            </Txt>
          ) : null}
        </Txt>
      ) : null}
      {pie ? null : <Readout b={b} sel={sel} />}
      {width <= 0 ? (
        <View style={{ height: pie ? 180 : PLOT_H + 24 }} />
      ) : pie ? (
        <PieChart b={b} width={width} sel={sel} onSelect={setSel} />
      ) : (
        <XyChart b={b} width={width} sel={sel} onSelect={setSel} />
      )}
      {!pie && b.series.length > 1 ? (
        <View style={styles.legend}>
          {b.series.map((s, i) => (
            <View key={i} style={styles.readItem}>
              <Swatch color={seriesColor(c.text, i)} line={b.kind !== 'bar'} />
              <Txt variant="tiny" muted>
                {s.name}
              </Txt>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  readout: { minHeight: 18 },
  readRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 10, rowGap: 2 },
  readItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 4 },
  swBox: { width: 9, height: 9, borderRadius: 2 },
  swLine: { width: 12, height: 2.5, borderRadius: 2 },
});
