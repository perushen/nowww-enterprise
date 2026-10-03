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
  Linking,
} from "react-native";
import { router } from "expo-router";
import * as Location from "expo-location";
import { Feather } from "@expo/vector-icons";
import { colors, fonts, material } from "../src/theme";
import { momentFor } from "../src/context";
import { NoahMark, Tile } from "../src/chrome";
import {
  askNoah, quoteBasket, confirmBasket,
  type NoahProposal, type BasketQuote, type NoahPick,
} from "../src/api";
import { MealPlanView } from "../src/MealPlanView";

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
  const [prompt, setPrompt] = useState("");
  const [loading, setLoading] = useState(false);
  const [proposal, setProposal] = useState<NoahProposal | null>(null);
  const [quote, setQuote] = useState<BasketQuote | null>(null);
  const [error, setError] = useState<string | null>(null);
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
    const q = text.trim();
    if (!q) return;
    setLoading(true);
    setError(null);
    setProposal(null);
    setQuote(null);
    try {
      setProposal(await askNoah(q));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Noah could not answer that");
    } finally {
      setLoading(false);
    }
  }

  /** Noah's picks, or one store's items from a plan. */
  async function priceIt(items: NoahPick[] | undefined = proposal?.picks) {
    if (!items?.length) return;
    setLoading(true);
    setError(null);
    try {
      // Collection, because a delivery address is a thing this screen does not
      // have and guessing one would price the wrong trip.
      setQuote(await quoteBasket({ items, fulfillment: "collection" }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "That basket could not be priced");
    } finally {
      setLoading(false);
    }
  }

  async function placeIt() {
    if (!quote) return;
    setLoading(true);
    setError(null);
    try {
      const { bookingId } = await confirmBasket(quote.token);
      setProposal(null);
      setQuote(null);
      setPrompt("");
      // Straight to payment, for the same reason a confirmed ride goes there:
      // an order nobody pays for is an order nobody prepares.
      router.push({ pathname: "/checkout", params: { bookingId } });
    } catch (e) {
      setError(e instanceof Error ? e.message : "That order could not be placed");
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
            caused it (below); up here it was out of sight of a long plan. */}
        {error && !proposal ? (
          <View style={styles.card}>
            <Text style={styles.error} accessibilityLiveRegion="assertive" accessibilityRole="alert">
              {error}
            </Text>
          </View>
        ) : null}

        {proposal ? (
          <View style={styles.card}>
            {/* A plan shows its own method, step by step, so it is not shown twice. */}
            {proposal.knowledge && !proposal.plan?.recipes?.length ? (
              <View style={styles.knowledge}>
                <Text style={styles.knowledgeNote}>{proposal.knowledgeNote || "From Noah’s general knowledge — not a NOWWW listing."}</Text>
                <Text style={styles.result}>{proposal.knowledge}</Text>
              </View>
            ) : null}
            <Text style={styles.result}>{proposal.reply}</Text>

            {/* A safety answer is its numbers. This screen used to show only the
                sentence -- "call for help first" -- and no number to call. Each
                button dials the real service; sharing a location is on the web
                and not built here yet. */}
            {proposal.safety ? (
              <View style={styles.safety} accessibilityRole="alert">
                {proposal.safety.actions.map((action) =>
                  action.kind === "call" ? (
                    <Pressable
                      key={action.number}
                      style={styles.call}
                      onPress={() => void Linking.openURL(`tel:${action.number}`)}
                      accessibilityRole="button"
                      accessibilityLabel={`${action.label}, ${action.number}`}
                    >
                      <Text style={styles.callText}>{action.label} · {action.number}</Text>
                      <Text style={styles.callDetail}>{action.detail}</Text>
                    </Pressable>
                  ) : null,
                )}
                <Text style={styles.safetyNotice}>{proposal.safety.notice}</Text>
              </View>
            ) : null}

            {proposal.plan ? (
              <MealPlanView plan={proposal.plan} busy={loading} onPrice={(items) => void priceIt(items)} />
            ) : null}

            {proposal.products.length ? (
              <View style={styles.picks}>
                {proposal.products.map((p) => (
                  <View key={p.id} style={styles.pick}>
                    <Text style={styles.pickName}>{p.name}</Text>
                    <Text style={styles.pickPrice}>R {p.price.toFixed(2)}</Text>
                  </View>
                ))}
              </View>
            ) : null}

            {/* Nothing here is ordered until the server has priced it and the
                customer has said yes to that price. */}
            {quote ? (
              <>
                <Text style={styles.cardLabel}>
                  {quote.merchant} · collection
                </Text>
                <Text style={styles.total}>R {(quote.totalCents / 100).toFixed(2)}</Text>
                <Pressable style={styles.cta} onPress={() => void placeIt()} disabled={loading}>
                  {loading ? <ActivityIndicator color={colors.onPrimary} /> : <Text style={styles.ctaText}>Place this order</Text>}
                </Pressable>
                <Pressable style={styles.secondary} onPress={() => setQuote(null)} accessibilityRole="button">
                  <Text style={styles.secondaryText}>Not this</Text>
                </Pressable>
              </>
            ) : proposal.picks?.length ? (
              <Pressable style={styles.cta} onPress={() => void priceIt()} disabled={loading}>
                {loading ? <ActivityIndicator color={colors.onPrimary} /> : <Text style={styles.ctaText}>Price this basket</Text>}
              </Pressable>
            ) : proposal.needsClarification ? (
              <Text style={styles.cardLabel}>Tell Noah a bit more and he will put a basket together.</Text>
            ) : null}
            {error ? (
              <Text style={[styles.error, styles.inlineError]} accessibilityLiveRegion="assertive" accessibilityRole="alert">
                {error}
              </Text>
            ) : null}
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
    textTransform: "uppercase",
    letterSpacing: 1,
    marginBottom: 8,
    fontFamily: fonts.bold,
  },
  result: { color: colors.text, fontSize: 14, lineHeight: 20, fontFamily: fonts.regular },
  knowledge: { marginBottom: 10, padding: 12, borderRadius: 12, borderWidth: 1, borderStyle: "dashed", borderColor: colors.border },
  knowledgeNote: { color: colors.muted, fontSize: 12, marginBottom: 6, fontFamily: fonts.regular },
  error: { color: colors.danger, fontSize: 14, fontFamily: fonts.regular },
  inlineError: { marginTop: 12 },
  safety: { gap: 8, marginTop: 12 },
  call: {
    minHeight: 48, justifyContent: "center", backgroundColor: colors.danger,
    borderRadius: 12, paddingVertical: 10, paddingHorizontal: 14,
  },
  callText: { color: colors.onDanger, fontSize: 16, fontFamily: fonts.bold },
  callDetail: { color: colors.onDanger, fontSize: 12, marginTop: 2, fontFamily: fonts.regular },
  safetyNotice: { color: colors.muted, fontSize: 12, lineHeight: 17, marginTop: 4, fontFamily: fonts.regular },
  cta: {
    marginTop: 14,
    backgroundColor: colors.primary,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: "center",
  },
  ctaText: { color: colors.onPrimary, fontFamily: fonts.bold },
  picks: { gap: 6, marginTop: 10 },
  pick: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  pickName: { color: colors.text, fontSize: 15, flexShrink: 1, paddingRight: 12, fontFamily: fonts.regular },
  pickPrice: { color: colors.muted, fontSize: 15, fontFamily: fonts.regular },
  total: { color: colors.primary, fontSize: 26, marginTop: 6, fontFamily: fonts.bold },
  secondary: {
    minHeight: 48, alignItems: "center", justifyContent: "center", marginTop: 6,
  },
  secondaryText: { color: colors.muted, fontSize: 15, fontFamily: fonts.regular },
});
