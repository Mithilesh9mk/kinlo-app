import React, { useEffect, useRef, useState } from 'react';
import { Tabs } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View, type ColorValue, type LayoutChangeEvent } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  useReducedMotion,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { TAB_BAR_HEIGHT, useTabBarBottom } from '../../hooks/useTabBarBottom';

const ACTIVE = '#004c22';
const INACTIVE = '#707a6f';

/**
 * Floating pill tab bar.
 *
 * Translucency is rgba + shadow rather than expo-blur, so no extra native
 * module is needed — matching the `liquidGlass` treatment on the cards.
 *
 * Two things about this navigator that cost several attempts to work out:
 *
 * 1. `tabBarItemStyle` is applied to an OUTER wrapper View, not to the
 *    pressable that lays out the icon and label. That pressable carries the
 *    library's `tabVerticalUiKit` style with `justifyContent: 'flex-start'`,
 *    which no style option can reach — so the content sat pinned to the top
 *    of the pill no matter what was passed. `tabBarButton` replaces that
 *    pressable outright, which is the only way to centre it.
 *
 * 2. `tabBarIcon` renders inside a fixed 31x28 box (TabBarIcon's
 *    `wrapperUikit`). Drawing a custom icon+label stack in there overflowed
 *    the box and pushed everything upward. The icon slot gets only an icon;
 *    the label is left to the navigator via `tabBarLabel`.
 *
 * Positioning uses margins, not left/right — the base style sets
 * `start: 0 / end: 0`, and in React Native those are separate properties that
 * left/right do not override.
 */
const PRESS_SPRING = { damping: 15, stiffness: 300, mass: 0.5 };

function TabBarButton({ children, onPress, onLongPress, onPressIn, onPressOut, style, accessibilityState, ...rest }: any) {
  // Whole-button squish like RT's ScalePressable (activeScale 0.92). Applied to an
  // inner view so the outer pressable's flex layout is unchanged.
  const reduceMotion = useReducedMotion();
  const pressScale = useSharedValue(1);
  const pressStyle = useAnimatedStyle(() => ({ transform: [{ scale: pressScale.value }] }));
  return (
    <Pressable
      {...rest}
      onPress={onPress}
      onLongPress={onLongPress}
      onPressIn={(e) => {
        if (!reduceMotion) pressScale.value = withSpring(0.92, PRESS_SPRING);
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        if (!reduceMotion) pressScale.value = withSpring(1, PRESS_SPRING);
        onPressOut?.(e);
      }}
      accessibilityState={accessibilityState}
      style={[style, styles.tabPressable]}
    >
      <Animated.View style={[{ alignItems: 'center', justifyContent: 'center' }, pressStyle]}>
        {children}
      </Animated.View>
    </Pressable>
  );
}

/**
 * Icon "bounce" on focus (same as the sister app RT): a quick press, a spring
 * overshoot, then settle, plus a 2px lift. Plays only on a real focus change.
 * Transform-only, so the navigator's fixed 31x28 icon box never reflows.
 */
const BOX_W = 31;
const BOX_H = 28;

function AnimatedTabIcon({
  name,
  color,
  focused,
}: {
  name: React.ComponentProps<typeof MaterialIcons>['name'];
  color: ColorValue;
  focused: boolean;
}) {
  const reduceMotion = useReducedMotion();
  // Start at the final state for `focused` so first mount needs no animation.
  const scale = useSharedValue(1);
  const lift = useSharedValue(focused ? -2 : 0);
  const prevFocused = useRef(focused);

  useEffect(() => {
    // Only react to real focus changes (also safe under StrictMode double effects).
    if (prevFocused.current === focused) return;
    prevFocused.current = focused;
    if (reduceMotion) {
      scale.value = 1;
      lift.value = focused ? -2 : 0;
      return;
    }
    if (focused) {
      scale.value = withSequence(
        withTiming(0.85, { duration: 90 }),
        withSpring(1.12, { damping: 9, stiffness: 260 }),
        withSpring(1, { damping: 12, stiffness: 200 }),
      );
      lift.value = withSpring(-2, { damping: 12, stiffness: 200 });
    } else {
      scale.value = withTiming(1, { duration: 150 });
      lift.value = withTiming(0, { duration: 150 });
    }
  }, [focused, reduceMotion, scale, lift]);

  const iconStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: lift.value }, { scale: scale.value }],
  }));

  return (
    <View style={styles.iconBox}>
      <Animated.View style={iconStyle}>
        <MaterialIcons name={name} size={22} color={color} />
      </Animated.View>
    </View>
  );
}

/**
 * Sliding pill behind the active tab (same spring/shape as RT). Rendered via
 * `tabBarBackground`, which sits absoluteFill behind the items. The bar has
 * paddingHorizontal 4, so the four items span (width - 8) / 4 each.
 */
const BAR_PAD = 4;
const TAB_COUNT = 4;
const PILL_SPRING = { damping: 18, stiffness: 220, mass: 0.8 };

function SlidingTabPill({ activeIndex }: { activeIndex: number }) {
  const reduceMotion = useReducedMotion();
  const [width, setWidth] = useState(0);
  const x = useSharedValue(0);
  const opacity = useSharedValue(0);
  const ready = useRef(false);
  const tabW = (width - BAR_PAD * 2) / TAB_COUNT;

  useEffect(() => {
    if (width <= 0) return;
    const target = BAR_PAD + activeIndex * tabW + 6;
    if (!ready.current) {
      // First known position: place instantly, then fade in (like RT).
      ready.current = true;
      x.value = target;
      opacity.value = reduceMotion ? 1 : withTiming(1, { duration: 150 });
      return;
    }
    x.value = reduceMotion ? target : withSpring(target, PILL_SPRING);
  }, [width, activeIndex, tabW, reduceMotion, x, opacity]);

  const style = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateX: x.value }],
  }));

  return (
    <View
      pointerEvents="none"
      style={styles.pillLayer}
      onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
    >
      {width > 0 ? <Animated.View style={[styles.slidingPill, { width: tabW - 12 }, style]} /> : null}
    </View>
  );
}

const TAB_ROUTES = ['index', 'groups', 'analytics', 'profile'];

export default function TabLayout() {
  const [activeIndex, setActiveIndex] = useState(0);
  const { bottom } = useTabBarBottom();
  return (
    <Tabs
      screenListeners={{
        state: (e: any) => {
          const i = e?.data?.state?.index;
          if (typeof i === 'number' && i >= 0 && i < TAB_ROUTES.length) setActiveIndex(i);
        },
      }}
      screenOptions={{
        headerShown: false,
        animation: 'none',
        // Opaque scene background so outgoing/incoming screens never ghost through.
        sceneStyle: { backgroundColor: '#fcf9f4' },
        tabBarShowLabel: true,
        tabBarActiveTintColor: ACTIVE,
        tabBarInactiveTintColor: INACTIVE,
        tabBarStyle: [styles.tabBar, { bottom }],
        tabBarLabelStyle: styles.tabLabel,
        tabBarBackground: () => <SlidingTabPill activeIndex={activeIndex} />,
        tabBarButton: (props) => <TabBarButton {...props} />,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          tabBarLabel: 'Home',
          tabBarIcon: ({ color, focused }) => <AnimatedTabIcon name="home" color={color} focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="groups"
        options={{
          tabBarLabel: 'Circles',
          tabBarIcon: ({ color, focused }) => <AnimatedTabIcon name="group" color={color} focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="analytics"
        options={{
          tabBarLabel: 'Insights',
          tabBarIcon: ({ color, focused }) => <AnimatedTabIcon name="bar-chart" color={color} focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          tabBarLabel: 'Profile',
          tabBarIcon: ({ color, focused }) => <AnimatedTabIcon name="person" color={color} focused={focused} />,
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  iconBox: {
    width: BOX_W,
    height: BOX_H,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  pillLayer: {
    ...StyleSheet.absoluteFill as object,
    backgroundColor: 'transparent',
  },
  slidingPill: {
    position: 'absolute',
    top: 8,
    bottom: 8,
    left: 0,
    borderRadius: 999,
    backgroundColor: 'rgba(0, 76, 34, 0.12)',
  },
  tabBar: {
    // Absolutely positioned so the bar floats over the screen instead of
    // occupying a row at the bottom. With margins alone the bar still took up
    // layout space, and the strip around the pill showed the navigator's own
    // background — reading as a full-width bar with the pill sitting on it.
    //
    // start/end rather than left/right: the library's base style sets
    // `start: 0 / end: 0`, and in React Native those are distinct properties
    // that left/right will not override.
    position: 'absolute',
    start: 26,
    end: 26,
    // `bottom` is applied in TabLayout from the device's safe-area inset.
    height: TAB_BAR_HEIGHT,
    borderRadius: 999,
    backgroundColor: 'rgba(252, 249, 244, 0.94)',
    borderTopWidth: 0,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.6)',
    paddingTop: 0,
    paddingBottom: 0,
    paddingHorizontal: 4,
    shadowColor: '#1c1917',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.15,
    shadowRadius: 20,
    elevation: 12,
    overflow: 'hidden',
  },
  // Replaces the library's top-aligned pressable. flex:1 gives every tab the
  // same width, so the four sit on an even pitch regardless of label length.
  tabPressable: {
    flex: 1,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 0,
  },
  tabLabel: {
    fontSize: 10,
    lineHeight: 13,
    marginTop: 2,
    marginBottom: 0,
    fontWeight: '600',
  },
});
