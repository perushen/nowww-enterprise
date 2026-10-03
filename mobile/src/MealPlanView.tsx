import { useState } from "react";
import { View, Text, Pressable, StyleSheet } from "react-native";
import { colors, fonts } from "./theme";
import { PILOT_PROPOSAL_TAG, pilotProposalNote } from "./pilot-proposal";
import type { NoahPick, NoahPlan } from "./api";

/**
 * Noah's meal or shopping-list plan, as the app shows it.
 *
 * The same rules as the website's plan (components/agent/meal-plan.tsx):
 * the method first, labelled as general knowledge; one section per store,
 * because each is its own order; every quantity can be changed; what NOWWW
 * doesn't list is named. A pilot proposal is shown so the plan is complete,
 * with no button, because it cannot take an order.
 *
 * Nothing is ordered here. "Price these items" hands the store's items to the
 * screen's own price-then-confirm flow, so the server sets the price and the
 * customer says yes to it before anything is placed.
 *
 * An item whose price the store has not confirmed stays in the plan, marked,
 * and is left out of what is priced: the server refuses to confirm any basket
 * that holds one (lib/agent-commerce.ts), so including it only led to a
 * refusal after the customer had already said yes.
 */
export function MealPlanView({ plan, onPrice, busy }: {
  plan: NoahPlan;
  onPrice: (items: NoahPick[]) => void;
  busy: boolean;
}) {
  const [quantities, setQuantities] = useState<Record<string, number>>(() =>
    Object.fromEntries(plan.stores.flatMap((s) => s.items.map((i) => [i.productId, i.quantity]))));
  const recipes = plan.recipes ?? [];
  const required = plan.missing.filter((m) => !m.optional);
  const optional = plan.missing.filter((m) => m.optional);
  const change = (id: string, by: number) =>
    setQuantities((q) => ({ ...q, [id]: Math.max(0, Math.min(20, (q[id] ?? 0) + by)) }));

  return (
    <View style={styles.plan} accessibilityLabel={plan.title}>
      <Text style={styles.title}>{plan.title}</Text>
      <Text style={styles.sub}>
        {plan.kind === "list" ? "" : `Worked out for ${plan.people} ${plan.people === 1 ? "person" : "people"}. `}Change any quantity before you price it.
      </Text>

      {recipes.map((recipe) => (
        <View key={recipe.id} style={styles.recipe}>
          <Text style={styles.recipeTitle}>How to make {recipe.title.toLowerCase()}</Text>
          <Text style={styles.sub}>
            Serves {recipe.serves} · prep about {recipe.prepMinutes} min · cooking about {recipe.cookMinutes} min. From Noah’s general knowledge — not a NOWWW listing.
          </Text>
          {recipe.steps.map((step, i) => (
            <View key={step} style={styles.step}>
              <Text style={styles.stepNumber}>{i + 1}.</Text>
              <Text style={styles.stepText}>{step}</Text>
            </View>
          ))}
        </View>
      ))}

      {plan.notes.map((note) => (
        <Text key={note} style={styles.note}>{note}</Text>
      ))}

      {plan.stores.map((store, index) => {
        const wanted = store.items.filter((i) => (quantities[i.productId] ?? 0) > 0);
        const chosen = wanted.filter((i) => !i.indicative);
        const unconfirmed = wanted.length - chosen.length;
        const subtotal = wanted.reduce((sum, i) => sum + quantities[i.productId] * i.unitCents, 0);
        return (
          <View key={store.vendorId} style={styles.store}>
            <Text style={styles.storeName}>
              {plan.stores.length > 1 ? `Store ${index + 1} of ${plan.stores.length}: ` : ""}{store.merchant}
            </Text>
            {store.proposalOnly ? <Text style={styles.tag}>{PILOT_PROPOSAL_TAG}</Text> : null}
            {store.items.map((item) => (
              <View key={item.productId} style={styles.item}>
                <View style={styles.itemText}>
                  <Text style={styles.itemName}>{item.name}</Text>
                  <Text style={styles.itemDetail}>
                    For {item.for.toLowerCase()} · you need {/\d\s*(kg|g|ml|litres?)$/.test(item.need) ? "about " : ""}{item.need}
                    {item.halaalNamed ? " · named halaal by the store" : ""}
                    {!item.sized ? " · check pack size" : ""}
                    {item.indicative ? " · price not confirmed" : ""}
                  </Text>
                </View>
                <View style={styles.stepper}>
                  <Pressable style={styles.stepperButton} onPress={() => change(item.productId, -1)} accessibilityRole="button" accessibilityLabel={`One less ${item.name}`}>
                    <Text style={styles.stepperText}>−</Text>
                  </Pressable>
                  <Text style={styles.quantity} accessibilityLabel={`Quantity of ${item.name}: ${quantities[item.productId] ?? 0}`}>{quantities[item.productId] ?? 0}</Text>
                  <Pressable style={styles.stepperButton} onPress={() => change(item.productId, 1)} accessibilityRole="button" accessibilityLabel={`One more ${item.name}`}>
                    <Text style={styles.stepperText}>+</Text>
                  </Pressable>
                </View>
              </View>
            ))}
            <Text style={styles.subtotal}>Items R {(subtotal / 100).toFixed(2)}</Text>
            {store.proposalOnly ? (
              <Text style={styles.note}>{pilotProposalNote(store.merchant)}</Text>
            ) : (
              <>
              {unconfirmed ? (
                <Text style={styles.note}>
                  {unconfirmed === 1 ? "One item's price is" : `${unconfirmed} items' prices are`} not confirmed by {store.merchant} yet, so {unconfirmed === 1 ? "it is" : "they are"} left out of what you can order.
                </Text>
              ) : null}
              <Pressable
                style={[styles.cta, (!chosen.length || busy) && styles.ctaDisabled]}
                disabled={!chosen.length || busy}
                onPress={() => onPrice(chosen.map((i) => ({ productId: i.productId, quantity: quantities[i.productId] })))}
                accessibilityRole="button"
              >
                <Text style={styles.ctaText}>Price {chosen.length === 1 ? "this item" : `these ${chosen.length} items`}</Text>
              </Pressable>
              </>
            )}
          </View>
        );
      })}

      {required.length ? (
        <View style={styles.missing}>
          <Text style={styles.missingTitle}>Not on NOWWW near you yet</Text>
          {required.map((m) => (
            <Text key={m.item} style={styles.itemDetail}>
              • {m.item} — about {m.need}{m.reason === "halaal_unverified" ? " (none listed as halaal)" : ""}
            </Text>
          ))}
        </View>
      ) : null}
      {optional.length ? (
        <Text style={styles.sub}>Also useful, not listed: {optional.map((m) => m.item.toLowerCase()).join(", ")}.</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  plan: { gap: 10, marginTop: 12 },
  title: { color: colors.text, fontSize: 17, fontFamily: fonts.bold },
  sub: { color: colors.muted, fontSize: 12, lineHeight: 17, fontFamily: fonts.regular },
  recipe: { gap: 6, padding: 12, borderRadius: 12, borderWidth: 1, borderStyle: "dashed", borderColor: colors.border },
  recipeTitle: { color: colors.text, fontSize: 15, fontFamily: fonts.bold },
  step: { flexDirection: "row", gap: 6 },
  stepNumber: { color: colors.muted, fontSize: 14, lineHeight: 20, minWidth: 18, fontFamily: fonts.regular },
  stepText: { color: colors.text, fontSize: 14, lineHeight: 20, flexShrink: 1, fontFamily: fonts.regular },
  note: { color: colors.text, fontSize: 12, lineHeight: 17, padding: 10, borderRadius: 10, backgroundColor: colors.surfaceElevated, fontFamily: fonts.regular },
  store: { gap: 8, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.border },
  storeName: { color: colors.text, fontSize: 15, fontFamily: fonts.bold },
  tag: { color: colors.muted, fontSize: 12, fontFamily: fonts.semibold },
  item: { flexDirection: "row", alignItems: "center", gap: 8 },
  itemText: { flex: 1 },
  itemName: { color: colors.text, fontSize: 14, fontFamily: fonts.semibold },
  itemDetail: { color: colors.muted, fontSize: 12, lineHeight: 16, fontFamily: fonts.regular },
  stepper: { flexDirection: "row", alignItems: "center", gap: 4 },
  stepperButton: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: 10, borderWidth: 1, borderColor: colors.border },
  stepperText: { color: colors.text, fontSize: 18, fontFamily: fonts.regular },
  quantity: { color: colors.text, fontSize: 15, minWidth: 22, textAlign: "center", fontFamily: fonts.regular },
  subtotal: { color: colors.text, fontSize: 14, fontFamily: fonts.bold },
  cta: { marginTop: 4, backgroundColor: colors.primary, borderRadius: 12, paddingVertical: 12, alignItems: "center", minHeight: 48, justifyContent: "center" },
  ctaDisabled: { opacity: 0.5 },
  ctaText: { color: colors.onPrimary, fontFamily: fonts.bold },
  missing: { gap: 2 },
  missingTitle: { color: colors.text, fontSize: 13, fontFamily: fonts.bold },
});
