// Thin horizontal fader for a stem: hairline track, stem-colored fill, white thumb. Drag or tap anywhere.
import { useLayoutEffect, useRef, useState } from 'react';
import { PanResponder, View, type LayoutChangeEvent } from 'react-native';

import { studio } from '@/theme';

export function Fader({
  value,
  color,
  disabled,
  onChange,
  accessibilityLabel,
}: {
  value: number;
  color: string;
  disabled?: boolean;
  onChange: (v: number) => void;
  accessibilityLabel: string;
}) {
  const [width, setWidth] = useState(1);
  const widthRef = useRef(1);
  const onChangeRef = useRef(onChange);
  useLayoutEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const set = (x: number) => {
    const v = Math.max(0, Math.min(1, x / widthRef.current));
    onChangeRef.current(Math.round(v * 100) / 100);
  };

  // Refs are read only inside the gesture callbacks, never during render.
  // eslint-disable-next-line react-hooks/refs
  const [pan] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => set(e.nativeEvent.locationX),
      onPanResponderMove: (e) => set(e.nativeEvent.locationX),
    }),
  );

  const onLayout = (e: LayoutChangeEvent) => {
    widthRef.current = e.nativeEvent.layout.width || 1;
    setWidth(widthRef.current);
  };

  const x = value * width;
  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(value * 100), text: `${Math.round(value * 100)}%` }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) =>
        onChange(Math.max(0, Math.min(1, value + (e.nativeEvent.actionName === 'increment' ? 0.1 : -0.1))))
      }
      onLayout={onLayout}
      {...pan.panHandlers}
      style={{ flex: 1, height: 40, justifyContent: 'center', opacity: disabled ? 0.45 : 1 }}
    >
      <View pointerEvents="none" style={{ height: 2, borderRadius: 1, backgroundColor: '#FFFFFF1F' }}>
        <View style={{ width: x, height: 2, borderRadius: 1, backgroundColor: disabled ? studio.textMuted : color }} />
      </View>
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: Math.max(0, Math.min(width - 18, x - 9)),
          width: 18,
          height: 18,
          borderRadius: 9,
          backgroundColor: value > 0 && !disabled ? studio.primary : studio.vinylOff,
          borderWidth: value > 0 && !disabled ? 0 : 1,
          borderColor: studio.outline,
        }}
      />
    </View>
  );
}
