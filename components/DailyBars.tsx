import React from 'react';
import { View, Text } from 'react-native';

interface DailyBarsProps {
  /** Counted spend per day of the period. Index 0 is the first day. */
  totals: number[];
  /** The even daily amount (monthly budget / days in the period). */
  evenPerDay: number;
  /** Index of today in totals. Bars after it are drawn hollow. */
  todayIndex: number;
  /** What each day still to come can have, recalculated from spending so far. Drawn as the hollow bars. */
  futurePerDay?: number;
}

const AREA = 84;
const GREEN = '#004c22';
const AMBER = '#d97706';
const QUIET = '#cfd6cd';
const GUIDE = '#404940';
const MUTED = '#707a6f';

/** Each day of the month as a bar, against the even pace. Plain Views only. */
export function DailyBars({ totals, evenPerDay, todayIndex, futurePerDay }: DailyBarsProps) {
  if (totals.length === 0) return null;

  const future = futurePerDay ?? evenPerDay;
  const max = Math.max(...totals, evenPerDay * 1.3, future, 1);
  const toPx = (v: number) => (v / max) * AREA;
  const evenHeight = toPx(evenPerDay);
  const futureHeight = toPx(future);
  const axis = ['1', '8', '15', '22', String(totals.length)];

  return (
    <View accessible accessibilityLabel={`Daily spending this month. Even pace ${Math.round(evenPerDay)} rupees a day.${futurePerDay !== undefined ? ` Days still to come can have ${Math.round(futurePerDay)} rupees each.` : ''}`}>
      <View style={{ height: AREA, flexDirection: 'row', alignItems: 'flex-end', gap: 1.5 }}>
        {totals.map((total, i) => {
          if (i > todayIndex) {
            return (
              <View
                key={i}
                style={{
                  flex: 1,
                  height: futureHeight,
                  borderTopLeftRadius: 2,
                  borderTopRightRadius: 2,
                  borderWidth: 1,
                  borderColor: QUIET,
                  backgroundColor: 'transparent',
                }}
              />
            );
          }
          const fill = total === 0 ? QUIET : total > evenPerDay ? AMBER : GREEN;
          const height = total === 0 ? 2 : Math.max(2, toPx(total));
          return (
            <View
              key={i}
              style={{ flex: 1, height, borderTopLeftRadius: 2, borderTopRightRadius: 2, backgroundColor: fill }}
            />
          );
        })}
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: evenHeight,
            borderTopWidth: 1.5,
            borderStyle: 'dashed',
            borderColor: GUIDE,
            opacity: 0.55,
          }}
        />
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 }}>
        {axis.map((label) => (
          <Text key={label} style={{ fontSize: 9.5, color: MUTED }}>
            {label}
          </Text>
        ))}
      </View>
    </View>
  );
}
