import { useCallback, useState } from "react";
import {
  View, Text, TextInput, Pressable, StyleSheet, ActivityIndicator, ScrollView, RefreshControl,
} from "react-native";
import { useFocusEffect } from "expo-router";
import { colors, fonts } from "../src/theme";
import { openSupportCase, supportCases, type SupportCase } from "../src/api";
import { SAFETY_NOTICE } from "../src/safety";

/**
 * Raising a support case, and reading your own.
 *
 * The safety notice is the server's own words and is shown before the form,
 * not after it. Somebody in real trouble must not have to read a support form
 * to find out that this is not how to get help -- which is also why the
 * agent's safety check runs before its model and before identity. Until the
 * server's words arrive, or if they cannot, the app's own copy is shown: the
 * emergency numbers must not depend on a connection.
 *
 * Categories come from the server too. A list hard-coded here would drift from
 * the ones the server accepts, and the failure would look like a bug in the
 * customer's phone rather than a mismatch.
 */
/**
 * A case's status in words. It was the enum lower-cased, so a case waiting on
 * the customer read "WAITING_ON_CUSTOMER" (the style upper-cases it).
 */
const CASE_STATUS: Record<string, string> = {
  OPEN: "Open",
  IN_PROGRESS: "In progress",
  WAITING_ON_CUSTOMER: "Needs your reply",
  RESOLVED: "Resolved",
  CLOSED: "Closed",
};

function caseStatus(status: string) {
  return CASE_STATUS[status] ?? status.replace(/_/g, " ").toLowerCase();
}

export default function SupportScreen() {
  const [cases, setCases] = useState<SupportCase[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [category, setCategory] = useState<string | null>(null);
  const [subject, setSubject] = useState("");
  const [detail, setDetail] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const data = await supportCases();
      setCases(data.cases);
      setCategories(data.categories);
      setNotice(data.safetyNotice);
      setCategory((c) => c ?? data.categories[0] ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load your cases");
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  async function submit() {
    if (!category || !subject.trim() || !detail.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const result = await openSupportCase({
        category, subject: subject.trim(), body: detail.trim(),
      });
      setSubject("");
      setDetail("");
      setSent(result.case.reference);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That case could not be opened");
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <View style={[styles.root, styles.centre]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={false} onRefresh={() => void load()} tintColor={colors.primary} />}
    >
      {/* Before the form, deliberately. */}
      <Text style={styles.notice}>{notice ?? SAFETY_NOTICE}</Text>

      <View style={styles.card}>
        <Text style={styles.heading}>Open a case</Text>

        <Text style={styles.label}>What is it about</Text>
        <View style={styles.categories}>
          {categories.map((c) => (
            <Pressable
              key={c}
              onPress={() => setCategory(c)}
              style={[styles.chip, category === c && styles.chipOn]}
              accessibilityRole="radio"
              accessibilityState={{ selected: category === c }}
            >
              <Text style={[styles.chipText, category === c && styles.chipTextOn]}>
                {c.replace(/_/g, " ").toLowerCase()}
              </Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.label}>Subject</Text>
        <TextInput
          style={styles.input} value={subject} onChangeText={setSubject}
          placeholderTextColor={colors.muted} accessibilityLabel="Subject"
        />

        <Text style={styles.label}>What happened</Text>
        <TextInput
          style={[styles.input, styles.multiline]} value={detail} onChangeText={setDetail}
          multiline numberOfLines={5} textAlignVertical="top"
          placeholderTextColor={colors.muted} accessibilityLabel="What happened"
        />

        {error ? (
          <Text style={styles.error} accessibilityLiveRegion="assertive" accessibilityRole="alert">{error}</Text>
        ) : null}
        {sent ? (
          <Text style={styles.sent} accessibilityLiveRegion="polite">
            Opened as {sent}. Someone will come back to you here.
          </Text>
        ) : null}

        <Pressable
          style={[styles.button, (busy || !subject.trim() || !detail.trim()) && styles.busy]}
          onPress={() => void submit()}
          disabled={busy || !subject.trim() || !detail.trim()}
          accessibilityRole="button"
        >
          {busy ? <ActivityIndicator color={colors.onPrimary} /> : <Text style={styles.buttonLabel}>Open case</Text>}
        </Pressable>
      </View>

      {cases.map((c) => (
        <View key={c.id} style={styles.card}>
          <View style={styles.rowTop}>
            <Text style={styles.subject}>{c.subject}</Text>
            <Text style={styles.status}>{caseStatus(c.status)}</Text>
          </View>
          <Text style={styles.muted}>{c.reference}</Text>
          {c.resolution ? <Text style={styles.muted}>{c.resolution}</Text> : null}
        </View>
      ))}

      {!cases.length ? <Text style={styles.muted}>You have no open cases.</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  centre: { alignItems: "center", justifyContent: "center" },
  content: { padding: 16, gap: 12, paddingBottom: 48 },
  notice: { color: colors.muted, fontSize: 13, lineHeight: 19, fontFamily: fonts.regular },
  card: {
    backgroundColor: colors.surface, borderRadius: 16, padding: 18, gap: 8,
    borderWidth: 1, borderColor: colors.border,
  },
  heading: { color: colors.text, fontSize: 19, fontFamily: fonts.bold },
  label: { color: colors.muted, fontSize: 13, marginTop: 4, fontFamily: fonts.regular },
  categories: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    paddingHorizontal: 14, minHeight: 40, borderRadius: 20, justifyContent: "center",
    borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceElevated,
  },
  chipOn: { borderColor: colors.primary },
  chipText: { color: colors.muted, fontSize: 13, textTransform: "capitalize", fontFamily: fonts.regular },
  chipTextOn: { color: colors.primary, fontFamily: fonts.regular },
  input: {
    backgroundColor: colors.surfaceElevated, color: colors.text, borderRadius: 12,
    paddingHorizontal: 14, paddingVertical: 12, borderWidth: 1, borderColor: colors.border,
    fontSize: 16, minHeight: 48,
    fontFamily: fonts.regular,
  },
  multiline: { minHeight: 110 },
  button: {
    backgroundColor: colors.primary, borderRadius: 12, paddingVertical: 13,
    alignItems: "center", justifyContent: "center", marginTop: 10, minHeight: 48,
  },
  busy: { opacity: 0.6 },
  buttonLabel: { color: colors.onPrimary, fontSize: 15, fontFamily: fonts.bold },
  rowTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  subject: { color: colors.text, fontSize: 15, flexShrink: 1, paddingRight: 10, fontFamily: fonts.bold },
  status: { color: colors.primary, fontSize: 12, textTransform: "uppercase", letterSpacing: 1, fontFamily: fonts.regular },
  muted: { color: colors.muted, fontSize: 13, lineHeight: 19, fontFamily: fonts.regular },
  error: { color: colors.danger, fontSize: 14, fontFamily: fonts.regular },
  sent: { color: colors.primary, fontSize: 14, fontFamily: fonts.regular },
});
