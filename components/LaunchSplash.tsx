import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import * as SplashScreen from 'expo-splash-screen';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

const SPLASH_ICON = require('../assets/splash-icon.png');
const ICON_SIZE = 96;
const BACKGROUND = '#fcf9f4';

/** If the icon's onLoad never fires, hide the native splash anyway rather than strand it. */
const NATIVE_HIDE_FALLBACK_MS = 400;

/** "Emphasized decelerate": fast start, long soft landing. */
const SETTLE = Easing.bezier(0.2, 0, 0, 1);

/**
 * App-open handoff. A JS copy of the native splash sits over the app; once it has drawn, the native
 * splash is hidden underneath it (no visible change). When `ready`, the mark gives a short inhale,
 * then swells and fades while the cream curtain lifts and the app settles up into place (~520ms).
 * Runs on every RootLayout mount, so cold starts and activity re-creations open the same way.
 */
export function LaunchSplash({ ready, children }: { ready: boolean; children: ReactNode }) {
  const reducedMotion = useReducedMotion();
  const [nativeHidden, setNativeHidden] = useState(false);
  const [done, setDone] = useState(false);
  const started = useRef(false);
  const exiting = ready && nativeHidden;

  const curtainOpacity = useSharedValue(1);
  const iconScale = useSharedValue(1);
  const iconOpacity = useSharedValue(1);
  const contentOffset = useSharedValue(reducedMotion ? 0 : 14);
  const contentScale = useSharedValue(reducedMotion ? 1 : 0.985);

  const hideNative = () => {
    setNativeHidden(true);
    SplashScreen.hideAsync().catch(() => {
      // No-op: only fails if the splash screen was already hidden.
    });
  };

  useEffect(() => {
    const timer = setTimeout(hideNative, NATIVE_HIDE_FALLBACK_MS);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!exiting || started.current) return;
    started.current = true;
    const finish = () => setDone(true);

    if (reducedMotion) {
      curtainOpacity.value = withTiming(0, { duration: 200 }, (finished) => {
        if (finished) runOnJS(finish)();
      });
      return;
    }

    iconScale.value = withSequence(
      withTiming(0.92, { duration: 140, easing: Easing.out(Easing.quad) }),
      withTiming(1.12, { duration: 280, easing: SETTLE }),
    );
    iconOpacity.value = withDelay(140, withTiming(0, { duration: 240, easing: Easing.out(Easing.quad) }));
    curtainOpacity.value = withDelay(
      200,
      withTiming(0, { duration: 320, easing: Easing.out(Easing.cubic) }, (finished) => {
        if (finished) runOnJS(finish)();
      }),
    );
    contentOffset.value = withDelay(160, withTiming(0, { duration: 460, easing: SETTLE }));
    contentScale.value = withDelay(160, withTiming(1, { duration: 460, easing: SETTLE }));
    // Shared values are stable refs; the ref guard makes this a one-shot.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exiting, reducedMotion]);

  const contentStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: contentOffset.value }, { scale: contentScale.value }],
  }));
  const curtainStyle = useAnimatedStyle(() => ({ opacity: curtainOpacity.value }));
  const iconStyle = useAnimatedStyle(() => ({
    opacity: iconOpacity.value,
    transform: [{ scale: iconScale.value }],
  }));

  return (
    <View style={styles.root}>
      {/* Once settled, drop the animated transform so nothing downstream sits in a scaled layer. */}
      <Animated.View style={[styles.root, done ? null : contentStyle]}>{children}</Animated.View>
      {done ? null : (
        <Animated.View
          style={[StyleSheet.absoluteFill, styles.curtain, curtainStyle]}
          // Blocks stray taps while the mark is up; lets them through once it starts lifting.
          pointerEvents={exiting ? 'none' : 'auto'}
          accessible={false}
          importantForAccessibility="no-hide-descendants">
          <Animated.View style={iconStyle}>
            <Image source={SPLASH_ICON} style={styles.icon} onLoad={hideNative} fadeDuration={0} />
          </Animated.View>
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: BACKGROUND,
  },
  curtain: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: BACKGROUND,
  },
  icon: {
    width: ICON_SIZE,
    height: ICON_SIZE,
  },
});
