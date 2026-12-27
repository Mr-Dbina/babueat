import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';

/** Calls `reload` when the user comes back to this screen or to the app. The first load is not its job. */
export function useRefresh(reload: () => void) {
  const opened = useRef(false);
  useFocusEffect(useCallback(() => {
    if (opened.current) reload();
    opened.current = true;
  }, [reload]));

  useEffect(() => {
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') reload();
    });
    return () => listener.remove();
  }, [reload]);
}
