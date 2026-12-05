import { useMemo, useState } from "react";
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
} from "react-native";
import { router } from "expo-router";
import * as Location from "expo-location";
import { Feather } from "@expo/vector-icons";
import { colors, fonts, material } from "../src/theme";
import { momentFor } from "../src/context";
import { NoahMark, Tile } from "../src/chrome";
import { useNoah } from "../src/useNoah";
import { redactNoahPrompt } from "../../lib/noah/privacy";
import { NoahAnswer, answerStyles } from "../src/NoahAnswer";

/**
 * Noah, as the platform's Noah rather than a chat window.
 *
 * This screen used to call /api/ai/recommend and render the prose it returned.
 * That is a conversation, not an agent: somebody asked for help planning
 * dinner, got a nicely written paragraph, and then had to go and find the
 * items themselves. It is the front door of an app named after doing things
 * for people, and it could not do one.
 *
 * It now runs the platform's own chain -- propose, quote, confirm -- so what
 * Noah suggests is a real basket from real merchants at real prices, and the
 * confirm button places an actual order.
 *
 * A proposal is never a booking. The price is set when the server quotes it
 * and travels in a signed token, so nothing between the suggestion and the
 * confirmation can change what is charged, Noah included.
 */
export default function HomeScreen() {
  const [promptDraft, setPromptDraft] = useState({ accountRevision: 0, text: "" });
  const noah = useNoah({ onPlaced: () => setPromptDraft({ accountRevision: noah.accountRevision, text: "" }) });
  // Key the visible value before effects run, so an account switch cannot show
  // the previous person's unsent request for even one committed frame.
  const prompt = promptDraft.accountRevision === noah.accountRevision ? promptDraft.text : "";
  function setPrompt(text: string) { setPromptDraft({ accountRevision: noah.accountRevision, text }); }
  if (promptDraft.accountRevision !== noah.accountRevision) setPromptDraft({ accountRevision: noah.accountRevision, text: "" });
  const loading = noah.loading;
  const error = noah.error;
  // The home card holds one request and its answer; the Noah tab holds the conversation.
  const last = noah.turns[noah.turns.length - 1];
  const proposal = last?.role === "noah" ? last.proposal : null;
  // The site's greeting and suggestions for this time of day (lib/context.ts,
  // copied to src/context.ts). Read once per visit so they do not churn.
  const moment = useMemo(() => momentFor(), []);
  const [place, setPlace] = useState("");
  const [locating, setLocating] = useState(false);

  /** "Set your location": the town, from the phone, only when asked. */
  async function locate() {
    setLocating(true);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== "granted") { setPlace("Location is off"); return; }
      const fix = await Location.getCurrentPositionAsync({});
      const [found] = await Location.reverseGeocodeAsync({ latitude: fix.coords.latitude, longitude: fix.coords.longitude }).catch(() => []);
      setPlace(found?.district || found?.city || found?.subregion || "Location set");
    } catch {
      setPlace("Location unavailable");
    } finally {
      setLocating(false);
    }
  }

  async function run(text: string) {
    setPrompt(redactNoahPrompt(text));
    await noah.send(text, { fresh: true });
  }

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        {/* nowww.co.za's home, in its order: the moment and where you are,
            the heading, Noah's card, then what fits right now. */}
        <View style={styles.utility}>
          <View style={styles.eyebrowRow}>
            <View style={styles.tinyMark} />
            <Text style={styles.eyebrow}>{moment.greeting.toUpperCase()}</Text>
          </View>
          <Pressable style={styles.locationButton} onPress={() => void locate()} accessibilityRole="button" accessibilityLabel={place ? `Location: ${place}. Update` : "Set your location"}>
            <Feather name="map-pin" size={13} color={colors.muted} />
            <Text style={styles.locationText} numberOfLines={1}>{locating ? "Finding you…" : place || "Set your location"}</Text>
            <Feather name="plus" size={13} color={colors.text} />
          </Pressable>
        </View>

        <Text style={styles.h1}>What do you need{"\n"}<Text style={styles.h1Accent}>done?</Text></Text>
        <Text style={styles.sub}>Anything. Anytime. Anywhere. You bring the need. Noah brings the solution.</Text>

        <View style={styles.intentPanel}>
          <View style={styles.identity}>
            <Tile size={47} radius={16}><NoahMark size={24} color={colors.text} /></Tile>
            <View>
              <Text style={styles.identityTitle}>{proposal ? "Noah" : "Meet Noah"}</Text>
              <Text style={styles.identitySub}>{proposal ? "Working on it with you" : "Your personal planning assistant"}</Text>
            </View>
          </View>
          <View style={styles.composer}>
            <TextInput
              value={prompt}
              onChangeText={setPrompt}
              placeholder={moment.intents[0] ? `${moment.intents[0]}…` : "Tell Noah what you need…"}
              placeholderTextColor={colors.muted}
              style={styles.composerInput}
              multiline
              blurOnSubmit
              onSubmitEditing={() => void run(prompt)}
              returnKeyType="send"
              accessibilityLabel="Tell Noah what you need"
            />
            <View style={styles.composerActions}>
              <View style={styles.captionRow}>
                <Feather name="check" size={14} color={colors.muted} />
                <Text style={styles.composerNote} numberOfLines={1} adjustsFontSizeToFit>Nothing is ordered until you approve it</Text>
              </View>
              <Pressable
                style={[styles.send, (!prompt.trim() || loading) && styles.sendDisabled]}
                onPress={() => void run(prompt)}
                disabled={!prompt.trim() || loading}
                accessibilityRole="button"
                accessibilityLabel="Start planning with Noah"
              >
                {loading ? <ActivityIndicator color={colors.onPrimary} /> : <Feather name="arrow-up-right" size={21} color={colors.onPrimary} />}
              </Pressable>
            </View>
          </View>
          <View style={styles.intentCaption}>
            <View style={styles.captionRow}>
              <Feather name="check" size={12} color={colors.muted} />
              <Text style={styles.captionText}>Review before taking action</Text>
            </View>
          </View>
        </View>

        {/* With an answer on screen, the error shows beside the button that
            caused it (in the answer); up here it was out of sight of a long plan. */}
        {error && !proposal ? (
          <View style={answerStyles.card}>
            <Text style={answerStyles.error} accessibilityLiveRegion="assertive" accessibilityRole="alert">
              {error}
            </Text>
            {noah.recoveryBlocked ? <Pressable onPress={noah.retryRecovery} style={{ minHeight: 44, justifyContent: "center" }} accessibilityRole="button"><Text style={{ color: colors.primary, fontFamily: fonts.medium }}>Retry recovery check</Text></Pressable> : null}
            {noah.requiresOrderCheck && noah.canCheckOriginal ? <Pressable onPress={() => void noah.checkOriginal()} style={{ minHeight: 44, justifyContent: "center" }} accessibilityRole="button" disabled={noah.loading}><Text style={{ color: colors.primary, fontFamily: fonts.medium }}>Check original request</Text></Pressable> : null}
          </View>
        ) : null}

        {proposal ? (
          <View style={answerStyles.card}>
            <NoahAnswer proposal={proposal} turn={noah.turns.length - 1} noah={noah} latest />
          </View>
        ) : null}

        {!proposal ? (
          <View style={styles.ideas}>
            <Text style={styles.sectionLabel}>{moment.occasion ? moment.greeting.toUpperCase() : "RIGHT NOW"}</Text>
            {moment.intents.map((text) => (
              <Pressable
                key={text}
                style={styles.ideaRow}
                disabled={loading}
                onPress={() => { setPrompt(text); void run(text); }}
                accessibilityRole="button"
              >
                <Text style={styles.ideaText}>{text}</Text>
                <Feather name="arrow-up-right" size={17} color={colors.text} />
              </Pressable>
            ))}
          </View>
        ) : null}

        <Pressable style={styles.textLink} onPress={() => router.push("/noah")} accessibilityRole="link">
          <Text style={styles.textLinkText}>Open a full conversation</Text>
          <Feather name="arrow-right" size={16} color={colors.primary} />
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  scroll: { padding: 20, paddingBottom: 40 },
  // nowww.co.za's home (app/globals.css .home-utility, .home-heading,
  // .intent-panel, .intent-composer, .send-button, .idea-row), at phone size.
  utility: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 8, marginTop: 8 },
  eyebrowRow: { flexDirection: "row", alignItems: "center", gap: 9, paddingTop: 10 },
  tinyMark: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.primary },
  eyebrow: { color: colors.muted, fontSize: 10, letterSpacing: 1.6, fontFamily: fonts.medium },
  locationButton: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 40, maxWidth: 190, borderBottomWidth: 1, borderBottomColor: colors.border },
  locationText: { color: colors.muted, fontSize: 12, flexShrink: 1, fontFamily: fonts.regular },
  h1: {
    color: colors.text,
    fontSize: 47,
    letterSpacing: -2.6,
    lineHeight: 50,
    marginTop: 28,
    fontFamily: fonts.medium,
  },
  h1Accent: { color: colors.primary, fontFamily: fonts.medium },
  sub: {
    color: colors.muted,
    marginTop: 16,
    marginBottom: 25,
    fontSize: 15,
    lineHeight: 25,
    fontFamily: fonts.regular,
  },
  intentPanel: {
    backgroundColor: colors.intent,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: colors.border,
    borderTopColor: material.rim,
    padding: 20,
    shadowColor: material.shadow,
    shadowOpacity: 0.5,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 2,
  },
  identity: { flexDirection: "row", alignItems: "center", gap: 12 },
  identityTitle: { color: colors.text, fontSize: 17, fontFamily: fonts.medium },
  identitySub: { color: colors.muted, fontSize: 13, marginTop: 2, fontFamily: fonts.regular },
  composer: {
    marginTop: 22,
    borderRadius: 19,
    backgroundColor: colors.intentInput,
    borderWidth: 1,
    borderColor: colors.border,
    paddingTop: 16,
    paddingHorizontal: 15,
    paddingBottom: 11,
  },
  composerInput: { color: colors.text, fontSize: 18, lineHeight: 27, minHeight: 76, textAlignVertical: "top", fontFamily: fonts.regular },
  composerActions: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  composerNote: { color: colors.muted, fontSize: 11.5, flexShrink: 1, fontFamily: fonts.regular },
  captionRow: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1 },
  send: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  sendDisabled: { opacity: 0.5 },
  intentCaption: { flexDirection: "row", justifyContent: "space-between", marginTop: 15 },
  captionText: { color: colors.muted, fontSize: 10, fontFamily: fonts.regular },
  ideas: { marginTop: 32 },
  sectionLabel: { color: colors.muted, fontSize: 10, letterSpacing: 1.4, marginBottom: 4, fontFamily: fonts.medium },
  ideaRow: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 73, borderBottomWidth: 1, borderBottomColor: colors.border },
  ideaText: { color: colors.text, fontSize: 16, fontFamily: fonts.medium },
  // .text-link
  textLink: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 48, marginTop: 14 },
  textLinkText: { color: colors.primary, fontSize: 14, fontFamily: fonts.medium },
});
