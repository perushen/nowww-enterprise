import { useState } from "react";
import {
  View,
  Text,
  TextInput,
  Pressable,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { router } from "expo-router";
import { colors, intents } from "../src/theme";
import { recommend } from "../src/api";

export default function HomeScreen() {
  const [prompt, setPrompt] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(text: string) {
    const q = text.trim();
    if (!q) return;
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const data = await recommend(q);
      const rec = data.recommendations;
      if (typeof rec === "string") setResult(rec);
      else if (rec?.summary) {
        setResult(
          [
            rec.summary,
            ...(rec.recommendations ?? []).map(
              (r: { title?: string; reason?: string; etaMinutes?: number }) =>
                `• ${r.title ?? "Option"}${r.etaMinutes ? ` (~${r.etaMinutes}m)` : ""}${r.reason ? `: ${r.reason}` : ""}`,
            ),
          ].join("\n"),
        );
      } else setResult(JSON.stringify(rec, null, 2));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <Image
          source={require("../assets/nowww-logo.png")}
          style={styles.logo}
          resizeMode="contain"
        />
        <Text style={styles.h1}>Anything.{"\n"}Anytime.{"\n"}Anywhere.</Text>
        <Text style={styles.sub}>
          South Africa&apos;s AI super app. Ask for rides, food, deliveries and more.
        </Text>

        <View style={styles.inputRow}>
          <TextInput
            value={prompt}
            onChangeText={setPrompt}
            placeholder="What do you need right now?"
            placeholderTextColor={colors.muted}
            style={styles.input}
            onSubmitEditing={() => void run(prompt)}
            returnKeyType="send"
          />
          <Pressable
            style={[styles.send, (!prompt.trim() || loading) && styles.sendDisabled]}
            onPress={() => void run(prompt)}
            disabled={!prompt.trim() || loading}
          >
            {loading ? (
              <ActivityIndicator color="#000" />
            ) : (
              <Text style={styles.sendText}>Go</Text>
            )}
          </Pressable>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chips}>
          {intents.map((i) => (
            <Pressable
              key={i}
              style={styles.chip}
              onPress={() => {
                setPrompt(i);
                void run(i);
              }}
            >
              <Text style={styles.chipText}>{i}</Text>
            </Pressable>
          ))}
        </ScrollView>

        {(result || error) && (
          <View style={styles.card}>
            <Text style={styles.cardLabel}>AI recommendations</Text>
            {error ? (
              <Text style={styles.error}>{error}</Text>
            ) : (
              <Text style={styles.result}>{result}</Text>
            )}
            <Pressable style={styles.cta} onPress={() => router.push("/ride")}>
              <Text style={styles.ctaText}>Book a ride</Text>
            </Pressable>
          </View>
        )}

        <View style={styles.grid}>
          {[
            { label: "Feed", route: "/feed" as const },
            { label: "Ride", route: "/ride" as const },
            { label: "Offers", route: "/offers" as const },
            { label: "Orders", route: "/orders" as const },
          ].map((item) => (
            <Pressable
              key={item.label}
              style={styles.tile}
              onPress={() => router.push(item.route)}
            >
              <Text style={styles.tileText}>{item.label}</Text>
            </Pressable>
          ))}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  scroll: { padding: 20, paddingBottom: 40 },
  logo: { width: 160, height: 48, alignSelf: "center", marginBottom: 16 },
  h1: {
    color: colors.text,
    fontSize: 36,
    fontWeight: "800",
    letterSpacing: -1,
    textAlign: "center",
    lineHeight: 40,
  },
  sub: {
    color: colors.muted,
    textAlign: "center",
    marginTop: 12,
    marginBottom: 24,
    fontSize: 15,
    lineHeight: 22,
  },
  inputRow: {
    flexDirection: "row",
    gap: 8,
    backgroundColor: colors.surfaceElevated,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "rgba(0,255,159,0.25)",
    padding: 6,
    paddingLeft: 14,
  },
  input: { flex: 1, color: colors.text, height: 44, fontSize: 16 },
  send: {
    backgroundColor: colors.primary,
    borderRadius: 12,
    paddingHorizontal: 16,
    justifyContent: "center",
    minWidth: 56,
    alignItems: "center",
  },
  sendDisabled: { opacity: 0.5 },
  sendText: { color: "#000", fontWeight: "700" },
  chips: { marginTop: 14, marginBottom: 8, maxHeight: 44 },
  chip: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginRight: 8,
    backgroundColor: colors.surface,
  },
  chipText: { color: colors.muted, fontSize: 12, maxWidth: 200 },
  card: {
    marginTop: 16,
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
  },
  cardLabel: {
    color: colors.primary,
    fontSize: 11,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 1,
    marginBottom: 8,
  },
  result: { color: colors.text, fontSize: 14, lineHeight: 20 },
  error: { color: colors.danger, fontSize: 14 },
  cta: {
    marginTop: 14,
    backgroundColor: colors.primary,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: "center",
  },
  ctaText: { color: "#000", fontWeight: "700" },
  grid: {
    marginTop: 24,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  tile: {
    width: "48%",
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 18,
  },
  tileText: { color: colors.text, fontWeight: "700", fontSize: 16 },
});
