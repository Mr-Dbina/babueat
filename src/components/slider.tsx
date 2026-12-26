import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureDetector, useCompetingGestures, usePanGesture, useTapGesture } from 'react-native-gesture-handler';
import { colors } from '@/theme';

type Props = {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (value: number) => string;
  onChange: (value: number) => void;
};

const THUMB = 30;

export function Slider({ label, value, min, max, step, format, onChange }: Props) {
  const [width, setWidth] = useState(0);
  const travel = Math.max(width - THUMB, 1);
  const shown = Math.min(Math.max(value, min), max);
  const left = ((shown - min) / (max - min)) * travel;

  const move = (next: number) => {
    const snapped = Math.min(max, Math.max(min, Math.round(next / step) * step));
    if (snapped !== value) onChange(snapped);
  };
  const toFinger = (x: number) => move(min + ((x - THUMB / 2) / travel) * (max - min));

  // Runs on the JS thread because each step changes the amount shown above. It only redraws when the step changes.
  const pan = usePanGesture({ runOnJS: true, activeOffsetX: [-6, 6], failOffsetY: [-12, 12], onUpdate: (e) => toFinger(e.x) });
  const tap = useTapGesture({ runOnJS: true, onDeactivate: (e) => !e.canceled && toFinger(e.x) });
  const gesture = useCompetingGestures(pan, tap);

  return (
    <GestureDetector gesture={gesture}>
      <View
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ text: format(value) }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => move(shown + (e.nativeEvent.actionName === 'increment' ? step : -step))}
        style={styles.area}
      >
        <View style={styles.track} />
        <View style={[styles.fill, { width: left + THUMB / 2 }]} />
        <View style={[styles.thumb, { left }]} />
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  area: { height: 48, justifyContent: 'center' },
  track: { height: 8, borderRadius: 4, backgroundColor: colors.line, borderWidth: 1, borderColor: colors.outline },
  fill: { position: 'absolute', left: 0, height: 8, borderRadius: 4, backgroundColor: colors.leaf },
  thumb: {
    position: 'absolute', width: THUMB, height: THUMB, borderRadius: THUMB / 2,
    backgroundColor: colors.white, borderWidth: 4, borderColor: colors.deep,
  },
});
