import {Platform, StyleSheet, useColorScheme, View} from 'react-native';
import {useColors} from '@/hooks/useColors';
import {Feather} from '@expo/vector-icons';
import {BlurView} from 'expo-blur';
import {isLiquidGlassAvailable} from 'expo-glass-effect';
import {Tabs} from 'expo-router';
import {NativeTabs} from 'expo-router/native-tabs';
import {SymbolView} from 'expo-symbols';

function NativeTabLayout() {
  return (
    <NativeTabs>
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Icon
          sf={{default: 'checkmark.shield', selected: 'checkmark.shield.fill'}}
        />
        <NativeTabs.Trigger.Label>Status</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="notices">
        <NativeTabs.Trigger.Icon
          sf={{default: 'doc.text', selected: 'doc.text.fill'}}
        />
        <NativeTabs.Trigger.Label>Notices</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="sharing">
        <NativeTabs.Trigger.Icon
          sf={{default: 'person.2', selected: 'person.2.fill'}}
        />
        <NativeTabs.Trigger.Label>Sharing</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="partner">
        <NativeTabs.Trigger.Icon
          sf={{default: 'building.2', selected: 'building.2.fill'}}
        />
        <NativeTabs.Trigger.Label>Partner</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="staff">
        <NativeTabs.Trigger.Icon
          sf={{default: 'tray.full', selected: 'tray.full.fill'}}
        />
        <NativeTabs.Trigger.Label>Staff</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="theme">
        <NativeTabs.Trigger.Icon
          sf={{default: 'paintbrush', selected: 'paintbrush.fill'}}
        />
        <NativeTabs.Trigger.Label>Design</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}

function ClassicTabLayout() {
  const colors = useColors();
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';
  const isIOS = Platform.OS === 'ios';
  const isWeb = Platform.OS === 'web';

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.mutedForeground,
        headerShown: false,
        tabBarLabelStyle: {
          fontFamily: 'Inter_600SemiBold',
          fontSize: 11,
        },
        tabBarStyle: {
          position: 'absolute',
          backgroundColor: isIOS ? 'transparent' : colors.card,
          borderTopWidth: 1,
          borderTopColor: colors.border,
          elevation: 0,
          ...(isWeb ? {height: 84} : {}),
        },
        tabBarBackground: () =>
          isIOS ? (
            <BlurView
              intensity={100}
              tint={isDark ? 'dark' : 'light'}
              style={StyleSheet.absoluteFill}
            />
          ) : (
            <View
              style={[StyleSheet.absoluteFill, {backgroundColor: colors.card}]}
            />
          ),
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Status',
          tabBarIcon: ({color, focused}) =>
            isIOS ? (
              <SymbolView name="checkmark.shield" tintColor={color} size={22} />
            ) : (
              <Feather
                name="shield"
                size={20}
                color={focused ? colors.primary : colors.mutedForeground}
              />
            ),
        }}
      />
      <Tabs.Screen
        name="notices"
        options={{
          title: 'Notices',
          tabBarIcon: ({color, focused}) =>
            isIOS ? (
              <SymbolView name="doc.text" tintColor={color} size={22} />
            ) : (
              <Feather
                name="file-text"
                size={20}
                color={focused ? colors.primary : colors.mutedForeground}
              />
            ),
        }}
      />
      <Tabs.Screen
        name="sharing"
        options={{
          title: 'Sharing',
          tabBarIcon: ({color, focused}) =>
            isIOS ? (
              <SymbolView name="person.2" tintColor={color} size={22} />
            ) : (
              <Feather
                name="users"
                size={20}
                color={focused ? colors.primary : colors.mutedForeground}
              />
            ),
        }}
      />
      <Tabs.Screen
        name="partner"
        options={{
          title: 'Partner',
          tabBarIcon: ({color, focused}) =>
            isIOS ? (
              <SymbolView name="building.2" tintColor={color} size={22} />
            ) : (
              <Feather
                name="briefcase"
                size={20}
                color={focused ? colors.primary : colors.mutedForeground}
              />
            ),
        }}
      />
      <Tabs.Screen
        name="staff"
        options={{
          title: 'Staff',
          tabBarIcon: ({color, focused}) =>
            isIOS ? (
              <SymbolView name="tray.full" tintColor={color} size={22} />
            ) : (
              <Feather
                name="inbox"
                size={20}
                color={focused ? colors.primary : colors.mutedForeground}
              />
            ),
        }}
      />
      <Tabs.Screen
        name="theme"
        options={{
          title: 'Design',
          tabBarIcon: ({color, focused}) =>
            isIOS ? (
              <SymbolView name="paintbrush" tintColor={color} size={22} />
            ) : (
              <Feather
                name="sliders"
                size={20}
                color={focused ? colors.primary : colors.mutedForeground}
              />
            ),
        }}
      />
    </Tabs>
  );
}

export default function TabLayout() {
  if (isLiquidGlassAvailable()) {
    return <NativeTabLayout />;
  }
  return <ClassicTabLayout />;
}
