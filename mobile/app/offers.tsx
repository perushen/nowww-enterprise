import { View, Text, Pressable, StyleSheet, ScrollView } from "react-native";
import { router } from "expo-router";
import { colors } from "../src/theme";

const offers = [
  {
    title: "R50 off first ride",
    detail: "New users · min fare R80",
    route: "/ride" as const,
  },
  {
    title: "Free delivery over R350",
    detail: "Feed in Umhlanga and Ballito",
    route: "/feed" as const,
  },
  {
    title: "Braai weekend 10% off",
    detail: "Bulk packs and ice included",
    route: "/feed" as const,
  },
];

export default function OffersScreen() {
  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <Text style={styles.sub}>Deals that stack with AI planning.</Text>
      {offers.map((o) => (
        <Pressable
          key={o.title}
          style={styles.card}
          onPress={() => router.push(o.route)}
        >
          <Text style={styles.badge}>Offer</Text>
          <Text style={styles.title}>{o.title}</Text>
          <Text style={styles.detail}>{o.detail}</Text>
          <Text style={styles.cta}>Claim →</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16 },
  sub: { color: colors.muted, marginBottom: 16 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "rgba(0,255,159,0.2)",
    padding: 18,
    marginBottom: 12,
  },
  badge: {
    color: colors.primary,
    fontSize: 11,
    fontWeight: "700",
    textTransform: "uppercase",
    marginBottom: 8,
  },
  title: { color: colors.text, fontSize: 18, fontWeight: "700" },
  detail: { color: colors.muted, marginTop: 6 },
  cta: { color: colors.primary, marginTop: 14, fontWeight: "600" },
});
