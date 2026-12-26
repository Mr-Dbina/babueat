import { useSyncExternalStore } from 'react';
import { AccessibilityInfo } from 'react-native';

// Reanimated's own hook reads the setting once at launch. This one follows it while the app is open.
let reduced = false;
const listeners = new Set<() => void>();
const update = (value: boolean) => {
  reduced = value;
  listeners.forEach((notify) => notify());
};
AccessibilityInfo.isReduceMotionEnabled().then(update);
AccessibilityInfo.addEventListener('reduceMotionChanged', update);

const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
  };
};

export const useReducedMotion = () => useSyncExternalStore(subscribe, () => reduced);
