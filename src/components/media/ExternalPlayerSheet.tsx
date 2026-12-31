import React, {useEffect, useState} from 'react';
import {
  ActivityIndicator,
  Linking,
  Modal,
  NativeModules,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import {colors, MIN_TOUCH_SIZE, radius} from '../../theme';

const {DownloadModule} = NativeModules;

export interface ExternalVideoPlayer {
  packageName: string;
  appName: string;
}

interface ExternalPlayerSheetProps {
  visible: boolean;
  fileName: string | null;
  movieTitle?: string;
  onClose: () => void;
}

export const ExternalPlayerSheet: React.FC<ExternalPlayerSheetProps> = ({
  visible,
  fileName,
  movieTitle,
  onClose,
}) => {
  const [players, setPlayers] = useState<ExternalVideoPlayer[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!visible || !fileName) {
      return;
    }
    let active = true;
    setErrorMsg(null);

    if (Platform.OS !== 'android' || !DownloadModule?.getExternalVideoPlayers) {
      setPlayers([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    DownloadModule.getExternalVideoPlayers(fileName)
      .then((result: ExternalVideoPlayer[]) => {
        if (active) {
          setPlayers(Array.isArray(result) ? result : []);
          setLoading(false);
        }
      })
      .catch(() => {
        if (active) {
          setPlayers([]);
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [visible, fileName]);

  const handleOpenWith = async (packageName: string | null) => {
    if (!fileName) {
      return;
    }
    try {
      setErrorMsg(null);
      if (Platform.OS === 'android' && DownloadModule?.openWithPackage) {
        await DownloadModule.openWithPackage(fileName, packageName);
        onClose();
        return;
      }
      const uri = `file:///storage/emulated/0/Download/CineApp/${fileName}`;
      await Linking.openURL(uri);
      onClose();
    } catch {
      setErrorMsg('Unable to open this video in the selected app.');
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}>
      <TouchableWithoutFeedback onPress={onClose}>
        <View style={styles.backdrop}>
          <TouchableWithoutFeedback>
            <View style={styles.sheet}>
              <View style={styles.header}>
                <View style={styles.headerTextWrap}>
                  <Text style={styles.title}>Open with Other Apps</Text>
                  {movieTitle ? (
                    <Text style={styles.subtitle} numberOfLines={1}>
                      {movieTitle}
                    </Text>
                  ) : null}
                </View>
                <TouchableOpacity
                  onPress={onClose}
                  style={styles.closeBtn}
                  accessibilityRole="button"
                  accessibilityLabel="Close">
                  <Icon name="close" size={20} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>

              {errorMsg ? (
                <View style={styles.errorBanner}>
                  <Icon
                    name="alert-circle-outline"
                    size={16}
                    color={colors.statusErrorText}
                  />
                  <Text style={styles.errorText}>{errorMsg}</Text>
                </View>
              ) : null}

              {loading ? (
                <View style={styles.loadingBox}>
                  <ActivityIndicator size="small" color={colors.accentPrimary} />
                  <Text style={styles.loadingText}>
                    Finding installed video players…
                  </Text>
                </View>
              ) : (
                <ScrollView
                  style={styles.list}
                  contentContainerStyle={styles.listContent}
                  showsVerticalScrollIndicator={false}>
                  {players.length === 0 ? (
                    <View style={styles.emptyBox}>
                      <Icon
                        name="apps-outline"
                        size={28}
                        color={colors.textMuted}
                      />
                      <Text style={styles.emptyText}>
                        No dedicated external video players detected. Use the
                        system picker below to choose an app.
                      </Text>
                    </View>
                  ) : (
                    players.map(app => (
                      <TouchableOpacity
                        key={app.packageName}
                        activeOpacity={0.8}
                        style={styles.appRow}
                        onPress={() => handleOpenWith(app.packageName)}>
                        <View style={styles.appIconBox}>
                          <Icon
                            name="play-circle-outline"
                            size={22}
                            color={colors.accentPrimary}
                          />
                        </View>
                        <View style={styles.appInfo}>
                          <Text style={styles.appName} numberOfLines={2}>
                            {app.appName}
                          </Text>
                          <Text style={styles.appSub}>External video player</Text>
                        </View>
                        <Icon
                          name="chevron-forward"
                          size={18}
                          color={colors.textMuted}
                        />
                      </TouchableOpacity>
                    ))
                  )}

                  <TouchableOpacity
                    activeOpacity={0.8}
                    style={styles.systemPickerRow}
                    onPress={() => handleOpenWith(null)}>
                    <View style={styles.appIconBox}>
                      <Icon
                        name="open-outline"
                        size={20}
                        color={colors.textPrimary}
                      />
                    </View>
                    <View style={styles.appInfo}>
                      <Text style={styles.appName}>System App Picker</Text>
                      <Text style={styles.appSub}>
                        Browse all compatible apps on device
                      </Text>
                    </View>
                    <Icon
                      name="chevron-forward"
                      size={18}
                      color={colors.textMuted}
                    />
                  </TouchableOpacity>
                </ScrollView>
              )}
            </View>
          </TouchableWithoutFeedback>
        </View>
      </TouchableWithoutFeedback>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.bgSurface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    borderColor: colors.borderSubtle,
    paddingTop: 18,
    paddingBottom: Platform.OS === 'ios' ? 32 : 24,
    paddingHorizontal: 16,
    maxHeight: '65%',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  headerTextWrap: {
    flex: 1,
    marginRight: 12,
  },
  title: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  subtitle: {
    fontSize: 12,
    color: colors.textMeta,
    marginTop: 2,
  },
  closeBtn: {
    minWidth: MIN_TOUCH_SIZE,
    minHeight: MIN_TOUCH_SIZE,
    borderRadius: MIN_TOUCH_SIZE / 2,
    backgroundColor: colors.bgSurfaceHover,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: radius.cardControl,
    backgroundColor: colors.statusErrorBg,
    borderWidth: 1,
    borderColor: colors.statusErrorBorder,
    marginBottom: 12,
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    color: colors.statusErrorText,
  },
  loadingBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 28,
  },
  loadingText: {
    fontSize: 13,
    color: colors.textMeta,
  },
  list: {
    maxHeight: 340,
  },
  listContent: {
    gap: 10,
    paddingBottom: 6,
  },
  emptyBox: {
    alignItems: 'center',
    gap: 8,
    paddingVertical: 18,
    paddingHorizontal: 12,
  },
  emptyText: {
    fontSize: 13,
    color: colors.textMeta,
    textAlign: 'center',
    lineHeight: 19,
  },
  appRow: {
    minHeight: MIN_TOUCH_SIZE,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: radius.cardControl,
    backgroundColor: colors.bgSurfaceHover,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  systemPickerRow: {
    minHeight: MIN_TOUCH_SIZE,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: radius.cardControl,
    backgroundColor: colors.bgApp,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  appIconBox: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.accentPrimaryBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  appInfo: {
    flex: 1,
    marginRight: 8,
  },
  appName: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  appSub: {
    fontSize: 12,
    color: colors.textMeta,
    marginTop: 2,
  },
});
