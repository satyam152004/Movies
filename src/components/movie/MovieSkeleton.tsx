import React from 'react';
import {View, StyleSheet, ScrollView} from 'react-native';
import {colors, layout, radius, shadows, spacing} from '../../theme';
import {BackButton} from '../navigation/BackButton';
import {
  SkeletonProvider,
  SkeletonBone,
  RowCarouselSkeleton,
} from '../feedback/Skeletons';

interface MovieSkeletonProps {
  onBack?: () => void;
}

export const MovieSkeleton: React.FC<MovieSkeletonProps> = ({onBack}) => {
  const safeTop = layout.getTopSafeArea();

  return (
    <View style={styles.container}>
      <ScrollView
        style={styles.container}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}>
        <SkeletonProvider accessibilityLabel="Loading movie details">
          {/* Hero Backdrop Bone */}
          <SkeletonBone width="100%" height={380} borderRadius={0} />

          {/* Floating Poster + Title/Meta */}
          <View style={styles.content}>
            <View style={styles.heroContentRow}>
              <View style={styles.posterShadowWrap}>
                <SkeletonBone
                  width={110}
                  height={165}
                  borderRadius={radius.cardControl}
                />
              </View>
              <View style={styles.titleMetaCol}>
                <SkeletonBone width="92%" height={22} borderRadius={6} />
                <SkeletonBone width="65%" height={22} borderRadius={6} />
                <SkeletonBone width="55%" height={13} borderRadius={4} />
                <SkeletonBone width="48%" height={12} borderRadius={4} />
              </View>
            </View>

            {/* Metadata Pills Row */}
            <View style={styles.metaPillsRow}>
              <SkeletonBone width={76} height={26} borderRadius={radius.sm} />
              <SkeletonBone width={84} height={26} borderRadius={radius.sm} />
              <SkeletonBone width={56} height={26} borderRadius={radius.sm} />
              <SkeletonBone width={52} height={26} borderRadius={radius.sm} />
            </View>

            {/* Storyline Section */}
            <View style={styles.section}>
              <SkeletonBone
                width={90}
                height={18}
                borderRadius={4}
                style={styles.sectionHeading}
              />
              <SkeletonBone width="100%" height={13} borderRadius={4} />
              <SkeletonBone width="94%" height={13} borderRadius={4} />
              <SkeletonBone width="68%" height={13} borderRadius={4} />
              <SkeletonBone
                width={84}
                height={14}
                borderRadius={4}
                style={styles.readMoreBone}
              />
            </View>

            {/* Single 4-Column MovieActionButtons Row */}
            <View style={styles.actionsRow}>
              {[1, 2, 3, 4].map(idx => (
                <SkeletonBone
                  key={idx}
                  height={64}
                  borderRadius={radius.md}
                  style={styles.actionItem}
                />
              ))}
            </View>

            {/* Cast Section */}
            <View style={styles.section}>
              <SkeletonBone
                width={64}
                height={18}
                borderRadius={4}
                style={styles.sectionHeading}
              />
              <View style={styles.castRow}>
                {[1, 2, 3, 4, 5].map(idx => (
                  <View key={idx} style={styles.castCard}>
                    <SkeletonBone width={60} height={60} borderRadius={30} />
                    <SkeletonBone
                      width={54}
                      height={10}
                      borderRadius={4}
                      style={styles.castName}
                    />
                    <SkeletonBone
                      width={40}
                      height={8}
                      borderRadius={4}
                      style={styles.castRole}
                    />
                  </View>
                ))}
              </View>
            </View>

            {/* Downloads Section */}
            <View style={styles.section}>
              <SkeletonBone
                width={140}
                height={18}
                borderRadius={4}
                style={styles.sectionHeading}
              />
              <View style={styles.downloadsList}>
                <SkeletonBone width="100%" height={64} borderRadius={radius.card} />
                <SkeletonBone width="100%" height={64} borderRadius={radius.card} />
              </View>
            </View>
          </View>

          {/* Recommendations Row */}
          <RowCarouselSkeleton count={3} />
        </SkeletonProvider>
      </ScrollView>

      {/* Interactive Top Header Overlay */}
      <View style={[styles.floatingHeader, {paddingTop: safeTop}]}>
        {onBack ? (
          <BackButton onPress={onBack} color={colors.textPrimary} />
        ) : (
          <View style={styles.headerCirclePlaceholder} />
        )}
        <View style={styles.headerRight}>
          <View style={styles.headerCircleBone} />
          <View style={styles.headerCircleBone} />
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bgApp,
  },
  scrollContent: {
    paddingBottom: layout.bottomBarClearance,
  },
  floatingHeader: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 20,
  },
  headerRight: {
    flexDirection: 'row',
    gap: 8,
  },
  headerCirclePlaceholder: {
    width: 40,
    height: 40,
  },
  headerCircleBone: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.bgSurface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  content: {
    paddingHorizontal: spacing.md,
    marginTop: -80,
  },
  heroContentRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  posterShadowWrap: {
    borderRadius: radius.cardControl,
    ...shadows.lg,
  },
  titleMetaCol: {
    flex: 1,
    marginLeft: spacing.md,
    paddingBottom: 6,
    gap: 8,
  },
  metaPillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 16,
    marginBottom: 20,
  },
  section: {
    marginBottom: 24,
    gap: 8,
  },
  sectionHeading: {
    marginBottom: 4,
  },
  readMoreBone: {
    marginTop: 4,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 24,
  },
  actionItem: {
    flex: 1,
  },
  castRow: {
    flexDirection: 'row',
    gap: 12,
  },
  castCard: {
    width: 70,
    alignItems: 'center',
  },
  castName: {
    marginTop: 8,
  },
  castRole: {
    marginTop: 4,
  },
  downloadsList: {
    gap: 10,
  },
});
