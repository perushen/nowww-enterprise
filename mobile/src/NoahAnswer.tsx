import { useState } from "react";
import { View, Text, Pressable, StyleSheet, ActivityIndicator, Linking } from "react-native";
import { router } from "expo-router";
import { Feather } from "@expo/vector-icons";
import { colors, fonts } from "./theme";
import { MealPlanView } from "./MealPlanView";
import { PILOT_PROPOSAL_NO_ORDERS, PILOT_PROPOSAL_TAG } from "./pilot-proposal";
import { API_BASE, type NoahAction, type NoahProduct, type NoahProposal } from "./api";
import type { Noah } from "./useNoah";

/** Evidence and quote times are explicit South African local time. */
function noahTime(value: string | number | null | undefined) {
  if (value === null || value === undefined) return "unknown";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "unknown";
  return `${date.toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg", year: "numeric", month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" })} SAST`;
}

/**
 * One of Noah's answers, shown the same way on the home card and the Noah tab
 * (components/agent/noah-thread.tsx on the website): what Noah knows, what it
 * says, the emergency numbers when that is what was asked, a plan, the
 * products, the services it suggests, and the basket to price and confirm.
 */

/**
 * Where a suggestion leads in the app, as lib/noah-links.ts does on the site.
 * The app has no parcel screen yet, so a delivery suggestion is left out
 * rather than sent somewhere that cannot do it.
 */
function openAction(action: NoahAction) {
  const pages = { OPEN_ORDERS: "/orders", OPEN_SUPPORT: "/support", OPEN_MESSAGES: "/messages", OPEN_PROFILE: "/account", OPEN_REWARDS: "/rewards", OPEN_DRIVER: "/driver", OPEN_MERCHANT: "/merchant" } as const;
  if (action.type in pages) { router.push(pages[action.type as keyof typeof pages]); return; }
  if (action.type === "RIDE") {
    const params: Record<string, string> = {};
    if (action.pickupQuery) params.pickup = action.pickupQuery;
    if (action.destinationQuery) params.destination = action.destinationQuery;
    router.push({ pathname: "/ride", params });
  } else {
    router.push("/feed");
  }
}

/**
 * Whether a product can become an order. The server refuses to confirm a
 * basket from a pilot proposal, or with a price the store has not confirmed
 * (lib/agent-commerce.ts), so neither is offered here.
 */
function orderable(p: NoahProduct) {
  return !p.proposalOnly && p.priceConfirmed !== false;
}

/** The server's own words for why a priced basket cannot be ordered. */
const UNCONFIRMED_PRICE =
  "This store hasn't confirmed one of these prices yet, so it can't be ordered. Remove it or try again later.";

export function NoahAnswer({ proposal, turn, noah, latest }: { proposal: NoahProposal; turn: number; noah: Noah; latest: boolean }) {
  const quote = noah.quote?.turn === turn ? noah.quote.quote : null;
  const [draftPicks, setDraftPicks] = useState(() => proposal.picks ?? []);
  const changeQuantity = (productId: string, delta: number) => setDraftPicks(items => items.map(item => item.productId === productId ? { ...item, quantity: Math.max(0, Math.min(20, item.quantity + delta)) } : item));
  const selectedPicks = draftPicks.filter(item => item.quantity > 0);
  // This client has no isolated provider-presentation renderer. Keep sourced
  // research in the web flow, where Google's supplied suggestions are displayed.
  if (proposal.research?.searchSuggestionsHtml) return <View style={styles.summary}>
    <Text style={styles.actionTitle}>Continue your web search</Text>
    <Text style={styles.result}>Open Noah on the web to run this search with its full sources and Google Search suggestions.</Text>
    <Pressable accessibilityRole="link" style={styles.source} onPress={() => void Linking.openURL(`${API_BASE}/agent`)}><Text style={styles.pickButtonText}>Open Noah on the web</Text></Pressable>
  </View>;
  const actions = (proposal.actions ?? []).filter((a) => ["RIDE", "GROCERY", "SHOPPING", "OPEN_ORDERS", "OPEN_SUPPORT", "OPEN_MESSAGES", "OPEN_PROFILE", "OPEN_REWARDS", "OPEN_DRIVER", "OPEN_MERCHANT"].includes(a.type));
  // Noah's picks are offered as a basket only when every one of them can be
  // ordered. A pick that is not among the listed products is left to the
  // server to judge, as it always is at quote and confirm.
  const byId = new Map(proposal.products.map((p) => [p.id, p]));
  const picksOrderable = (proposal.picks ?? []).every((pick) => {
    const product = byId.get(pick.productId);
    return !product || orderable(product);
  });
  return (
    <View>
      {/* A plan shows its own method, step by step, so it is not shown twice. */}
      {proposal.knowledge && !proposal.plan?.recipes?.length && !proposal.recipe ? (
        <View style={styles.knowledge}>
          <Text style={styles.knowledgeNote}>{proposal.knowledgeNote || "From Noah’s general knowledge — not a NOWWW listing."}</Text>
          <Text style={styles.result}>{proposal.knowledge}</Text>
        </View>
      ) : null}
      <Text style={styles.result}>{proposal.reply}</Text>

      {proposal.recipe ? (
        <View style={styles.summary}>
          <Text style={styles.actionTitle}>{proposal.recipe.title}</Text>
          <Text style={styles.actionNotes}>Serves {proposal.recipe.servings} · Cooking guidance</Text>
          {proposal.recipe.ingredients.map((ingredient, index) => (
            <Text key={`ingredient-${index}`} style={styles.result}>{ingredient.amount === null ? "" : `${ingredient.amount} `}{ingredient.unit ? `${ingredient.unit} ` : ""}{ingredient.name}</Text>
          ))}
          {proposal.recipe.steps.map((step, index) => <Text key={`step-${index}`} style={styles.result}>{index + 1}. {step}</Text>)}
          {proposal.recipe.missingIngredients.length ? <Text style={styles.actionNotes}>Not matched to the catalogue: {proposal.recipe.missingIngredients.join(", ")}. Check your pantry or source these separately.</Text> : null}
          <Text style={styles.actionNotes}>Ingredient amounts are recipe guidance. Basket quantities are whole catalogue packs; review sizes, availability and prices before checkout.</Text>
        </View>
      ) : null}

      {latest && proposal.taskState && (proposal.taskState.unresolvedInputs.length > 0 || proposal.taskState.draftActions.length > 0 || ["failed", "cancelled", "confirmed", "partially_completed"].includes(proposal.taskState.status)) ? (
        <View style={styles.summary} accessibilityLiveRegion="polite">
          <Text style={styles.cardLabel}>{({ waiting_input: "Needs your input", researching: "Research", preparing: "Preparing", awaiting_review: "Review needed", submitting: "Submitting", confirmed: "Confirmed", partially_completed: "Partly complete", failed: "Needs attention", cancelled: "Draft cancelled" })[proposal.taskState.status]}</Text>
          <Text style={styles.result}>{proposal.taskState.summary}</Text>
          {proposal.taskState.unresolvedInputs.slice(0, 1).map(item => <Text key={item.key} style={styles.actionNotes}>{item.prompt}</Text>)}
          {proposal.taskState.draftActions.length ? <Text style={styles.actionNotes}>Draft actions need a separate review. This summary does not authorise an order.</Text> : null}
        </View>
      ) : null}
      {proposal.research?.cards.map(card => (
        <View key={card.id} style={styles.summary}>
          <Text style={styles.actionTitle}>{card.title}</Text>
          {card.branch || card.area ? <Text style={styles.actionNotes}>{[card.branch, card.area].filter(Boolean).join(" · ")}</Text> : null}
          {card.openingHours ? <Text style={styles.hours}>Hours: {card.openingHours.status === "unknown" ? "unknown" : card.openingHours.status === "open" ? "open now" : "closed now"} · South Africa time</Text> : null}
          {card.openingHours?.hours?.length ? <Text style={styles.actionNotes}>{card.openingHours.hours.map(hours => `${hours.open}–${hours.close}`).join(", ")}</Text> : null}
          <Text style={styles.result}>{card.text}</Text>
          {card.kind === "branch" ? <Text style={styles.actionNotes}>NOWWW ordering: {card.orderEligibility.status === "requires_review" ? "fresh quote and review required" : card.orderEligibility.status === "unavailable" ? "unavailable" : "needs validation"}. {card.orderEligibility.reason}</Text> : null}
          <Text style={styles.actionNotes}>Retrieved: {card.retrievedAt ? noahTime(card.retrievedAt) : "not retrieved"}. Source updated: {card.asOf ? noahTime(card.asOf) : "unknown"}.</Text>
          {[...new Set([...(card.openingHours?.uncertainty ?? []), ...card.uncertainty])].map(note => <Text key={note} style={styles.actionNotes}>{note}</Text>)}
          {card.sourceUrl && /^https:\/\//i.test(card.sourceUrl) ? <Pressable accessibilityRole="link" accessibilityLabel={`Source for ${card.title}`} style={styles.source} onPress={() => void Linking.openURL(card.sourceUrl!)}><Text style={styles.pickButtonText}>View source</Text></Pressable> : null}
        </View>
      ))}
      {proposal.research?.cards.some(card => card.kind === "branch") ? <Pressable style={styles.source} accessibilityRole="link" onPress={() => router.push("/feed")}><Text style={styles.pickButtonText}>Browse NOWWW listings</Text></Pressable> : null}
      {proposal.research?.sources.map(source => (
        /^https:\/\//i.test(source.url) ? <Pressable key={source.url} style={styles.source} accessibilityRole="link" onPress={() => void Linking.openURL(source.url)}>
          <Text style={styles.pickButtonText}>{source.title}</Text>
          <Text style={styles.actionNotes}>Retrieved {noahTime(source.retrievedAt)} · source updated {source.asOf ? noahTime(source.asOf) : "unknown"}</Text>
          {source.uncertainty.map(note => <Text key={note} style={styles.actionNotes}>{note}</Text>)}
        </Pressable> : null
      ))}

      {/* A safety answer is its numbers. Each button dials the real service;
          sharing a location is on the web and not built here yet. */}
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
        <MealPlanView plan={proposal.plan} busy={noah.loading} onPrice={(items) => void noah.price(turn, items)} />
      ) : null}

      {proposal.products.length ? (
        <View style={styles.picks}>
          {proposal.products.map((p) => (
            <View key={p.id} style={styles.pick}>
              <View style={styles.pickText}>
                <Text style={styles.pickName}>{p.name}</Text>
                {p.merchant ? <Text style={styles.pickMerchant}>{p.merchant}</Text> : null}
                {p.proposalOnly ? <Text style={styles.tag}>{PILOT_PROPOSAL_TAG}</Text> : null}
              </View>
              <View style={styles.pickSide}>
                <Text style={styles.pickPrice}>
                  {Number.isFinite(p.priceCents) ? `R ${(p.priceCents / 100).toFixed(2)}` : ""}
                  {p.priceConfirmed === false ? " (indicative)" : ""}
                </Text>
                {/* Without Noah's picks, each product can be priced on its own.
                    Never from a pilot proposal, which cannot take an order,
                    nor at a price its store has not confirmed. */}
                {!proposal.picks?.length && orderable(p) ? (
                  <Pressable
                    style={styles.pickButton}
                    onPress={() => void noah.price(turn, [{ productId: p.id, quantity: 1 }])}
                    disabled={noah.loading}
                    accessibilityRole="button"
                    accessibilityLabel={`Price ${p.name}`}
                  >
                    <Text style={styles.pickButtonText}>Price this</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          ))}
        </View>
      ) : null}

      {actions.length ? (
        <View style={styles.actions}>
          <Text style={styles.cardLabel}>Suggestions to review</Text>
          {actions.map((action, i) => (
            <Pressable key={i} style={styles.action} onPress={() => openAction(action)} accessibilityRole="button">
              <View style={styles.actionText}>
                <Text style={styles.actionTitle}>{action.title}</Text>
                {action.notes ? <Text style={styles.actionNotes}>{action.notes}</Text> : null}
                {action.destinationQuery ? (
                  <View style={styles.actionPlace}>
                    <Feather name="map-pin" size={12} color={colors.muted} />
                    <Text style={styles.actionNotes}>{action.destinationQuery}</Text>
                  </View>
                ) : null}
              </View>
              <Feather name="arrow-up-right" size={19} color={colors.text} />
            </Pressable>
          ))}
        </View>
      ) : null}

      {/* Nothing here is ordered until the server has priced it and the
          customer has said yes to that price. */}
      {quote ? (
        <>
          <Text style={[styles.cardLabel, styles.quoteLabel]}>{quote.merchant} · collection</Text>
          {quote.items.map((item, i) => <Text key={i} style={styles.result}>{item.quantity} × {item.name} · R {((item.quantity * item.unitCents) / 100).toFixed(2)}</Text>)}
          {quote.deliveryCents ? <Text style={styles.result}>Delivery: R {(quote.deliveryCents / 100).toFixed(2)}</Text> : null}
          <Text style={styles.total}>R {(quote.totalCents / 100).toFixed(2)}</Text>
          <Text style={styles.actionNotes}>Collection · no delivery address assumed. {quote.expiresAt ? `Quote expires ${noahTime(quote.expiresAt)}. ` : ""}Review these items and this total before placing the order. Payment follows separately.</Text>
          {quote.proposalOnly || quote.indicativePricing ? (
            // Said before anyone presses anything: confirming would be refused.
            <Text style={[styles.result, styles.refusal]} accessibilityRole="alert">
              {quote.proposalOnly ? PILOT_PROPOSAL_NO_ORDERS : UNCONFIRMED_PRICE}
            </Text>
          ) : (
            <Pressable style={styles.cta} onPress={() => void noah.place()} disabled={noah.loading} accessibilityRole="button">
              {noah.loading ? <ActivityIndicator color={colors.onPrimary} /> : <Text style={styles.ctaText}>Place this order</Text>}
            </Pressable>
          )}
          <Pressable style={styles.secondary} onPress={noah.decline} disabled={noah.operation === "submit"} accessibilityRole="button">
            <Text style={styles.secondaryText}>Not this</Text>
          </Pressable>
        </>
      ) : proposal.picks?.length && picksOrderable ? (
        <View style={styles.summary}>
          <Text style={styles.actionTitle}>Your basket draft</Text>
          {draftPicks.map(item => (
            <View key={item.productId} style={styles.pick}>
              <Text style={styles.pickName}>{byId.get(item.productId)?.name ?? "Catalogue item"}</Text>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <Pressable style={styles.source} accessibilityRole="button" accessibilityLabel={`Decrease ${byId.get(item.productId)?.name ?? "item"}`} disabled={noah.loading || item.quantity === 0} onPress={() => changeQuantity(item.productId, -1)}><Text style={styles.pickButtonText}>−</Text></Pressable>
                <Text style={styles.result}>{item.quantity}</Text>
                <Pressable style={styles.source} accessibilityRole="button" accessibilityLabel={`Increase ${byId.get(item.productId)?.name ?? "item"}`} disabled={noah.loading || item.quantity === 20} onPress={() => changeQuantity(item.productId, 1)}><Text style={styles.pickButtonText}>+</Text></Pressable>
              </View>
            </View>
          ))}
          <Text style={styles.actionNotes}>Adjust whole packs, then review a fresh quote. No order or payment has been submitted.</Text>
          <Pressable style={styles.cta} onPress={() => void noah.price(turn, selectedPicks)} disabled={noah.loading || !selectedPicks.length} accessibilityRole="button">
            {noah.loading && latest ? <ActivityIndicator color={colors.onPrimary} /> : <Text style={styles.ctaText}>Price this basket</Text>}
          </Pressable>
        </View>
      ) : proposal.picks?.length ? (
        // Noah found the items, but at least one cannot be ordered: say why
        // rather than leave the basket without a button and no reason.
        <Text style={[styles.result, styles.refusal]}>
          {proposal.picks.some((pick) => byId.get(pick.productId)?.proposalOnly) ? PILOT_PROPOSAL_NO_ORDERS : UNCONFIRMED_PRICE}
        </Text>
      ) : proposal.needsClarification && !actions.length ? (
        <Text style={[styles.cardLabel, styles.quoteLabel]}>Tell Noah a little more to continue.</Text>
      ) : null}
      {/* Beside the button that caused it, out of sight otherwise on a long plan. */}
      {latest && (noah.error || noah.requiresOrderCheck) ? (
        <View>
          <Text style={[styles.error, styles.inlineError]} accessibilityLiveRegion="assertive" accessibilityRole="alert">{noah.error || "Check the original request before starting another basket."}</Text>
          {noah.recoveryBlocked ? <Pressable style={styles.source} accessibilityRole="button" onPress={noah.retryRecovery}><Text style={styles.pickButtonText}>Retry recovery check</Text></Pressable> : null}
          {noah.requiresOrderCheck && noah.canCheckOriginal ? <Pressable style={styles.source} accessibilityRole="button" onPress={() => void noah.checkOriginal()} disabled={noah.loading}><Text style={styles.pickButtonText}>Check original request</Text></Pressable> : null}
          {noah.requiresOrderCheck ? <Pressable style={styles.source} accessibilityRole="link" onPress={() => router.push("/orders")}><Text style={styles.pickButtonText}>Check my orders</Text></Pressable> : null}
        </View>
      ) : null}
    </View>
  );
}

export const answerStyles = StyleSheet.create({
  card: {
    marginTop: 16,
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
  },
  error: { color: colors.danger, fontSize: 14, fontFamily: fonts.regular },
});

const styles = StyleSheet.create({
  cardLabel: {
    color: colors.primary,
    fontSize: 11,
    textTransform: "uppercase",
    letterSpacing: 1,
    marginBottom: 8,
    fontFamily: fonts.bold,
  },
  quoteLabel: { marginTop: 14 },
  summary: { marginTop: 12, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.border, gap: 5 },
  source: { minHeight: 44, justifyContent: "center", marginTop: 6 },
  hours: { color: colors.primary, fontSize: 13, fontFamily: fonts.medium },
  refusal: { marginTop: 10, color: colors.warning },
  result: { color: colors.text, fontSize: 14, lineHeight: 20, fontFamily: fonts.regular },
  knowledge: { marginBottom: 10, padding: 12, borderRadius: 12, borderWidth: 1, borderStyle: "dashed", borderColor: colors.border },
  knowledgeNote: { color: colors.muted, fontSize: 12, marginBottom: 6, fontFamily: fonts.regular },
  error: answerStyles.error,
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
    minHeight: 48,
    justifyContent: "center",
    alignItems: "center",
  },
  ctaText: { color: colors.onPrimary, fontFamily: fonts.bold },
  picks: { gap: 10, marginTop: 10 },
  pick: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12 },
  pickText: { flex: 1 },
  pickName: { color: colors.text, fontSize: 15, fontFamily: fonts.regular },
  pickMerchant: { color: colors.muted, fontSize: 12, marginTop: 1, fontFamily: fonts.regular },
  tag: { color: colors.warning, fontSize: 11, marginTop: 2, fontFamily: fonts.medium },
  pickSide: { alignItems: "flex-end", gap: 4 },
  pickPrice: { color: colors.muted, fontSize: 15, fontFamily: fonts.regular },
  pickButton: { minHeight: 36, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: colors.primary, justifyContent: "center" },
  pickButtonText: { color: colors.primary, fontSize: 13, fontFamily: fonts.semibold },
  actions: { marginTop: 14 },
  action: {
    flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56,
    padding: 12, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.bg, marginBottom: 8,
  },
  actionText: { flex: 1 },
  actionTitle: { color: colors.text, fontSize: 15, fontFamily: fonts.medium },
  actionNotes: { color: colors.muted, fontSize: 12, marginTop: 2, fontFamily: fonts.regular },
  actionPlace: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 2 },
  total: { color: colors.primary, fontSize: 26, marginTop: 6, fontFamily: fonts.bold },
  secondary: { minHeight: 48, alignItems: "center", justifyContent: "center", marginTop: 6 },
  secondaryText: { color: colors.muted, fontSize: 15, fontFamily: fonts.regular },
});
