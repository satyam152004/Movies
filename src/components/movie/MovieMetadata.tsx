import React from 'react';
import {View, Text, StyleSheet} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import {MovieDetail} from '../../data/models';
import {colors, typography} from '../../theme';
import {formatDisplayDate} from '../../utils/formatDisplayTitle';

interface MovieMetadataProps {
  movie: MovieDetail;
}

export const MovieMetadata: React.FC<MovieMetadataProps> = ({movie}) => {
  const is4K =
    movie.quality?.toLowerCase().includes('2160p') ||
    movie.quality?.toLowerCase().includes('4k');
  const isHDR = movie.quality?.toLowerCase().includes('hdr');
  const is1080p = movie.quality?.toLowerCase().includes('1080p');
  const isHEVC =
    movie.quality?.toLowerCase().includes('hevc') ||
    movie.quality?.toLowerCase().includes('x265');
  const isDual =
    movie.language?.toLowerCase().includes('dual') ||
    movie.language?.toLowerCase().includes('multi');

  return (
    <View style={styles.container}>
      {/* Prime row of highlights */}
      <View style={styles.badgeRow}>
        {is4K && (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>4K UHD</Text>
          </View>
        )}

        {isHDR && (
          <View style={[styles.badge, styles.hdrBadge]}>
            <Text style={styles.hdrText}>HDR</Text>
          </View>
        )}

        {is1080p && !is4K && (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>1080p FHD</Text>
          </View>
        )}

        {isHEVC && (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>10-bit HEVC</Text>
          </View>
        )}

        {isDual && (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>Dual Audio</Text>
          </View>
        )}

        {movie.date && (
          <View style={[styles.badge, styles.yearBadge]}>
            <Text style={styles.badgeText}>{formatDisplayDate(movie.date)}</Text>
          </View>
        )}

        {movie.runtime ? (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>
              {movie.runtime > 60
                ? `${Math.floor(movie.runtime / 60)}h ${movie.runtime % 60}m`
                : `${movie.runtime} min`}
            </Text>
          </View>
        ) : null}

        {movie.certification ? (
          <View style={[styles.badge, styles.certBadge]}>
            <Text style={styles.certText}>{movie.certification}</Text>
          </View>
        ) : null}

        {movie.country ? (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{movie.country.toUpperCase()}</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginVertical: 8,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  badge: {
    backgroundColor: colors.bgSurfaceHover,
    borderRadius: 6,
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  badgeText: {
    ...typography.tokens.microBadge,
    color: colors.textMeta,
  },

  hdrBadge: {
    backgroundColor: colors.accentPrimaryBg,
    borderColor: colors.accentPrimaryBorder,
  },
  hdrText: {
    ...typography.tokens.microBadge,
    color: colors.accentPrimary,
  },
  yearBadge: {
    backgroundColor: colors.bgSurfaceHover,
  },
  certBadge: {
    backgroundColor: colors.bgSurfaceHover,
    borderColor: colors.borderSubtle,
  },
  certText: {
    ...typography.tokens.microBadge,
    color: colors.textPrimary,
  },
});
