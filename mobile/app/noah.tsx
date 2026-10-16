import { useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  TextInput,
  Pressable,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  AccessibilityInfo,
} from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { Feather } from "@expo/vector-icons";
import { colors, fonts, material } from "../src/theme";
import { NoahMark, Tile } from "../src/chrome";
import { useNoah } from "../src/useNoah";
import { NoahAnswer } from "../src/NoahAnswer";
import { HELP_NOW, noahWelcome } from "../src/noah-welcome";

/**
 * Noah with the whole screen: the middle of the dock, as on nowww.co.za
 * (/agent). A conversation rather than one request -- "and for 8 people"
 * carries on from what came before -- with the same answers, plans and
 * baskets as the home card, and nothing ordered until the customer confirms
 * a priced basket.
 */
export default function NoahScreen() {
  const params = useLocalSearchParams<{ prompt?: string }>();
  const noah = useNoah();
  const [draft, setDraft] = useState({ accountRevision: noah.accountRevision, text: "" });
  const input = draft.accountRevision === noah.accountRevision ? draft.text : "";
  function setInput(text: string) { setDraft({ accountRevision: noah.accountRevision, text }); }
  const welcome = useMemo(() => noahWelcome(), []);
  const scroll = useRef<ScrollView>(null);
  const following = useRef(true);
  const [newMessages, setNewMessages] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion);
    const listener = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduceMotion);
    return () => listener.remove();
  }, []);
  if (draft.accountRevision !== noah.accountRevision) {
    setDraft({ accountRevision: noah.accountRevision, text: "" });
    setNewMessages(false);
  }
  useEffect(() => { following.current = true; }, [noah.accountRevision]);
  function latest() { following.current = true; setNewMessages(false); scroll.current?.scrollToEnd({ animated: !reduceMotion }); }

  // Opened with a request (?prompt=), as the site's /agent?prompt= is: it
  // waits in the composer for the customer to send, never sent for them. A
  // tab stays mounted, so a new prompt is taken as it arrives, while rendering.
  const [seenPrompt, setSeenPrompt] = useState<string | undefined>(undefined);
  if (params.prompt !== seenPrompt) {
    setSeenPrompt(params.prompt);
    if (typeof params.prompt === "string" && params.prompt.trim()) setInput(params.prompt.slice(0, 2000));
  }

  function send(text = input) {
    if (!text.trim() || noah.loading) return;
    following.current = true; setNewMessages(false);
    setInput("");
    void noah.send(text);
  }

  const empty = !noah.turns.length && !noah.loading && !noah.error;

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={styles.header}>
        <View style={styles.identity}>
          <Tile size={38} radius={13}><NoahMark size={20} color={colors.text} /></Tile>
          <View>
            <Text style={styles.identityTitle}>Noah</Text>
            <Text style={styles.identitySub}>Let’s think it through.</Text>
          </View>
        </View>
        <Pressable
          style={[styles.newButton, (noah.loading || !noah.turns.length) && styles.disabled]}
          onPress={noah.reset}
          disabled={noah.loading || !noah.turns.length}
          accessibilityRole="button"
          accessibilityLabel="New conversation"
        >
          <Feather name="plus" size={19} color={colors.text} />
        </Pressable>
      </View>

      <ScrollView
        ref={scroll}
        style={styles.thread}
        contentContainerStyle={[styles.threadContent, empty && styles.threadWelcome]}
        keyboardShouldPersistTaps="handled"
        onScroll={({ nativeEvent }) => {
          following.current = nativeEvent.contentSize.height - nativeEvent.layoutMeasurement.height - nativeEvent.contentOffset.y < 80;
          if (following.current) setNewMessages(false);
        }}
        scrollEventThrottle={100}
        onContentSizeChange={() => {
          if (empty) return;
          if (following.current) scroll.current?.scrollToEnd({ animated: !reduceMotion });
          else setNewMessages(true);
        }}
        accessibilityLabel="Conversation messages"
      >
        {empty ? (
          <View style={styles.welcome}>
            <Tile size={70} radius={24}><NoahMark size={35} color={colors.text} /></Tile>
            <Text style={styles.welcomeTitle}>{welcome.greeting}{"\n"}{welcome.question}</Text>
            <Text style={styles.welcomeText}>
              Tell me what you need. We’ll work out a plan together, and nothing is ordered until you say so.
            </Text>
            <View style={styles.starters}>
              {welcome.starters.map((text) => (
                <Pressable
                  key={text}
                  style={styles.starter}
                  // Help is sent at once; anything else waits for the customer to add to it.
                  onPress={() => (text === HELP_NOW ? send(text) : setInput(text))}
                  accessibilityRole="button"
                >
                  <Text style={styles.starterText}>{text}</Text>
                  <Feather name="arrow-up-right" size={15} color={colors.text} />
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}

        {noah.turns.map((turn, index) =>
          turn.role === "user" ? (
            <View key={index} style={[styles.message, styles.userMessage]}>
              <Text style={styles.label}>YOU</Text>
              <Text style={styles.userText}>{turn.text}</Text>
            </View>
          ) : (
            <View key={index} style={styles.message}>
              <Text style={styles.label}>NOAH</Text>
              <NoahAnswer proposal={turn.proposal} turn={index} noah={noah} latest={index === noah.turns.length - 1} />
            </View>
          ),
        )}

        {noah.loading && noah.turns[noah.turns.length - 1]?.role === "user" ? (
          <View style={styles.thinking} accessibilityRole="progressbar" accessibilityLiveRegion="polite">
            <ActivityIndicator color={colors.primary} />
            <Text style={styles.thinkingText}>Working on your request…</Text>
          </View>
        ) : null}

        {/* A failed request has no answer to sit beside, so it shows here. */}
        {(noah.error || noah.requiresOrderCheck) && (noah.turns[noah.turns.length - 1]?.role === "user" || (!noah.turns.length && noah.requiresOrderCheck)) ? (
          <View style={styles.errorBox} accessibilityRole="alert">
            <Text style={styles.errorText}>{noah.error || "Check the original request before starting another basket."}</Text>
            {noah.recoveryBlocked ? <Pressable style={styles.errorButton} onPress={noah.retryRecovery} accessibilityRole="button"><Text style={styles.errorButtonText}>Retry recovery check</Text></Pressable> : null}
            {noah.requiresOrderCheck && noah.canCheckOriginal ? <Pressable style={styles.errorButton} onPress={() => void noah.checkOriginal()} disabled={noah.loading} accessibilityRole="button"><Text style={styles.errorButtonText}>Check original request</Text></Pressable> : null}
            <View style={styles.errorActions}>
              {!noah.requiresOrderCheck ? <Pressable style={styles.errorButton} onPress={() => void noah.retry()} disabled={noah.loading} accessibilityRole="button">
                <Feather name="rotate-ccw" size={15} color={colors.text} />
                <Text style={styles.errorButtonText}>Try again</Text>
              </Pressable> : <Pressable style={styles.errorButton} onPress={() => router.push("/orders")} accessibilityRole="link"><Text style={styles.errorButtonText}>Check my orders</Text></Pressable>}
              <Pressable style={styles.errorButton} onPress={() => router.push("/feed")} accessibilityRole="link">
                <Text style={styles.errorButtonText}>Browse instead</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
      </ScrollView>

      {newMessages ? <Pressable style={styles.latest} onPress={latest} accessibilityRole="button" accessibilityLabel="Show latest messages"><Text style={styles.latestText}>New messages ↓</Text></Pressable> : null}
      <View style={styles.composer}>
        <TextInput
          value={input}
          onChangeText={setInput}
          placeholder={welcome.starters[0] ? `${welcome.starters[0]}…` : "Message Noah"}
          placeholderTextColor={colors.muted}
          style={styles.composerInput}
          multiline
          maxLength={2000}
          blurOnSubmit
          onSubmitEditing={() => send()}
          returnKeyType="send"
          accessibilityLabel="Message Noah"
        />
        <Pressable
          style={[styles.send, ((!input.trim() && !noah.operation) || noah.operation === "submit") && styles.disabled]}
          onPress={() => noah.operation ? noah.stop() : send()}
          disabled={noah.operation === "submit" || (!noah.operation && (!input.trim() || noah.loading))}
          accessibilityRole="button"
          accessibilityLabel={noah.operation && noah.operation !== "submit" ? "Stop waiting for response" : "Send message"}
        >
          {noah.operation === "submit" ? <ActivityIndicator color={colors.onPrimary} /> : <Feather name={noah.operation ? "square" : "arrow-up-right"} size={22} color={colors.onPrimary} />}
        </Pressable>
      </View>
      <Text style={styles.voiceHint}>Type in English, Afrikaans or isiZulu. In-app voice transcription is unavailable. Review any keyboard-dictated text before sending.</Text>
      <Text style={styles.disclaimer}>Review your basket and confirm before any order is created. Payment opens separately.</Text>
    </KeyboardAvoidingView>
  );
}

// nowww.co.za's /agent at phone size (app/globals.css .conversation-*,
// .message*, .noah-orb).
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingHorizontal: 18, paddingVertical: 12,
    borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.surface,
  },
  identity: { flexDirection: "row", alignItems: "center", gap: 11 },
  identityTitle: { color: colors.text, fontSize: 15, fontFamily: fonts.semibold },
  identitySub: { color: colors.muted, fontSize: 12, marginTop: 1, fontFamily: fonts.regular },
  newButton: {
    width: 44, height: 44, borderRadius: 14, alignItems: "center", justifyContent: "center",
    borderWidth: 1, borderColor: colors.border, borderTopColor: material.rim, backgroundColor: colors.surface,
  },
  disabled: { opacity: 0.45 },
  thread: { flex: 1 },
  threadContent: { padding: 18, paddingBottom: 24 },
  threadWelcome: { flexGrow: 1, justifyContent: "center" },
  welcome: { alignItems: "center", paddingVertical: 8 },
  welcomeTitle: {
    color: colors.text, fontSize: 29, lineHeight: 32, letterSpacing: -1.1, textAlign: "center",
    marginTop: 22, marginBottom: 15, fontFamily: fonts.medium,
  },
  welcomeText: { color: colors.muted, fontSize: 13, lineHeight: 22, textAlign: "center", maxWidth: 280, fontFamily: fonts.regular },
  starters: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 6, marginTop: 18, maxWidth: 320 },
  starter: {
    flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44,
    paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12,
    borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface,
  },
  starterText: { color: colors.text, fontSize: 12, fontFamily: fonts.regular },
  message: { marginBottom: 24 },
  userMessage: {
    alignSelf: "flex-end", maxWidth: "85%", backgroundColor: colors.intent,
    paddingVertical: 13, paddingHorizontal: 16,
    borderTopLeftRadius: 20, borderTopRightRadius: 20, borderBottomLeftRadius: 20, borderBottomRightRadius: 5,
  },
  label: { color: colors.muted, fontSize: 9, letterSpacing: 1.1, marginBottom: 6, fontFamily: fonts.medium },
  userText: { color: colors.text, fontSize: 15, lineHeight: 22, fontFamily: fonts.regular },
  thinking: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 20 },
  thinkingText: { color: colors.muted, fontSize: 14, fontFamily: fonts.regular },
  errorBox: {
    padding: 14, borderRadius: 14, borderWidth: 1,
    borderColor: colors.dangerBorder, backgroundColor: colors.dangerSoft, marginBottom: 20,
  },
  errorText: { color: colors.danger, fontSize: 14, lineHeight: 20, fontFamily: fonts.regular },
  errorActions: { flexDirection: "row", gap: 8, marginTop: 10 },
  errorButton: {
    flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44, paddingHorizontal: 12,
    borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface,
  },
  errorButtonText: { color: colors.text, fontSize: 13, fontFamily: fonts.medium },
  latest: { alignSelf: "center", paddingHorizontal: 16, minHeight: 44, justifyContent: "center", borderRadius: 20, backgroundColor: colors.primary },
  latestText: { color: colors.onPrimary, fontFamily: fonts.medium, fontSize: 13 },
  voiceHint: { color: colors.muted, fontSize: 11, textAlign: "center", marginHorizontal: 20, marginTop: 6, fontFamily: fonts.regular },
  composer: {
    flexDirection: "row", alignItems: "flex-end", gap: 10,
    marginHorizontal: 14, marginTop: 6, padding: 10, paddingLeft: 15,
    borderRadius: 19, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.intentInput,
  },
  composerInput: {
    flex: 1, color: colors.text, fontSize: 16, lineHeight: 23, minHeight: 46, maxHeight: 130,
    paddingTop: 10, textAlignVertical: "top", fontFamily: fonts.regular,
  },
  send: { width: 44, height: 44, borderRadius: 14, backgroundColor: colors.primary, alignItems: "center", justifyContent: "center" },
  disclaimer: { color: colors.muted, fontSize: 10, textAlign: "center", marginHorizontal: 16, marginTop: 8, marginBottom: 8, fontFamily: fonts.regular },
});
