import { Text, Pressable, StyleSheet, ScrollView, View } from "react-native";
import { router } from "expo-router";
import { colors, fonts } from "../src/theme";

/**
 * Offers, when there are none.
 *
 * This screen used to list three: "R50 off first ride", "Free delivery over
 * R350", "Braai weekend 10% off". None of them existed. There is no offers API
 * and no promotion system anywhere in this platform, so tapping one navigated
 * somewhere and the customer paid full price.
 *
 * A fabricated discount is worse than a fabricated merchant, because it is a
 * promise about money made to somebody who will act on it. So the screen says
 * plainly that nothing is running. When promotions exist it will show them,
 * and until then it will not invent any.
 */
export default function OffersScreen() {
  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <View style={styles.card}>
        <Text style={styles.heading}>No offers are running yet</Text>
        <Text style={styles.sub}>
          When NOWWW runs a promotion it will appear here. Nothing is being held
          back and there is no code to enter.
        </Text>
      </View>

      <Pressable style={styles.link} onPress={() => router.push("/feed")} accessibilityRole="button">
        <Text style={styles.linkText}>See what shops have</Text>
      </Pressable>
      <Pressable style={styles.link} onPress={() => router.push("/ride")} accessibilityRole="button">
        <Text style={styles.linkText}>Get a fare for a ride</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 12 },
  card: {
    backgroundColor: colors.surface, borderRadius: 16, padding: 20, gap: 8,
    borderWidth: 1, borderColor: colors.border,
  },
  heading: { color: colors.text, fontSize: 20, fontFamily: fonts.bold },
  sub: { color: colors.muted, fontSize: 14, lineHeight: 20, fontFamily: fonts.regular },
  link: {
    minHeight: 48, borderRadius: 12, alignItems: "center", justifyContent: "center",
    borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface,
  },
  linkText: { color: colors.text, fontSize: 15, fontFamily: fonts.semibold },
});
