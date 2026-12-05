import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView,
  StyleSheet, Text, TextInput, View,
} from "react-native";
import { useLocalSearchParams } from "expo-router";
import { colors, fonts } from "../src/theme";
import { chatApi, type ChatMessage, type ChatThread, type SendResult } from "../src/chat-api";
import { ApiError } from "../src/driver-api";

/**
 * One conversation, on the phone of someone standing outside a gate.
 *
 * The quick replies come first and are big enough to hit without looking, because
 * the alternative is a General typing at the wheel. Whether this thread accepts
 * messages is the server's answer, not a guess from the last poll: a job that
 * changed hands a second ago must fail closed, with the reason shown.
 */

const ROLE: Record<string, string> = { CUSTOMER: "Customer", MERCHANT: "Store", DRIVER: "General" };
const PRESENCE: Record<string, string> = { now: "Active now", recent: "Active recently", away: "Not active" };

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit" });

export default function ChatScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const conversationId = typeof id === "string" ? id : "";

  const [thread, setThread] = useState<ChatThread | null>(null);
  const [older, setOlder] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [gone, setGone] = useState(false);

  const scroller = useRef<ScrollView | null>(null);
  const readUpTo = useRef<string | null>(null);

  const load = useCallback(async () => {
    if (!conversationId) return;
    try {
      const data = await chatApi.thread(conversationId);
      setThread(data);
      setError(null);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) {
        // The job moved on, or this was never ours. Either way it is gone now.
        setGone(true);
      } else {
        setError(e instanceof Error ? e.message : "Could not load this chat");
      }
    } finally {
      setLoading(false);
    }
  }, [conversationId]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!cancelled) await load();
    })();
    const timer = setInterval(() => void load(), 6000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [load]);

  // Explicit, and only for a message that is actually on screen.
  useEffect(() => {
    const newest = thread?.messages.at(-1);
    if (!conversationId || !newest || newest.mine || readUpTo.current === newest.id) return;
    readUpTo.current = newest.id;
    void chatApi.mark(conversationId, "read").catch(() => undefined);
  }, [conversationId, thread?.messages]);

  async function post(action: () => Promise<SendResult>) {
    setSending(true);
    setError(null);
    setNotice(null);
    try {
      const result = await action();
      if (result.notice) setNotice(result.notice);
      setDraft("");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not send that message");
    } finally {
      setSending(false);
    }
  }

  async function loadOlder() {
    if (!thread?.nextBefore) return;
    try {
      const page = await chatApi.thread(conversationId, thread.nextBefore);
      setOlder((current) => [...page.messages, ...current]);
      setThread((current) => (current ? { ...current, nextBefore: page.nextBefore, hasMore: page.hasMore } : current));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load earlier messages");
    }
  }

  if (!conversationId) {
    return (
      <View style={styles.centre}>
        <Text style={styles.muted}>Open a chat from the Messages tab.</Text>
      </View>
    );
  }

  if (loading) {
    return (
      <View style={styles.centre}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  if (gone || !thread) {
    return (
      <View style={styles.centre}>
        <Text style={styles.emptyTitle}>This chat is not available</Text>
        <Text style={styles.muted}>
          Chats belong to a job and close when it finishes or is reassigned. Support can still help.
        </Text>
      </View>
    );
  }

  const messages = [...older, ...thread.messages];

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <View style={styles.header}>
        <Text style={styles.name}>{thread.counterpart?.displayName ?? "NOWWW"}</Text>
        <Text style={styles.meta}>
          {thread.counterpart ? ROLE[thread.counterpart.actorType] ?? thread.counterpart.actorType : "Order"}
          {thread.counterpart?.typing
            ? " · typing…"
            : thread.counterpart
              ? ` · ${PRESENCE[thread.counterpart.presence] ?? ""}`
              : ""}
        </Text>
      </View>

      <ScrollView
        ref={scroller}
        style={styles.list}
        contentContainerStyle={styles.listContent}
        onContentSizeChange={() => scroller.current?.scrollToEnd({ animated: false })}
      >
        {thread.hasMore ? (
          <Pressable accessibilityRole="button" style={styles.earlier} onPress={() => void loadOlder()}>
            <Text style={styles.earlierText}>Earlier messages</Text>
          </Pressable>
        ) : null}

        {messages.map((message) =>
          message.kind === "SYSTEM" ? (
            <Text key={message.id} style={styles.system}>{message.body}</Text>
          ) : (
            <View key={message.id} style={[styles.bubble, message.mine ? styles.mine : styles.theirs]}>
              <Text style={message.mine ? styles.mineText : styles.theirsText}>{message.body}</Text>
              <Text style={[styles.stamp, message.mine ? styles.mineStamp : styles.theirsStamp]}>
                {time(message.createdAt)}
                {message.mine && message.readByThem ? " · Read" : ""}
                {message.redacted ? " · edited" : ""}
              </Text>
            </View>
          ),
        )}
      </ScrollView>

      {notice ? <Text style={styles.notice}>{notice}</Text> : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}

      {thread.conversation.canPost ? (
        <View style={styles.composer}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.cannedRow}>
            {thread.canned.map((item) => (
              <Pressable
                key={item.id}
                disabled={sending}
                style={styles.canned}
                onPress={() => void post(() => chatApi.sendCanned(conversationId, item.id))}
                accessibilityRole="button"
              >
                <Text style={styles.cannedText}>{item.body}</Text>
              </Pressable>
            ))}
          </ScrollView>

          <View style={styles.inputRow}>
            <TextInput
              style={styles.input}
              value={draft}
              onChangeText={setDraft}
              placeholder="Message"
              placeholderTextColor={colors.muted}
              multiline
              accessibilityLabel="Message"
            />
            <Pressable
              style={[styles.send, (!draft.trim() || sending) && styles.sendDisabled]}
              disabled={!draft.trim() || sending}
              onPress={() => void post(() => chatApi.send(conversationId, draft))}
              accessibilityRole="button"
              accessibilityLabel="Send"
            >
              <Text style={styles.sendText}>{sending ? "…" : "Send"}</Text>
            </Pressable>
          </View>

          <Text style={styles.policy}>{thread.policy}</Text>
        </View>
      ) : (
        <View style={styles.composer}>
          <Text style={styles.muted}>{thread.conversation.reason ?? "This chat is closed."}</Text>
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  centre: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.bg, padding: 24, gap: 8 },
  muted: { color: colors.muted, textAlign: "center", lineHeight: 20, fontFamily: fonts.regular },
  emptyTitle: { color: colors.text, fontSize: 16, fontFamily: fonts.bold },
  header: { paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.border },
  name: { color: colors.text, fontSize: 16, fontFamily: fonts.bold },
  meta: { color: colors.muted, fontSize: 12, marginTop: 2, fontFamily: fonts.regular },
  list: { flex: 1 },
  listContent: { padding: 12, gap: 8 },
  earlier: { alignSelf: "center", paddingVertical: 8, paddingHorizontal: 14 },
  earlierText: { color: colors.primary, fontSize: 12, fontFamily: fonts.semibold },
  system: { color: colors.muted, fontSize: 11, textAlign: "center", paddingHorizontal: 24, paddingVertical: 6, fontFamily: fonts.regular },
  bubble: { maxWidth: "82%", borderRadius: 16, paddingHorizontal: 13, paddingVertical: 9 },
  mine: { alignSelf: "flex-end", backgroundColor: colors.primary, borderBottomRightRadius: 5 },
  theirs: {
    alignSelf: "flex-start", backgroundColor: colors.surfaceElevated,
    borderWidth: 1, borderColor: colors.border, borderBottomLeftRadius: 5,
  },
  mineText: { color: colors.onPrimary, fontSize: 15, fontFamily: fonts.regular },
  theirsText: { color: colors.text, fontSize: 15, fontFamily: fonts.regular },
  stamp: { fontSize: 10, marginTop: 3, fontFamily: fonts.regular },
  mineStamp: { color: colors.onPrimary, opacity: 0.7, fontFamily: fonts.regular },
  theirsStamp: { color: colors.muted, fontFamily: fonts.regular },
  notice: { color: colors.primary, fontSize: 12, paddingHorizontal: 16, paddingBottom: 6, fontFamily: fonts.regular },
  error: { color: colors.danger, fontSize: 12, paddingHorizontal: 16, paddingBottom: 6, fontFamily: fonts.regular },
  composer: { borderTopWidth: 1, borderTopColor: colors.border, padding: 12, gap: 8 },
  cannedRow: { flexGrow: 0 },
  canned: {
    backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
    borderRadius: 999, paddingHorizontal: 14, paddingVertical: 10, marginRight: 8,
  },
  cannedText: { color: colors.text, fontSize: 13, fontFamily: fonts.regular },
  inputRow: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  input: {
    flex: 1, minHeight: 44, maxHeight: 120, color: colors.text, backgroundColor: colors.surface,
    borderWidth: 1, borderColor: colors.border, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10,
    fontFamily: fonts.regular,
  },
  send: {
    minHeight: 44, justifyContent: "center", paddingHorizontal: 18,
    backgroundColor: colors.primary, borderRadius: 16,
  },
  sendDisabled: { opacity: 0.45 },
  sendText: { color: colors.onPrimary, fontFamily: fonts.extrabold },
  policy: { color: colors.muted, fontSize: 10, lineHeight: 14, fontFamily: fonts.regular },
});
