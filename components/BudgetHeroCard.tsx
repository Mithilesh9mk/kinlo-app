import React from 'react';
import { View, Text } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { AnimatedPressable } from './AnimatedPressable';
import { tabularNums, formatINR } from '../lib/format';
import { heroCopy, type BudgetNumbers } from '../lib/budget';

/**
 * SMS payments shown inside the hero card. 'waiting' are suggestions the user
 * has not confirmed yet; 'added' are ones Kinlo recorded automatically and the
 * user has not looked at.
 */
export type HeroPayments =
  | { kind: 'waiting'; count: number; total: number; onPress: () => void }
  | { kind: 'added'; count: number; total: number; onReview: () => void; onDismiss: () => void };

interface Props {
  numbers: BudgetNumbers;
  /** Set when the numbers come from the offline copy, "As of 9:40 PM". */
  cachedAt?: string | null;
  payments?: HeroPayments | null;
  onPress: () => void;
}

const GREEN = '#004c22';
const BROWN = '#3d2a0f';
const FILL_OK = '#8bd79b';
const FILL_WARN = '#f0a54a';
const WHITE = '#ffffff';

/**
 * Personal Spending's budget hero. One card with today's amount as the big line, the
 * month's position underneath and the SMS payments inside it. It never turns
 * red: over the month it goes brown and the bar goes amber.
 */
export function BudgetHeroCard({ numbers, cachedAt, payments, onPress }: Props) {
  const copy = heroCopy(numbers);
  const over = numbers.isOverMonth;

  const asOf = cachedAt
    ? new Date(cachedAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true })
    : null;
  const caption = asOf ? `${copy.caption}. As of ${asOf}` : copy.caption;

  const paymentWord = (count: number) => (count === 1 ? 'payment' : 'payments');

  return (
    <View className="rounded-3xl p-4" style={{ backgroundColor: over ? BROWN : GREEN }}>
      <AnimatedPressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={copy.a11y}
        scaleTo={0.98}
      >
        <Text style={{ fontSize: 12, fontWeight: '600', color: WHITE, opacity: 0.8 }}>{copy.kicker}</Text>
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.7}
          style={[{ fontSize: 30, fontWeight: '800', color: WHITE, marginTop: 2 }, tabularNums]}
        >
          {copy.primary}
        </Text>
        <Text style={{ fontSize: 13, color: WHITE, opacity: 0.92, marginTop: 2 }}>{copy.sub}</Text>

        <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
          {copy.cells.map((cell) => (
            <View
              key={cell.label}
              style={{
                flex: 1,
                // The live "From tomorrow" amount sits on a solid light chip so it reads first.
                backgroundColor: cell.highlight ? FILL_OK : 'rgba(255,255,255,0.12)',
                borderRadius: 12,
                paddingVertical: 8,
                paddingHorizontal: 10,
              }}
            >
              <Text numberOfLines={1} style={{ fontSize: 10, color: cell.highlight ? GREEN : WHITE, opacity: cell.highlight ? 1 : 0.8 }}>
                {cell.label}
              </Text>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.7}
                style={[{ fontSize: 16, fontWeight: '800', color: cell.highlight ? GREEN : WHITE, marginTop: 2 }, tabularNums]}
              >
                {cell.value}
              </Text>
            </View>
          ))}
        </View>

        <View
          style={{
            height: 6,
            borderRadius: 3,
            marginTop: 12,
            backgroundColor: 'rgba(255,255,255,0.22)',
            overflow: 'hidden',
          }}
        >
          <View
            style={{
              height: 6,
              width: `${Math.round(numbers.usedFraction * 100)}%`,
              borderRadius: 3,
              backgroundColor: numbers.nearLimit || numbers.isOverMonth ? FILL_WARN : FILL_OK,
            }}
          />
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 }}>
          <Text style={[{ flex: 1, fontSize: 11, color: WHITE, opacity: 0.85 }, tabularNums]}>{caption}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginLeft: 8 }}>
            <Text style={{ fontSize: 11, color: WHITE, opacity: 0.85 }}>Details</Text>
            <MaterialIcons name="chevron-right" size={14} color={WHITE} />
          </View>
        </View>
      </AnimatedPressable>

      {payments ? (
        payments.kind === 'waiting' ? (
          <AnimatedPressable
            onPress={payments.onPress}
            accessibilityRole="button"
            accessibilityLabel={`${payments.count} ${paymentWord(payments.count)} to add, ${formatINR(payments.total, { decimals: 0 })}. Not counted yet`}
            scaleTo={0.98}
            className="flex-row items-center justify-between"
            style={{
              marginTop: 10,
              minHeight: 44,
              borderRadius: 14,
              paddingVertical: 10,
              paddingHorizontal: 12,
              backgroundColor: 'rgba(255,255,255,0.14)',
            }}
          >
            <Text style={[{ flex: 1, fontSize: 13, fontWeight: '600', color: WHITE }, tabularNums]}>
              {`${payments.count} ${paymentWord(payments.count)} to add, ${formatINR(payments.total, { decimals: 0 })}. Not counted yet`}
            </Text>
            <MaterialIcons name="chevron-right" size={20} color={WHITE} />
          </AnimatedPressable>
        ) : (
          <View
            className="flex-row items-center"
            style={{
              marginTop: 10,
              minHeight: 44,
              borderRadius: 14,
              paddingVertical: 10,
              paddingHorizontal: 12,
              backgroundColor: 'rgba(255,255,255,0.14)',
            }}
          >
            <Text style={[{ flex: 1, fontSize: 13, fontWeight: '600', color: WHITE }, tabularNums]}>
              {`Kinlo added ${payments.count} ${paymentWord(payments.count)}, ${formatINR(payments.total, { decimals: 0 })}`}
            </Text>
            <AnimatedPressable
              onPress={payments.onReview}
              accessibilityRole="button"
              accessibilityLabel="Review payments Kinlo added"
              scaleTo={0.95}
              style={{ marginLeft: 10 }}
            >
              <Text style={{ fontSize: 13, fontWeight: '800', color: WHITE }}>Review</Text>
            </AnimatedPressable>
            <AnimatedPressable
              onPress={payments.onDismiss}
              accessibilityRole="button"
              accessibilityLabel="Dismiss"
              hitSlop={8}
              scaleTo={0.9}
              style={{ marginLeft: 10 }}
            >
              <MaterialIcons name="close" size={18} color={WHITE} />
            </AnimatedPressable>
          </View>
        )
      ) : null}
    </View>
  );
}
