import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import {useTheme} from '@/contexts/ThemeContext';

export interface FilterChipOption<T extends string = string> {
  id: T;
  label: string;
  count?: number;
}

interface FilterChipsProps<T extends string> {
  options: FilterChipOption<T>[];
  selected: T;
  onSelect: (id: T) => void;
  accessibilityLabel?: string;
}

export function FilterChips<T extends string>({
  options,
  selected,
  onSelect,
  accessibilityLabel = 'Filter options',
}: FilterChipsProps<T>) {
  const {theme} = useTheme();

  const handlePress = (id: T) => {
    if (Platform.OS !== 'web') {
      Haptics.selectionAsync().catch(() => {});
    }
    onSelect(id);
  };

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      contentContainerStyle={styles.container}
    >
      {options.map(opt => {
        const active = selected === opt.id;
        const countLabel =
          typeof opt.count === 'number' ? `, ${opt.count} items` : '';
        return (
          <Pressable
            key={opt.id}
            testID={`filter-chip-${opt.id}`}
            onPress={() => handlePress(opt.id)}
            accessibilityRole="tab"
            accessibilityLabel={`${opt.label}${countLabel}`}
            accessibilityState={{selected: active}}
            style={({pressed}) => [
              styles.chip,
              {
                backgroundColor: active
                  ? theme.colors.accent
                  : theme.colors.surface,
                borderColor: active ? theme.colors.accent : theme.colors.line,
                borderRadius: theme.radii.button,
                opacity: pressed ? 0.85 : 1,
              },
            ]}
          >
            <Text
              style={[
                styles.chipText,
                {color: active ? theme.colors.accentInk : theme.colors.ink},
              ]}
            >
              {opt.label}
            </Text>
            {typeof opt.count === 'number' ? (
              <View
                style={[
                  styles.countBadge,
                  {
                    backgroundColor: active
                      ? 'rgba(255,255,255,0.22)'
                      : theme.colors.bg,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.countText,
                    {
                      color: active
                        ? theme.colors.accentInk
                        : theme.colors.muted,
                    },
                  ]}
                >
                  {opt.count}
                </Text>
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 2,
  },
  chip: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderWidth: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  chipText: {
    fontSize: 13,
    fontFamily: 'Inter_700Bold',
  },
  countBadge: {
    minWidth: 22,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 99,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countText: {
    fontSize: 11,
    fontFamily: 'Inter_700Bold',
  },
});
