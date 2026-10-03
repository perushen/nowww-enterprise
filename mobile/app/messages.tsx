import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { colors, fonts } from "../src/theme";
import { chatApi, type ChatSummary } from "../src/chat-api";
import { ApiError } from "../src/driver-api";

/**
 * The General's inbox.
 *
 * Polled rather than pushed, because push is a wake-up and not a source of
 * truth: a General whose notification was dropped by the operating system must
 * still find the message here.
 */

const ROLE: Record<string, string> = { CUSTOMER: "Customer", MERCHANT: "Store", DRIVER: "General" };

function when(iso: string | null) {
  if (!iso) return "";
  const at = new Date(iso);
  return at.toDateString() === new Date().toDateString()
    ? at.toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit" })
    : at.toLocaleDateString("en-ZA", { day: "numeric", month: "short" });
}

export default function MessagesScreen() {
  const [rows, setRows] = useState<ChatSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signedOut, setSignedOut] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await chatApi.inbox();
      setRows(data.conversations);
      setError(null);
      setSignedOut(false);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        setSignedOut(true);
      } else {
        setError(e instanceof Error ? e.message : "Could not load your messages");
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!cancelled) await load();
    })();
    const timer = setInterval(() => void load(), 15_000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [load]);

  // Coming back from a thread should not show a stale unread count.
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  if (loading) {
    return (
      <View style={styles.centre}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  if (signedOut) {
    return (
      <View style={styles.centre}>
        <Text style={styles.muted}>Sign in from Your account (top right) to read your messages.</Text>
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => { setRefreshing(true); void load(); }}
          tintColor={colors.primary}
        />
      }
    >
      {error ? <Text style={styles.error}>{error}</Text> : null}

      {rows.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyTitle}>No messages</Text>
          <Text style={styles.muted}>
            When you accept a job, the chat with that customer appears here and closes when the job is done.
          </Text>
        </View>
      ) : null}

      {rows.map((row) => (
        <Pressable
          key={row.id}
          style={styles.card}
          onPress={() => router.push({ pathname: "/chat", params: { id: row.id } })}
          accessibilityRole="button"
          accessibilityLabel={`Open chat with ${row.counterpart?.displayName ?? "NOWWW"}`}
        >
          <View style={styles.cardHead}>
            <Text style={styles.name}>{row.counterpart?.displayName ?? "NOWWW"}</Text>
            {row.unread > 0 ? (
              <Text style={styles.badge}>{row.unread > 9 ? "9+" : row.unread}</Text>
            ) : null}
            {row.status === "CLOSED" ? <Text style={styles.closed}>Closed</Text> : null}
            <Text style={styles.time}>{when(row.lastMessageAt)}</Text>
          </View>
          <Text style={styles.meta}>
            {row.counterpart ? ROLE[row.counterpart.actorType] ?? row.counterpart.actorType : ""} ·{" "}
            {row.booking.type.toLowerCase()} · {row.booking.status.toLowerCase()}
          </Text>
          <Text style={styles.preview} numberOfLines={1}>
            {row.preview ? `${row.preview.mine ? "You: " : ""}${row.preview.body}` : "No messages yet"}
          </Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, paddingBottom: 40 },
  centre: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.bg, padding: 24 },
  muted: { color: colors.muted, textAlign: "center", lineHeight: 20, fontFamily: fonts.regular },
  error: { color: colors.danger, marginBottom: 12, fontFamily: fonts.regular },
  empty: { paddingVertical: 48, gap: 8 },
  emptyTitle: { color: colors.text, fontSize: 16, textAlign: "center", fontFamily: fonts.bold },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    marginBottom: 10,
  },
  cardHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  name: { color: colors.text, fontSize: 15, flexShrink: 1, fontFamily: fonts.bold },
  badge: {
    color: colors.onPrimary, backgroundColor: colors.primary, fontSize: 11,
    paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999, overflow: "hidden",
    fontFamily: fonts.extrabold,
  },
  closed: { color: colors.muted, fontSize: 11, fontFamily: fonts.regular },
  time: { color: colors.muted, fontSize: 11, marginLeft: "auto", fontFamily: fonts.regular },
  meta: { color: colors.muted, fontSize: 12, marginTop: 4, fontFamily: fonts.regular },
  preview: { color: colors.muted, marginTop: 6, fontFamily: fonts.regular },
});
