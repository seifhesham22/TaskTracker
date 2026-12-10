import type { ReactNode } from 'react';
import { StyleSheet, Text, View, type AccessibilityRole } from 'react-native';

import { colors, radius } from '../../theme/tokens';
import { Button, Skeleton } from '../ui';

/** Buttons in the US-6 designs are 48 high. */
export const BUTTON_HEIGHT = 48;

/** The grey box of the designs: “Loading your projects…”, “Project opened”, the empty list. */
export function StatusNote({
  children,
  announce,
  role,
  testID,
}: {
  children: string;
  /** Read out by screen readers when it appears or changes. */
  announce?: boolean;
  role?: AccessibilityRole;
  testID?: string;
}) {
  return (
    <View
      style={styles.note}
      accessibilityRole={role}
      accessibilityLiveRegion={announce ? 'polite' : undefined}
      accessible
      accessibilityLabel={children}
      testID={testID}
    >
      <Text style={styles.noteText}>{children}</Text>
    </View>
  );
}

/** The red-bordered box of the designs: “Couldn’t load your projects…”, “Couldn’t refresh…”. */
export function AlertNote({ children, testID }: { children: string; testID?: string }) {
  return (
    <View style={styles.alert} accessibilityRole="alert" accessibilityLiveRegion="assertive" testID={testID}>
      <Text style={styles.alertText}>{children}</Text>
    </View>
  );
}

/** A card: a title, one muted line, and its one action. */
export function ItemCard({
  title,
  detail,
  extra,
  action,
  testID,
}: {
  title: string;
  detail: string;
  extra?: string | null;
  action: ReactNode;
  testID?: string;
}) {
  return (
    <View style={styles.card} testID={testID}>
      <Text style={styles.cardTitle} accessibilityRole="header">
        {title}
      </Text>
      <Text style={styles.cardDetail}>{detail}</Text>
      {extra ? <Text style={styles.cardDetail}>{extra}</Text> : null}
      <View style={styles.cardAction}>{action}</View>
    </View>
  );
}

/** The card's button, full width. */
export function CardButton({
  label,
  accessibilityLabel,
  onPress,
  disabled,
  testID,
}: {
  label: string;
  accessibilityLabel?: string;
  onPress: () => void;
  disabled?: boolean;
  testID?: string;
}) {
  return (
    <Button
      label={label}
      variant="outline"
      size="lg"
      block
      style={styles.button}
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      disabled={disabled}
      testID={testID}
    />
  );
}

/** Grey card shapes under “Loading your projects…”: nothing of any project before the answer. */
export function ProjectCardSkeletons() {
  return (
    <View style={styles.skeletons} testID="projects-skeleton" importantForAccessibility="no-hide-descendants">
      <Skeleton width="100%" height={64} borderRadius={radius.lg} />
      <Skeleton width="100%" height={64} borderRadius={radius.lg} />
    </View>
  );
}

const styles = StyleSheet.create({
  note: {
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.muted,
  },
  noteText: { fontSize: 14, lineHeight: 20, color: colors.foreground },
  alert: {
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.destructiveBorder,
    backgroundColor: colors.alertBackground,
  },
  alertText: { fontSize: 14, lineHeight: 20, color: colors.destructive },
  card: {
    padding: 12,
    gap: 2,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  cardTitle: { fontSize: 16, lineHeight: 24, fontWeight: '600', color: colors.foreground },
  cardDetail: { fontSize: 12, lineHeight: 16, color: colors.mutedForeground },
  cardAction: { marginTop: 10 },
  button: { height: BUTTON_HEIGHT },
  skeletons: { gap: 12 },
});
