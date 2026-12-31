import React, {useState, useEffect} from 'react';
import {
  StyleSheet,
  View,
  ScrollView,
  Text,
  TouchableOpacity,
  Alert,
  Modal,
  TextInput,
  Platform,
  StatusBar,
  KeyboardAvoidingView,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import {useProfile} from '../hooks/useProfile';
import {useLibrary} from '../hooks/useLibrary';
import {usePreferences} from '../hooks/usePreferences';
import {colors, MIN_TOUCH_SIZE, radius, spacing, typography, layout} from '../theme';
import {AppButton} from '../components/buttons/AppButton';
import {CacheStorage} from '../services/storage/cache.storage';
import {BackupService} from '../services/backup.service';
import {ScraperService} from '../services/scraper.service';

const BUILTIN_AVATARS = [
  {id: 'avatar_popcorn', emoji: '🍿'},
  {id: 'avatar_director', emoji: '🎬'},
  {id: 'avatar_camera', emoji: '🎥'},
  {id: 'avatar_theater', emoji: '🎭'},
  {id: 'avatar_superhero', emoji: '🦸'},
  {id: 'avatar_cool', emoji: '🕶️'},
];

interface ProfileScreenProps {
  onSwitchTab: (
    tabName: 'home' | 'search' | 'downloads' | 'watchlist' | 'profile',
  ) => void;
}

export const ProfileScreen: React.FC<ProfileScreenProps> = ({
  onSwitchTab: _onSwitchTab,
}) => {
  const {
    profile,
    updateProfileName,
    updateAvatarId,
    getInitials,
    refreshProfile,
  } = useProfile();
  const {counts, refreshLibrary} = useLibrary();
  const {refreshPreferences} = usePreferences();

  // Edit Profile modal state
  const [isEditModalVisible, setIsEditModalVisible] = useState(false);
  const [editName, setEditName] = useState('');
  const [selectedAvatarId, setSelectedAvatarId] = useState<string | undefined>(
    undefined,
  );
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [isDataActionPending, setIsDataActionPending] = useState(false);
  const [lastBackupStr, setLastBackupStr] = useState<string>('Never');

  // Load last backup timestamp on mount
  useEffect(() => {
    const loadBackupTime = async () => {
      try {
        const time = await CacheStorage.getTmdbCache('last_backup_time');
        if (time) {
          setLastBackupStr(
            new Date(time).toLocaleDateString() +
              ' ' +
              new Date(time).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              }),
          );
        }
      } catch (e) {}
    };
    loadBackupTime();
  }, []);

  const openEditModal = () => {
    if (profile) {
      setEditName(profile.name);
      setSelectedAvatarId(profile.avatarId);
      setIsEditModalVisible(true);
    }
  };

  const handleSaveProfile = async () => {
    if (isSavingProfile) {
      return;
    }
    const trimmed = editName.trim();
    if (!trimmed) {
      Alert.alert('Error', 'Name cannot be blank.');
      return;
    }
    if (trimmed.length > 25) {
      Alert.alert('Error', 'Name is too long.');
      return;
    }
    setIsSavingProfile(true);
    try {
      await updateProfileName(trimmed);
      await updateAvatarId(selectedAvatarId);
      setIsEditModalVisible(false);
    } catch {
      Alert.alert('Error', 'Failed to save profile.');
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleBackup = async () => {
    if (isDataActionPending) {
      return;
    }
    setIsDataActionPending(true);
    try {
      // Orchestrated Native File Export
      const success = await BackupService.runExport();
      if (!success) {
        return;
      }

      const now = Date.now();
      await CacheStorage.saveTmdbCache(
        'last_backup_time',
        now,
        365 * 24 * 60 * 60 * 1000,
      );
      setLastBackupStr(
        new Date(now).toLocaleDateString() +
          ' ' +
          new Date(now).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          }),
      );
      Alert.alert('Success', 'Backup file saved successfully!');
    } catch (e: any) {
      if (e.message && e.message.includes('cancelled')) {
        return;
      }
      Alert.alert('Backup Error', 'Failed to generate and save backup file.');
    } finally {
      setIsDataActionPending(false);
    }
  };

  const handleRestore = async () => {
    if (isDataActionPending) {
      return;
    }
    setIsDataActionPending(true);
    try {
      // Orchestrated Native File Import
      const importResult = await BackupService.runImport();
      if (!importResult) {
        return;
      }

      const {backupStr, timestamp} = importResult;
      const backupDate = timestamp
        ? new Date(timestamp).toLocaleDateString()
        : 'Unknown Date';

      Alert.alert(
        'Confirm Restore',
        `Restore backup generated on ${backupDate}?\n\nThis will overwrite your current Watchlist, History, Favorites, and Playback Preferences.`,
        [
          {text: 'Cancel', style: 'cancel'},
          {
            text: 'Restore',
            onPress: async () => {
              setIsDataActionPending(true);
              try {
                await BackupService.applyImport(backupStr);

                // Refresh all hooks reactively
                await refreshProfile();
                await refreshLibrary();
                await refreshPreferences();

                Alert.alert('Success', 'Library backup restored successfully!');
              } catch {
                Alert.alert('Error', 'Failed to apply restore.');
              } finally {
                setIsDataActionPending(false);
              }
            },
          },
        ],
      );
    } catch (e: any) {
      if (e.message && e.message.includes('cancelled')) {
        return;
      }
      Alert.alert('Restore Error', 'Failed to read or parse backup file.');
    } finally {
      setIsDataActionPending(false);
    }
  };

  const handleClearCache = () => {
    if (isDataActionPending) {
      return;
    }
    Alert.alert(
      'Clear Cache',
      'This will free up storage by clearing catalog cache and images. Your watchlist and history will NOT be deleted.',
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Clear',
          style: 'destructive',
          onPress: async () => {
            setIsDataActionPending(true);
            try {
              await CacheStorage.clearCatalogCache();
              ScraperService.getInstance().clearResolutionCache();
              Alert.alert('Success', 'Cache cleared successfully.');
            } catch {
              Alert.alert('Error', 'Failed to clear cache.');
            } finally {
              setIsDataActionPending(false);
            }
          },
        },
      ],
    );
  };

  const safeAreaTop =
    Platform.OS === 'ios' ? 44 : (StatusBar.currentHeight || 24) + 4;
  const bottomInset = layout.bottomBarClearance;

  return (
    <View style={styles.container}>
      <View
        style={[
          styles.screenHeader,
          {paddingTop: safeAreaTop, height: 56 + safeAreaTop},
        ]}>
        <View style={styles.headerContent}>
          <Text style={styles.screenTitle}>Profile</Text>
        </View>
      </View>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={[
          styles.scrollContent,
          {paddingBottom: bottomInset},
        ]}
        showsVerticalScrollIndicator={false}>
        {/* Profile Card Header */}
        <View style={styles.profileSection}>
          <View style={styles.avatarWrapper}>
            <View style={styles.avatarCircle}>
              {profile?.avatarId ? (
                <Text style={styles.avatarEmoji}>
                  {BUILTIN_AVATARS.find(a => a.id === profile.avatarId)?.emoji ||
                    '🍿'}
                </Text>
              ) : (
                <Text style={styles.avatarText}>{getInitials()}</Text>
              )}
            </View>
            <TouchableOpacity
              style={styles.avatarEditBadge}
              onPress={openEditModal}
              accessibilityRole="button"
              accessibilityLabel="Edit profile">
              <View style={styles.avatarEditBadgeVisual}>
                <Icon name="pencil" size={10} color={colors.white} />
              </View>
            </TouchableOpacity>
          </View>
          <Text style={styles.profileName}>{profile?.name || 'Satyam Patel'}</Text>
          <Text style={styles.profileEmail}>
            {profile?.name
              ? profile.name.toLowerCase().replace(/\s+/g, '.') + '@email.com'
              : 'satyam@email.com'}
          </Text>
        </View>

        {/* Stats Card */}
        <View style={styles.statsCard}>
          <View style={styles.statColumn}>
            <Text style={styles.statValue}>{counts.history}</Text>
            <Text style={styles.statLabel}>Movies</Text>
          </View>
          <View style={styles.statsDivider} />
          <View style={styles.statColumn}>
            <Text style={styles.statValue}>{counts.downloads}</Text>
            <Text style={styles.statLabel}>Downloads</Text>
          </View>
          <View style={styles.statsDivider} />
          <View style={styles.statColumn}>
            <Text style={styles.statValue}>{counts.watchlist}</Text>
            <Text style={styles.statLabel}>Watchlist</Text>
          </View>
        </View>

        {/* Menu Options */}
        <View style={styles.menuContainer}>
          <TouchableOpacity
            style={styles.menuItem}
            activeOpacity={0.8}
            onPress={openEditModal}
            accessibilityRole="button"
            accessibilityLabel="Open settings">
            <View style={styles.menuItemLeft}>
              <View style={[styles.menuIconWrapper, styles.settingsIconWrapper]}>
                <Icon name="settings" size={18} color={colors.white} />
              </View>
              <Text style={styles.menuLabel}>Settings</Text>
            </View>
            <Icon name="chevron-forward" size={16} color={colors.textSecondary} />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.menuItem}
            activeOpacity={0.8}
            onPress={() => Alert.alert('Theme', 'App theme is locked to Cinematic Dark.')}
            accessibilityRole="button"
            accessibilityLabel="Theme: Dark">
            <View style={styles.menuItemLeft}>
              <View style={[styles.menuIconWrapper, styles.themeIconWrapper]}>
                <Icon name="moon-outline" size={18} color={colors.accentPrimary} />
              </View>
              <Text style={styles.menuLabel}>Theme</Text>
            </View>
            <View style={styles.menuRightRow}>
              <Text style={styles.menuValue}>Dark</Text>
              <Icon name="chevron-forward" size={16} color={colors.textSecondary} />
            </View>
          </TouchableOpacity>

        </View>

      </ScrollView>

      {/* Settings Modal */}
      <Modal visible={isEditModalVisible} transparent animationType="slide" onRequestClose={() => setIsEditModalVisible(false)}>
        <View style={styles.modalOverlay}>
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            style={styles.modalKeyboardAvoid}>
            <View style={styles.modalContentCard}>
              <Text style={styles.modalTitle}>Profile Settings</Text>

              <ScrollView
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                style={styles.modalScroll}
                contentContainerStyle={styles.modalScrollContent}>
                <Text style={styles.modalSubTitle}>Profile Name</Text>
                <TextInput
                  style={styles.nameInput}
                  value={editName}
                  onChangeText={setEditName}
                  placeholder="Enter name"
                  placeholderTextColor={colors.textMutedAccessible}
                  selectionColor={colors.accentPrimary}
                  returnKeyType="done"
                  accessibilityLabel="Profile name"
                  maxLength={25}
                />

                <Text style={styles.modalSubTitle}>Choose Avatar</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.avatarRow}>
                  {BUILTIN_AVATARS.map(avatar => {
                    const isSelected = selectedAvatarId === avatar.id;
                    return (
                      <TouchableOpacity
                        key={avatar.id}
                        style={[
                          styles.avatarPickCircle,
                          isSelected && styles.avatarPickCircleActive,
                        ]}
                        onPress={() => setSelectedAvatarId(avatar.id)}
                        accessibilityRole="button"
                        accessibilityLabel={`Select avatar ${avatar.emoji}`}
                        accessibilityState={{selected: isSelected}}>
                        <Text style={styles.avatarPickEmoji}>{avatar.emoji}</Text>
                      </TouchableOpacity>
                    );
                  })}
                  <TouchableOpacity
                    style={[
                      styles.avatarPickCircle,
                      !selectedAvatarId && styles.avatarPickCircleActive,
                    ]}
                    onPress={() => setSelectedAvatarId(undefined)}
                    accessibilityRole="button"
                    accessibilityLabel="Use initials avatar"
                    accessibilityState={{selected: !selectedAvatarId}}>
                    <Text style={styles.avatarPickInitialsText}>Abc</Text>
                  </TouchableOpacity>
                </ScrollView>

                <Text style={styles.modalSubTitle}>Data & Backup</Text>

                <AppButton
                  title="Backup library"
                  onPress={handleBackup}
                  variant="secondary"
                  disabled={isDataActionPending || isSavingProfile}
                  style={styles.modalAppBtn}
                />

                <AppButton
                  title="Restore backup"
                  onPress={handleRestore}
                  variant="secondary"
                  disabled={isDataActionPending || isSavingProfile}
                  style={styles.modalAppBtn}
                />

                <AppButton
                  title="Clear scraper cache"
                  onPress={handleClearCache}
                  variant="danger"
                  disabled={isDataActionPending || isSavingProfile}
                  style={styles.modalAppBtn}
                />

                <Text style={styles.modalBackupDesc}>Last backup: {lastBackupStr}</Text>
              </ScrollView>

              <View style={styles.modalBtnRow}>
                <AppButton
                  title="Cancel"
                  onPress={() => setIsEditModalVisible(false)}
                  variant="secondary"
                  disabled={isSavingProfile}
                  style={styles.modalFooterBtn}
                />
                <AppButton
                  title="Save"
                  onPress={handleSaveProfile}
                  variant="primary"
                  loading={isSavingProfile}
                  disabled={isSavingProfile}
                  style={styles.modalFooterBtn}
                />
              </View>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  screenHeader: {
    backgroundColor: colors.background,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    justifyContent: 'center',
  },
  headerContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    width: '100%',
  },
  screenTitle: {
    ...typography.tokens.pageTitle,
    color: colors.textPrimary,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingVertical: spacing.lg,
    gap: 20,
  },
  profileSection: {
    alignItems: 'center',
    marginTop: 10,
    gap: 8,
  },
  avatarWrapper: {
    position: 'relative',
  },
  avatarCircle: {
    width: 90,
    height: 90,
    borderRadius: 45,
    backgroundColor: colors.elevated,
    borderWidth: 2,
    borderColor: colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarText: {
    ...typography.getInterFontStyle('700'),
    color: colors.textPrimary,
    fontSize: 32,
  },
  avatarEmoji: {
    fontSize: 42,
  },
  avatarEditBadge: {
    position: 'absolute',
    bottom: -8,
    right: -8,
    minWidth: MIN_TOUCH_SIZE,
    minHeight: MIN_TOUCH_SIZE,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarEditBadgeVisual: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.accentPrimary,
    borderWidth: 1.5,
    borderColor: colors.bgApp,
    justifyContent: 'center',
    alignItems: 'center',
  },
  profileName: {
    ...typography.tokens.pageTitle,
    color: colors.textPrimary,
    marginTop: spacing.xs,
    textAlign: 'center',
  },
  profileEmail: {
    ...typography.tokens.metaMedium,
    color: colors.textMeta,
    textAlign: 'center',
  },
  statsCard: {
    flexDirection: 'row',
    backgroundColor: colors.bgSurface,
    borderRadius: radius.large,
    paddingVertical: 18,
    marginHorizontal: 20,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    justifyContent: 'space-around',
    alignItems: 'center',
  },
  statColumn: {
    alignItems: 'center',
    flex: 1,
  },
  statValue: {
    ...typography.tokens.h2,
    color: colors.textPrimary,
    marginBottom: 4,
  },
  statLabel: {
    ...typography.tokens.storageStrip,
    color: colors.textMutedAccessible,
  },
  statsDivider: {
    width: 1,
    backgroundColor: colors.border,
    height: '60%',
  },
  menuContainer: {
    gap: spacing.compact,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: MIN_TOUCH_SIZE,
    backgroundColor: colors.surface,
    borderRadius: 16,
    paddingVertical: 14,
    paddingHorizontal: spacing.md,
    marginHorizontal: 20,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  menuItemLeft: {
    flex: 1,
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.compact,
  },
  menuIconWrapper: {
    width: 32,
    height: 32,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  settingsIconWrapper: {
    backgroundColor: colors.primary,
  },
  themeIconWrapper: {
    backgroundColor: colors.bgSurfaceHover,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  menuLabel: {
    ...typography.tokens.cardTitle,
    color: colors.textPrimary,
    flexShrink: 1,
  },
  menuRightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  menuValue: {
    ...typography.tokens.metaMedium,
    color: colors.textMeta,
  },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.statusErrorBg,
    borderWidth: 1,
    borderColor: colors.statusErrorBorder,
    borderRadius: radius.large,
    paddingVertical: 14,
    marginHorizontal: 20,
    marginTop: 10,
    gap: 8,
  },
  logoutBtnText: {
    ...typography.tokens.button,
    color: colors.statusErrorText,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.lg,
  },
  modalKeyboardAvoid: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalContentCard: {
    width: '100%',
    maxHeight: '85%',
    backgroundColor: colors.bgSurface,
    borderRadius: radius.card,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: 12,
  },
  modalScroll: {
    flexGrow: 0,
  },
  modalScrollContent: {
    paddingBottom: 8,
  },
  modalTitle: {
    ...typography.tokens.pageTitle,
    color: colors.textPrimary,
    marginBottom: 4,
  },
  nameInput: {
    ...typography.getInterFontStyle('500'),
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: radius.sm,
    padding: spacing.sm,
    color: colors.textPrimary,
    backgroundColor: colors.bgSurfaceHover,
    fontSize: typography.sizes.sm,
    minHeight: MIN_TOUCH_SIZE,
  },
  modalSubTitle: {
    ...typography.tokens.sectionLabel,
    color: colors.textMutedAccessible,
    marginTop: spacing.compact,
    marginBottom: 6,
  },
  avatarRow: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.xxs,
  },
  avatarPickCircle: {
    minWidth: MIN_TOUCH_SIZE,
    minHeight: MIN_TOUCH_SIZE,
    borderRadius: MIN_TOUCH_SIZE / 2,
    backgroundColor: colors.bgSurfaceHover,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: colors.borderSubtle,
  },
  avatarPickCircleActive: {
    borderColor: colors.accentPrimary,
    backgroundColor: colors.accentPrimaryBg,
  },
  avatarPickEmoji: {
    fontSize: 20,
  },
  avatarPickInitialsText: {
    ...typography.tokens.metaMedium,
    color: colors.textPrimary,
  },
  modalAppBtn: {
    marginBottom: 10,
    width: '100%',
  },
  modalBackupDesc: {
    ...typography.tokens.storageStrip,
    color: colors.textMutedAccessible,
    textAlign: 'center',
    marginTop: 4,
  },
  modalBtnRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 12,
    marginTop: 8,
  },
  modalFooterBtn: {
    flex: 1,
    minWidth: 0,
  },
});
