import React, { useEffect, useRef, useState } from 'react';
import { Animated, Dimensions, Easing, Modal, Pressable, View } from 'react-native';

/**
 * Bottom sheet shell with a soft open and close: the dim layer fades while the
 * sheet slides up and back down. Uses the built-in Animated (native driver),
 * not Reanimated. The Modal stays mounted until the close animation ends, so
 * closing never snaps.
 */
export function SheetModal({
  visible,
  onClose,
  children,
  maxHeight = '88%',
}: {
  visible: boolean;
  onClose: () => void;
  children: React.ReactNode;
  maxHeight?: `${number}%`;
}) {
  const [mounted, setMounted] = useState(visible);
  const progress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      setMounted(true);
      Animated.timing(progress, {
        toValue: 1,
        duration: 260,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    } else {
      Animated.timing(progress, {
        toValue: 0,
        duration: 200,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) setMounted(false);
      });
    }
  }, [visible, progress]);

  const travel = Dimensions.get('window').height * 0.5;
  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [travel, 0] });

  return (
    <Modal visible={mounted} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <View className="flex-1 justify-end">
        <Animated.View
          pointerEvents="none"
          style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.35)', opacity: progress }}
        />
        <Pressable style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} onPress={onClose} accessibilityLabel="Close" />
        <Animated.View
          className="bg-background rounded-t-3xl px-6 pt-5 pb-8"
          style={{ maxHeight, transform: [{ translateY }] }}
        >
          <View className="self-center w-10 h-1 rounded-full bg-outline-variant/60 mb-4" />
          {children}
        </Animated.View>
      </View>
    </Modal>
  );
}
