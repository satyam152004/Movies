import React from 'react';
import {View, Text, StyleSheet, ScrollView, Image} from 'react-native';
import {colors, typography} from '../../theme';
import {SkeletonProvider, SkeletonBone} from '../feedback/Skeletons';
import {useRetryableImage} from '../../hooks/useRetryableImage';

interface MovieCastProps {
  stars: string[];
  enrichedCast?: {name: string; character: string; profileUrl: string}[];
  enrichmentPending?: boolean;
}

const getInitials = (name: string) => {
  const cleanName = name.replace(/\([^)]*\)/g, '').trim();
  const parts = cleanName.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return parts[0] ? parts[0].slice(0, 2).toUpperCase() : '';
};

const CastAvatar: React.FC<{name: string; profileUrl?: string}> = ({
  name,
  profileUrl,
}) => {
  const validSourceUrl =
    profileUrl && profileUrl.startsWith('http') ? profileUrl : undefined;
  const {imageKey, hasValidImage, markFailed} =
    useRetryableImage(validSourceUrl);

  return (
    <View style={styles.avatarWrapper}>
      {hasValidImage ? (
        <Image
          key={imageKey}
          source={{uri: validSourceUrl}}
          style={styles.avatarImage}
          accessibilityLabel={name}
          onError={markFailed}
        />
      ) : (
        <View style={styles.fallbackAvatar}>
          <Text style={styles.fallbackText}>{getInitials(name)}</Text>
        </View>
      )}
    </View>
  );
};

export const MovieCast: React.FC<MovieCastProps> = ({
  stars,
  enrichedCast,
  enrichmentPending = false,
}) => {
  const hasEnriched = Boolean(enrichedCast && enrichedCast.length > 0);
  const rawCastList: Array<
    string | {name: string; character: string; profileUrl: string}
  > = hasEnriched ? enrichedCast! : stars || [];
  const castList = rawCastList.filter(item => {
    const name = typeof item === 'string' ? item : item?.name;
    return Boolean(name && /[\p{L}\p{N}]/u.test(name));
  });

  if (enrichmentPending && (!castList || castList.length === 0)) {
    return (
      <SkeletonProvider accessibilityLabel="Loading cast" style={styles.container}>
        <Text style={styles.sectionTitle}>Cast</Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}>
          {[1, 2, 3, 4, 5].map(i => (
            <View key={i} style={styles.castCard}>
              <SkeletonBone width={60} height={60} borderRadius={30} />
              <SkeletonBone
                width={55}
                height={10}
                borderRadius={4}
                style={styles.skeletonName}
              />
              <SkeletonBone
                width={40}
                height={8}
                borderRadius={4}
                style={styles.skeletonRole}
              />
            </View>
          ))}
        </ScrollView>
      </SkeletonProvider>
    );
  }

  if (!castList || castList.length === 0) {
    return null;
  }

  return (
    <View style={styles.container}>
      <Text style={styles.sectionTitle}>Cast</Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}>
        {castList.map((item, idx) => {
          const name = typeof item === 'string' ? item : item.name;
          const character = typeof item === 'string' ? '' : item.character;

          // Use real image if enriched profileUrl exists, otherwise use initials fallback
          const profileUrl =
            typeof item === 'string' ? undefined : item.profileUrl;

          return (
            <View key={idx} style={styles.castCard}>
              <CastAvatar name={name} profileUrl={profileUrl} />
              <Text style={styles.actorName} numberOfLines={2}>
                {name}
              </Text>
              {character ? (
                <Text style={styles.characterName} numberOfLines={1}>
                  {character}
                </Text>
              ) : null}
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginVertical: 16,
  },
  sectionTitle: {
    ...typography.tokens.sectionLabel,
    color: colors.textMuted,
    paddingHorizontal: 16,
    marginBottom: 12,
  },
  scrollContent: {
    paddingHorizontal: 16,
    gap: 12,
  },
  castCard: {
    width: 80,
    alignItems: 'center',
  },
  avatarWrapper: {
    width: 60,
    height: 60,
    borderRadius: 30,
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: colors.borderSubtle,
    backgroundColor: colors.bgSurfaceHover,
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  fallbackAvatar: {
    width: '100%',
    height: '100%',
    backgroundColor: colors.accentPrimaryBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fallbackText: {
    ...typography.tokens.cardTitle,
    color: colors.accentPrimary,
  },
  actorName: {
    ...typography.getInterFontStyle('600'),
    color: colors.textPrimary,
    fontSize: 11,
    marginTop: 6,
    textAlign: 'center',
    width: '100%',
  },
  characterName: {
    ...typography.getInterFontStyle('400'),
    fontSize: 10,
    color: colors.textMeta,
    marginTop: 1,
    textAlign: 'center',
    width: '100%',
  },
  skeletonName: {
    marginTop: 8,
  },
  skeletonRole: {
    marginTop: 4,
  },
});
