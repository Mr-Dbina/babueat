import { Nunito_500Medium, Nunito_700Bold, Nunito_900Black, useFonts } from '@expo-google-fonts/nunito';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ToastProvider } from '@/components/toast';
import { AccountProvider, useAccount } from '@/hooks/use-account';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { colors } from '@/theme';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [loaded, error] = useFonts({ Nunito_500Medium, Nunito_700Bold, Nunito_900Black });
  // A missing font is not worth a blocked app, so an error also opens it.
  const ready = loaded || !!error;

  useEffect(() => {
    if (ready) SplashScreen.hide();
  }, [ready]);

  if (!ready) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <KeyboardProvider statusBarTranslucent navigationBarTranslucent>
          <ToastProvider>
            <StatusBar style="light" />
            <AccountProvider>
              <Screens />
            </AccountProvider>
          </ToastProvider>
        </KeyboardProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

/** `/` picks its own screen. The others close when the account changes under them. */
function Screens() {
  const { screen } = useAccount();
  const reduced = useReducedMotion();
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg }, animation: reduced ? 'none' : 'default' }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="auth-callback" />
      <Stack.Protected guard={screen === 'login'}>
        <Stack.Screen name="sign-up" />
        <Stack.Screen name="reset-password" />
      </Stack.Protected>
      <Stack.Protected guard={screen === 'home'}>
        <Stack.Screen name="add-household" />
        <Stack.Screen name="setup" />
        <Stack.Screen name="new-plan" />
        <Stack.Screen name="plan" />
        <Stack.Screen name="groceries" />
        <Stack.Screen name="recipe" />
      </Stack.Protected>
    </Stack>
  );
}
