// Thin horizontal fader for a stem: hairline track, stem-colored fill, white thumb.
// Grab and slide (moves with the finger, not jumps), or tap a point to jump there.
import { useRef, useState } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';

import { studio } from '@/theme';
import { useDragValue } from './useDragValue';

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
  const { shown, dragging, handlers } = useDragValue({
    value,
    onChange,
    fromDrag: (start, g) => start + g.dx / widthRef.current,
    fromTap: (e) => e.nativeEvent.locationX / widthRef.current,
  });

  const onLayout = (e: LayoutChangeEvent) => {
    widthRef.current = e.nativeEvent.layout.width || 1;
    setWidth(widthRef.current);
  };

  const x = shown * width;
  const size = dragging ? 24 : 18;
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
      {...handlers}
      style={{ flex: 1, height: 40, justifyContent: 'center', opacity: disabled ? 0.45 : 1 }}
    >
      <View pointerEvents="none" style={{ height: 2, borderRadius: 1, backgroundColor: '#FFFFFF1F' }}>
        <View style={{ width: x, height: 2, borderRadius: 1, backgroundColor: disabled ? studio.textMuted : color }} />
      </View>
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: Math.max(0, Math.min(width - size, x - size / 2)),
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: shown > 0 && !disabled ? studio.primary : studio.vinylOff,
          borderWidth: shown > 0 && !disabled ? 0 : 1,
          borderColor: studio.outline,
        }}
      />
    </View>
  );
}
