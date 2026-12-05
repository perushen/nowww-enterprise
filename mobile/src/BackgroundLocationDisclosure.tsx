import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { colors, fonts } from "./theme";

/**
 * The explanation shown before the system asks for background location.
 *
 * Google Play requires it to be in the app, ahead of the system prompt, and to
 * say what is collected, that it continues when the app is closed, and why;
 * Apple's review asks the same of the purpose string. The General has to choose
 * one way or the other: dismissing it (Android's back button) counts as Not
 * now, never as Allow.
 */
export function BackgroundLocationDisclosure({
  visible,
  onAnswer,
}: {
  visible: boolean;
  onAnswer: (allow: boolean) => void;
}) {
  // The name of the button the system will show next, so the step that follows
  // is not a surprise.
  const systemChoice = Platform.OS === "ios" ? "Change to Always Allow" : "Allow all the time";
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => onAnswer(false)}
    >
      <View style={styles.backdrop}>
        <View style={styles.sheet} accessibilityViewIsModal>
          <ScrollView contentContainerStyle={styles.body}>
            <Text style={styles.title} accessibilityRole="header">
              Use your location in the background?
            </Text>
            <Text style={styles.text}>
              NOWWW collects your precise location while you are online, including in the
              background when the app is closed or not in use.
            </Text>
            <Text style={styles.text}>
              It is used to offer you nearby jobs, and to share your position with the customer
              only during an active job. It stops when you go offline.
            </Text>
            <Text style={styles.text}>
              If you allow it, your phone will ask next: choose “{systemChoice}”. You can change
              this at any time in your phone’s settings.
            </Text>
            <Pressable
              style={styles.primary}
              onPress={() => onAnswer(true)}
              accessibilityRole="button"
              accessibilityLabel="Allow background location"
            >
              <Text style={styles.primaryText}>Allow</Text>
            </Pressable>
            <Pressable
              style={styles.secondary}
              onPress={() => onAnswer(false)}
              accessibilityRole="button"
              accessibilityLabel="Not now, use location only while the app is open"
            >
              <Text style={styles.secondaryText}>Not now</Text>
            </Pressable>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: "center",
    padding: 20,
    backgroundColor: colors.scrim,
  },
  sheet: {
    maxHeight: "90%",
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  body: { padding: 20, gap: 12 },
  title: { color: colors.text, fontSize: 20, fontFamily: fonts.bold },
  text: { color: colors.text, fontSize: 15, lineHeight: 22, fontFamily: fonts.regular },
  primary: {
    minHeight: 48,
    marginTop: 8,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.primary,
    borderRadius: 12,
    paddingHorizontal: 18,
  },
  primaryText: { color: colors.onPrimary, fontSize: 16, fontFamily: fonts.bold },
  secondary: {
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    paddingHorizontal: 18,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  secondaryText: { color: colors.text, fontSize: 16, fontFamily: fonts.semibold },
});
