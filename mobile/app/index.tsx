import { useState } from "react";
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
import { colors, intents, fonts } from "../src/theme";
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
        {/* nowww.co.za's own words, so the app and the site are one product. */}
        <Text style={styles.h1}>What do you need{"\n"}<Text style={styles.h1Accent}>done?</Text></Text>
        <Text style={styles.sub}>
          Anything. Anytime. Anywhere.{"\n"}You bring the need. Noah brings the solution.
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
              <ActivityIndicator color={colors.onPrimary} />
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

        <View style={styles.grid}>
          {[
            { label: "Feed", route: "/feed" as const },
            { label: "Ride", route: "/ride" as const },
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
  // nowww.co.za's heading: medium weight, tight tracking, "done?" in teal.
  h1: {
    color: colors.text,
    fontSize: 40,
    letterSpacing: -2,
    lineHeight: 44,
    marginTop: 8,
    fontFamily: fonts.medium,
  },
  h1Accent: { color: colors.primary, fontFamily: fonts.regular },
  sub: {
    color: colors.muted,
    marginTop: 12,
    marginBottom: 24,
    fontSize: 15,
    lineHeight: 22,
    fontFamily: fonts.regular,
  },
  inputRow: {
    flexDirection: "row",
    gap: 8,
    backgroundColor: colors.surfaceElevated,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 6,
    paddingLeft: 14,
  },
  input: { flex: 1, color: colors.text, height: 44, fontSize: 16, fontFamily: fonts.regular },
  send: {
    backgroundColor: colors.primary,
    borderRadius: 12,
    paddingHorizontal: 16,
    justifyContent: "center",
    minWidth: 56,
    alignItems: "center",
  },
  sendDisabled: { opacity: 0.5 },
  sendText: { color: colors.onPrimary, fontFamily: fonts.bold },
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
  chipText: { color: colors.muted, fontSize: 12, maxWidth: 200, fontFamily: fonts.regular },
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
  tileText: { color: colors.text, fontSize: 16, fontFamily: fonts.bold },
});
