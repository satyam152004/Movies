import React from 'react';
import {Text, TextProps, TextStyle} from 'react-native';
import {colors, typography} from '../../theme';

export type AppTextVariant =
  | 'pageTitle'
  | 'cardTitle'
  | 'button'
  | 'meta'
  | 'metaMedium'
  | 'sectionLabel'
  | 'storageStrip'
  | 'microBadge'
  | 'body';

interface AppTextProps extends TextProps {
  variant?: AppTextVariant;
  color?: string;
  tabularNums?: boolean;
}

const DEFAULT_COLORS: Record<AppTextVariant, string> = {
  pageTitle: colors.textPrimary,
  cardTitle: colors.textPrimary,
  button: colors.textPrimary,
  meta: colors.textMeta,
  metaMedium: colors.textMeta,
  sectionLabel: colors.textMutedAccessible,
  storageStrip: colors.textMeta,
  microBadge: colors.textPrimary,
  body: colors.textPrimary,
};

export const AppText: React.FC<AppTextProps> = ({
  variant = 'body',
  color,
  tabularNums,
  style,
  children,
  ...rest
}) => {
  const tokenStyle: TextStyle = typography.tokens[variant];
  const resolvedColor = color ?? DEFAULT_COLORS[variant];

  return (
    <Text
      style={[
        tokenStyle,
        {color: resolvedColor},
        tabularNums && typography.tabularNums,
        style,
      ]}
      {...rest}>
      {children}
    </Text>
  );
};
