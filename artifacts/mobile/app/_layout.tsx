import {useEffect} from 'react';
import {QueryClient, QueryClientProvider} from '@tanstack/react-query';
import {GestureHandlerRootView} from 'react-native-gesture-handler';
import {KeyboardProvider} from 'react-native-keyboard-controller';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import {ErrorBoundary} from '@/components/ErrorBoundary';
import {ThemeProvider, useTheme} from '@/contexts/ThemeContext';
import {AuthProvider} from '@/contexts/AuthContext';
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  useFonts,
} from '@expo-google-fonts/inter';
import {Stack} from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';

void SplashScreen.preventAutoHideAsync().catch(error => {
  console.warn('Could not prevent the splash screen from auto-hiding.', error);
});

const queryClient = new QueryClient();

function RootLayoutNav() {
  const {theme} = useTheme();
  return (
    <Stack
      screenOptions={{
        headerBackTitle: 'Back',
        headerStyle: {backgroundColor: theme.colors.chrome},
        headerTintColor: theme.colors.chromeText,
        headerTitleStyle: {fontFamily: 'Inter_700Bold', fontSize: 17},
      }}
    >
      <Stack.Screen name="(tabs)" options={{headerShown: false}} />
      <Stack.Screen name="cases" options={{title: 'Case lookup & ledger'}} />
      <Stack.Screen
        name="reference"
        options={{title: 'Program rules & exemptions'}}
      />
      <Stack.Screen
        name="account"
        options={{title: 'Staff account & password'}}
      />
      <Stack.Screen
        name="admin-users"
        options={{title: 'Admin: Staff accounts'}}
      />
      <Stack.Screen
        name="admin-partners"
        options={{title: 'Admin: Partners & keys'}}
      />
      <Stack.Screen
        name="admin-audit"
        options={{title: 'Admin: Audit & checkpoints'}}
      />
    </Stack>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  });

  useEffect(() => {
    if (fontsLoaded || fontError) {
      void SplashScreen.hideAsync().catch(error => {
        console.warn('Could not hide the splash screen.', error);
      });
    }
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) return null;

  return (
    <SafeAreaProvider>
      <ErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <ThemeProvider>
            <AuthProvider>
              <GestureHandlerRootView style={{flex: 1}}>
                <KeyboardProvider>
                  <RootLayoutNav />
                </KeyboardProvider>
              </GestureHandlerRootView>
            </AuthProvider>
          </ThemeProvider>
        </QueryClientProvider>
      </ErrorBoundary>
    </SafeAreaProvider>
  );
}
