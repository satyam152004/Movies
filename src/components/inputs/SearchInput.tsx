import React, {useState} from 'react';
import {
  View,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ViewStyle,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import {colors, MIN_TOUCH_SIZE, radius, typography} from '../../theme';

interface SearchInputProps {
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  onClear?: () => void;
  onSubmit?: () => void;
  onFocus?: () => void;
  onBlur?: () => void;
  style?: ViewStyle;
}

export const SearchInput: React.FC<SearchInputProps> = ({
  value,
  onChangeText,
  placeholder = 'Search movies or shows...',
  onClear,
  onSubmit,
  onFocus,
  onBlur,
  style,
}) => {
  const [isFocused, setIsFocused] = useState(false);

  return (
    <View
      style={[
        styles.container,
        isFocused && styles.containerFocused,
        style,
      ]}>
      <Icon
        name="search-outline"
        size={18}
        color={isFocused ? colors.accentPrimary : colors.textMutedAccessible}
        style={styles.searchIcon}
      />
      <TextInput
        style={styles.input}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.textMutedAccessible}
        selectionColor={colors.accentPrimary}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        onSubmitEditing={onSubmit}
        onFocus={() => {
          setIsFocused(true);
          onFocus?.();
        }}
        onBlur={() => {
          setIsFocused(false);
          onBlur?.();
        }}
        accessibilityLabel={placeholder}
      />
      {value.length > 0 && (
        <TouchableOpacity
          onPress={onClear || (() => onChangeText(''))}
          activeOpacity={0.7}
          style={styles.clearBtn}
          accessibilityRole="button"
          accessibilityLabel="Clear search text">
          <Icon name="close-circle" size={18} color={colors.textMeta} />
        </TouchableOpacity>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bgSurface,
    borderRadius: radius.search,
    minHeight: MIN_TOUCH_SIZE,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  containerFocused: {
    borderColor: colors.accentPrimary,
  },
  searchIcon: {
    marginRight: 8,
  },
  input: {
    ...typography.getInterFontStyle('500'),
    fontSize: typography.sizes.sm,
    flex: 1,
    color: colors.textPrimary,
    height: '100%',
    padding: 0,
  },
  clearBtn: {
    minWidth: MIN_TOUCH_SIZE,
    minHeight: MIN_TOUCH_SIZE,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: -10,
  },
});
