import React from 'react';
import {View, Text, StyleSheet} from 'react-native';
import {movieStyles} from './styles';
import {colors, typography} from '../../theme';

interface CrewMember {
  name: string;
  job: string;
}

interface MovieCrewProps {
  crew?: CrewMember[];
  fallbackDirector?: string;
}

export const MovieCrew: React.FC<MovieCrewProps> = ({
  crew,
  fallbackDirector,
}) => {
  // Merge duplicate people who hold multiple roles (e.g. Director + Producer)
  const displayCrew = React.useMemo(() => {
    const rawCrew =
      crew && crew.length > 0
        ? crew
        : fallbackDirector
          ? [{name: fallbackDirector, job: 'Director'}]
          : [];
    const byName = new Map<string, {name: string; jobs: string[]}>();
    for (const member of rawCrew) {
      const cleanName = member.name?.trim();
      if (!cleanName) {
        continue;
      }
      const key = cleanName.toLowerCase();
      const formattedJob =
        member.job.charAt(0).toUpperCase() + member.job.slice(1).toLowerCase();
      const existing = byName.get(key);
      if (existing) {
        if (!existing.jobs.includes(formattedJob)) {
          existing.jobs.push(formattedJob);
        }
      } else {
        byName.set(key, {name: cleanName, jobs: [formattedJob]});
      }
    }
    return Array.from(byName.values()).map(entry => ({
      name: entry.name,
      job: entry.jobs.join(', '),
    }));
  }, [crew, fallbackDirector]);

  if (displayCrew.length === 0) {
    return null;
  }

  return (
    <View style={styles.container}>
      <Text style={movieStyles.sectionTitle}>Crew</Text>
      <View style={styles.content}>
        {displayCrew.map(member => (
          <View key={member.name} style={styles.crewItem}>
            <Text style={styles.crewJob}>{member.job}</Text>
            <Text style={styles.crewName} numberOfLines={1}>
              {member.name}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginVertical: 12,
    paddingHorizontal: 16,
  },
  content: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 20,
    marginTop: 8,
  },
  crewItem: {
    minWidth: 110,
    gap: 2,
  },
  crewJob: {
    ...typography.tokens.sectionLabel,
    color: colors.textMutedAccessible,
  },
  crewName: {
    ...typography.tokens.cardTitle,
    color: colors.textPrimary,
  },
});
