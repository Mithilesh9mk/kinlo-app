import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';

/**
 * Typed handle on modules/kinlo-widget, the Android module that hands the
 * budget numbers to the home-screen widget. It exists only in builds that
 * include the module, so every call here is a quiet no-op on Expo Go, on an
 * old APK and on iOS.
 */
interface KinloWidgetModule {
  /** Stores the JSON (null removes it) and asks every placed widget to redraw. */
  setBudget(json: string | null): void;
}

function nativeModule(): KinloWidgetModule | null {
  if (Platform.OS !== 'android') return null;
  try {
    return requireOptionalNativeModule<KinloWidgetModule>('KinloWidget');
  } catch {
    return null;
  }
}

/** Never throws. */
export function setWidgetBudget(json: string | null): void {
  try {
    nativeModule()?.setBudget(json);
  } catch {
    // The widget is a convenience; the app never depends on it.
  }
}
