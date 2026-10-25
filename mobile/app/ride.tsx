import { useCallback, useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  TextInput,
  Pressable,
  StyleSheet,
  ActivityIndicator,
  ScrollView,
} from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { colors, fonts } from "../src/theme";
import { confirmRide, quoteRide, searchRidePlaces, type RidePlace, readRideRecoveryReview, requestRideRecoveryReview, type RideQuote, type RideRecoveryReview } from "../src/api";
import * as Location from "expo-location";
import { currentSession, supabase } from "../src/session";
import { awaitWithSignal, requestSignal } from "../src/request-signal";
import { loadRideRecovery, saveRideRecovery, clearRideRecovery } from "../src/ride-recovery";

// Display metadata mirrors lib/ride/products.ts. Fares come only from the API.
const PRODUCTS = [
  { id: "go", name: "nowww Go", capacity: 4 },
  { id: "comfort", name: "nowww Comfort", capacity: 4 },
  { id: "xl", name: "nowww XL", capacity: 6 },
  { id: "black", name: "nowww Black", capacity: 4 },
  { id: "moto", name: "nowww Moto", capacity: 1 },
];

/**
 * Bare place names resolve against the whole world -- "Main Beach" alone can
 * land anywhere -- so a name that does not say where it is gets the province
 * the pilot runs in. One that names a province or the country is left alone.
 */
const NAMES_A_REGION =
  /\b(kwazulu|kzn|natal|gauteng|limpopo|mpumalanga|free state|north west|(northern|eastern|western) cape|south africa)\b/i;
function localised(address: string) {
  return NAMES_A_REGION.test(address) ? address : `${address}, KwaZulu-Natal, South Africa`;
}

export default function RideScreen() {
  // Empty, not an example trip: a prefilled pickup is a pickup somebody
  // confirms without reading, and the fare it prices is for somewhere else.
  const [pickup, setPickup] = useState("");
  const [dropoff, setDropoff] = useState("");
  // The fix behind "Use my location", kept so the pickup is priced from where
  // the phone actually is rather than from its address geocoded back again.
  const [here, setHere] = useState<{ address: string; lat: number; lng: number } | null>(null);
  const [manualPickup, setManualPickup] = useState<RidePlace | null>(null);
  const [manualDropoff, setManualDropoff] = useState<RidePlace | null>(null);
  const [searchField, setSearchField] = useState<"pickup" | "dropoff" | null>(null);
  const [placeResults, setPlaceResults] = useState<RidePlace[]>([]);
  const [locating, setLocating] = useState(false);
  const [loading, setLoading] = useState(false);
  const [quote, setQuote] = useState<RideQuote | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [product, setProduct] = useState("go");
  const [options, setOptions] = useState<RideQuote["options"]>([]);
  const [approved, setApproved] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [identityReady, setIdentityReady] = useState(false);
  const [originalQuoteId, setOriginalQuoteId] = useState<string | null>(null);
  const [recoveryBlocked, setRecoveryBlocked] = useState(false);
  const [checking, setChecking] = useState(false);
  const [reviewState, setReviewState] = useState<RideRecoveryReview["state"] | "REQUEST_UNKNOWN" | null>(null);
  // Only an opaque reference is durable. Never persist the signed fare token,
  // addresses or the customer's approval, and never replay a write on reload.
  const recovery = useRef<string | null>(null);
  const retryIdentity = useRef<(() => void) | null>(null);
  const [now, setNow] = useState(() => Date.now());
  // Native geocoding cannot be aborted. The same identity guard protects it
  // and HTTP replies, including errors and finally blocks from older work.
  const inFlight = useRef<{ kind: "location" | "places" | "quote" | "confirm" | "recover" | "review"; controller: AbortController } | null>(null);
  const account = useRef<string | null | undefined>(undefined);

  const invalidate = useCallback(() => {
    inFlight.current?.controller.abort();
    inFlight.current = null;
    setLoading(false); setLocating(false); setConfirming(false); setChecking(false);
    setQuote(null); setApproved(false); setPlaceResults([]); setSearchField(null);
  }, []);

  function start(kind: "location" | "places" | "quote" | "confirm" | "recover" | "review") {
    if (inFlight.current) return null;
    const work = { kind, controller: new AbortController() };
    inFlight.current = work;
    return { signal: work.controller.signal, current: () => inFlight.current === work,
      finish: () => { if (inFlight.current === work) { inFlight.current = null; setLoading(false); setLocating(false); setConfirming(false); setChecking(false); } } };
  }

  useFocusEffect(useCallback(() => {
    let cancelled = false;
    let identityVersion = 0;
    const changeAccount = async (id: string | null) => {
      if (cancelled) return;
      const version = ++identityVersion;
      if (account.current !== undefined && account.current !== id) {
        invalidate(); setPickup(""); setDropoff(""); setHere(null); setManualPickup(null); setManualDropoff(null); setOptions([]); setError(null);
      }
      account.current = id;
      setIdentityReady(false); setRecoveryBlocked(false);
      recovery.current = null; setOriginalQuoteId(null); setReviewState(null);
      try {
        const marker = id ? await loadRideRecovery(id) : null;
        if (cancelled || identityVersion !== version || account.current !== id) return;
        recovery.current = marker?.quoteId ?? null; setOriginalQuoteId(marker?.quoteId ?? null);
        if (marker) {
          invalidate(); setOptions([]);
          setError("A previous ride confirmation needs checking before another request. Check the original ride or open your orders.");
        } else setError(null);
        setIdentityReady(true);
      } catch {
        if (cancelled || identityVersion !== version || account.current !== id) return;
        setRecoveryBlocked(true);
        setError("We could not read ride recovery storage. Retry the recovery check before continuing.");
      }
    };
    retryIdentity.current = () => { void changeAccount(account.current ?? null); };
    const subscription = supabase?.auth.onAuthStateChange((_event, session) => {
      void changeAccount(session?.user.id ?? null);
    });
    const version = identityVersion;
    const initialization = requestSignal();
    void awaitWithSignal(currentSession(), initialization.signal).then(session => {
      if (identityVersion === version) void changeAccount(session?.user.id ?? null);
    }).catch(() => { if (identityVersion === version) void changeAccount(null); })
      .finally(() => initialization.dispose());
    return () => {
      cancelled = true; retryIdentity.current = null;
      initialization.cancel(); initialization.dispose();
      subscription?.data.subscription.unsubscribe();
      invalidate(); setOptions([]); setIdentityReady(false);
    };
  }, [invalidate]));

  useEffect(() => {
    if (!quote) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [quote]);
  // Opened from Noah's ride suggestion, with the places Noah resolved -- never
  // the customer's whole sentence (lib/noah-links.ts). A new suggestion
  // replaces what was there, and an old fare no longer applies.
  const params = useLocalSearchParams<{ pickup?: string; destination?: string }>();
  const suggested = `${params.pickup ?? ""}\n${params.destination ?? ""}`;
  const seen = useRef("\n");
  useEffect(() => {
    if (suggested === seen.current || confirming || originalQuoteId || recoveryBlocked) return;
    const timer = setTimeout(() => {
      if (inFlight.current?.kind === "confirm") return;
      seen.current = suggested;
      invalidate(); setOptions([]); setHere(null); setManualPickup(null); setManualDropoff(null); setError(null);
      if (typeof params.pickup === "string" && params.pickup.trim()) setPickup(params.pickup.slice(0, 200));
      if (typeof params.destination === "string" && params.destination.trim()) setDropoff(params.destination.slice(0, 200));
    }, 0);
    return () => clearTimeout(timer);
  }, [suggested, params.pickup, params.destination, confirming, originalQuoteId, recoveryBlocked, invalidate]);

  function editRoute(field: "pickup" | "dropoff", value: string) {
    if (inFlight.current?.kind === "confirm" || recovery.current || recoveryBlocked) return;
    invalidate(); setOptions([]); setError(null);
    if (field === "pickup") { setPickup(value); setHere(null); setManualPickup(null); }
    else { setDropoff(value); setManualDropoff(null); }
  }

  async function findPlaces(field: "pickup" | "dropoff") {
    if (!identityReady || !account.current || recovery.current || recoveryBlocked) return;
    const work = start("places"); if (!work) return;
    const owner = account.current;
    const value = field === "pickup" ? pickup : dropoff;
    setLoading(true); setError(null); setPlaceResults([]); setSearchField(field);
    try {
      const places = await searchRidePlaces(value, work.signal);
      if (!work.current() || account.current !== owner) return;
      setPlaceResults(places);
      if (!places.length) setError("No matching address. Include the street and town, then retry.");
    } catch (e) {
      if (work.current()) setError(e instanceof Error ? e.message : "Address search unavailable.");
    } finally { work.finish(); }
  }

  function selectPlace(place: RidePlace) {
    if (inFlight.current || recovery.current || recoveryBlocked) return;
    const field = searchField;
    invalidate(); setOptions([]); setError(null);
    if (field === "pickup") { setPickup(place.address); setHere(null); setManualPickup(place); }
    else if (field === "dropoff") { setDropoff(place.address); setManualDropoff(place); }
    setPlaceResults([]); setSearchField(null);
  }

  /** Fill the pickup from the phone's own position, as an address a driver can read. */
  async function locateMe() {
    if (!identityReady || recovery.current) return;
    const work = start("location"); if (!work) return;
    setLocating(true);
    setError(null);
    setQuote(null);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!work.current()) return;
      if (!permission.granted) {
        throw new Error("Location permission is needed to use where you are as the pickup.");
      }
      const fix = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      if (!work.current()) return;
      const { latitude, longitude } = fix.coords;
      const [found] = await Location.reverseGeocodeAsync({ latitude, longitude }).catch(() => []);
      if (!work.current()) return;
      const street = [found?.streetNumber, found?.street].filter(Boolean).join(" ") || found?.name;
      const parts = [street, found?.district, found?.city ?? found?.subregion].filter(
        (part, i, all): part is string => Boolean(part) && all.indexOf(part) === i,
      );
      if (!parts.length) throw new Error("Could not find an address for where you are. Type the pickup instead.");
      const address = parts.join(", ").slice(0, 200);
      setHere({ address, lat: latitude, lng: longitude }); setManualPickup(null);
      setPickup(address);
      setOptions([]); setApproved(false);
    } catch (e) {
      if (!work.current()) return;
      setError(e instanceof Error ? e.message : "Could not find where you are");
    } finally {
      work.finish();
    }
  }

  async function getQuote() {
    if (!identityReady || recovery.current) return;
    const work = start("quote"); if (!work) return;
    setLoading(true);
    setError(null);
    setQuote(null);
    setApproved(false);
    try {
      const from = here?.address === pickup ? here : manualPickup;
      const to = manualDropoff;
      if (!from || !to || from.address !== pickup || to.address !== dropoff) {
        throw new Error("Search and select a precise pickup and destination before requesting a fare.");
      }
      const priced = await quoteRide({ pickup: from, dropoff: to, productId: product }, work.signal);
      if (!work.current()) return;
      setQuote(priced); setOptions(priced.options); setNow(Date.now());
    } catch (e) {
      if (!work.current()) return;
      // No fare is shown when none was issued. Showing an estimate here is how
      // this screen came to have a hardcoded R89 in the first place.
      setError(e instanceof Error ? e.message : "Could not price that trip");
    } finally {
      work.finish();
    }
  }

  async function book() {
    if (!identityReady || recovery.current || !quote || !approved || quote.expiresAt <= Date.now() || !(quote.availableDrivers > 0)) return;
    const owner = account.current;
    if (!owner) { setError("Sign in again before confirming this ride."); return; }
    if (!quote.id) { setQuote(null); setApproved(false); setError("This fare has no recovery reference. Get a new fare before confirming."); return; }
    const work = start("confirm"); if (!work) return;
    setConfirming(true); setLoading(true); setError(null);
    const quoteId = quote.id;
    try {
      const saved = await awaitWithSignal(saveRideRecovery(owner, quoteId), work.signal);
      if (!work.current()) return;
      recovery.current = saved.quoteId; setOriginalQuoteId(saved.quoteId);
      if (saved.quoteId !== quoteId) {
        setQuote(null); setApproved(false);
        setError("A previous ride confirmation needs checking before another request. Check the original ride.");
        work.finish(); return;
      }
    } catch {
      if (work.current()) {
        setRecoveryBlocked(true); setIdentityReady(false);
        setError("We could not save this ride's recovery reference. Confirmation was not sent. Retry the recovery check before continuing.");
      }
      work.finish(); return;
    }
    try {
      const { bookingId } = await confirmRide(quote.token, work.signal);
      if (!work.current()) return;
      if (bookingId !== `trip_${quoteId}`) throw new Error("The original ride reference could not be verified.");
      await awaitWithSignal(clearRideRecovery(owner, quoteId), work.signal);
      if (!work.current()) return;
      recovery.current = null; setOriginalQuoteId(null); setQuote(null); setApproved(false);
      // A booking is not a payment or a matched General. Checkout continues
      // against the exact original booking without creating another ride.
      router.push({ pathname: "/checkout", params: { bookingId } });
    } catch {
      if (!work.current()) return;
      setQuote(null); setApproved(false); setOptions([]);
      // Even a typed 409/401/403 can race an older request already waiting on
      // its commit lock. A refusal is not proof that the original cannot exist.
      setError("We could not verify confirmation. Check the original ride before starting another request. Payment is not confirmed here.");
    } finally { work.finish(); }
  }

  async function recoverOriginal(requestReview = false) {
    const quoteId = recovery.current; const owner = account.current;
    if (!identityReady || !quoteId || !owner) return;
    const work = start(requestReview ? "review" : "recover"); if (!work) return;
    setChecking(true); setError(null);
    if (requestReview) setReviewState("REQUEST_UNKNOWN");
    try {
      const result = requestReview ? await requestRideRecoveryReview(quoteId, work.signal) : await readRideRecoveryReview(quoteId, work.signal);
      if (!work.current() || account.current !== owner || recovery.current !== quoteId) return;
      setReviewState(result.state);
      if (result.state === "NOT_REQUESTED") {
        setError("The original ride is not visible yet and may still complete. Check again or open your orders. No new request was sent.");
        return;
      }
      if (result.state === "PENDING_REVIEW") return;
      await awaitWithSignal(clearRideRecovery(owner, quoteId), work.signal);
      if (!work.current() || account.current !== owner || recovery.current !== quoteId) return;
      recovery.current = null; setOriginalQuoteId(null); setReviewState(null); setQuote(null); setApproved(false); setOptions([]);
      if (result.state === "BOOKED") router.push({ pathname: "/track", params: { id: result.booking.id } });
      else setError("The previous request was closed before a ride was created. Get a new fare and review it before confirming.");
    } catch {
      if (work.current()) setError(requestReview ? "We could not confirm whether support received this review request. Check the original ride before requesting another review. No new ride was requested." : "We could not verify the original ride yet. Check again or open your orders. No new request was sent.");
    } finally { work.finish(); }
  }

  const blocked = Boolean(originalQuoteId) || recoveryBlocked;
  const ready = identityReady && !blocked && !loading && !locating && !checking && Boolean(here?.address === pickup ? here : manualPickup?.address === pickup ? manualPickup : null) && Boolean(manualDropoff?.address === dropoff);
  const expired = Boolean(quote && quote.expiresAt <= now);
  const canConfirm = Boolean(quote && !expired && quote.availableDrivers > 0);
  const enabled = ready && (!canConfirm || approved);

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={styles.sub}>Safe rides with smart matching.</Text>
      <View style={styles.labelRow}>
        <Text style={styles.label}>Pickup</Text>
        <Pressable
          onPress={() => void locateMe()}
          disabled={blocked || locating || loading || checking}
          accessibilityRole="button"
          accessibilityLabel="Use my location as the pickup"
          hitSlop={12}
        >
          {locating ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <Text style={styles.locate}>Use my location</Text>
          )}
        </Pressable>
      </View>
      <TextInput
        style={styles.input}
        value={pickup}
        onChangeText={value => editRoute("pickup", value)}
        editable={!confirming && !blocked}
        maxLength={200}
        placeholder="e.g. Umkomaas Main Beach"
        placeholderTextColor={colors.muted}
        accessibilityLabel="Pickup"
      />
      <Pressable onPress={() => void findPlaces("pickup")} disabled={blocked || loading || locating || checking || pickup.trim().length < 3} accessibilityRole="button" style={styles.change}>
        <Text style={styles.actionText}>Search / select pickup address</Text>
      </Pressable>
      <Text style={styles.label}>Dropoff</Text>
      <TextInput
        style={styles.input}
        value={dropoff}
        onChangeText={value => editRoute("dropoff", value)}
        editable={!confirming && !blocked}
        maxLength={200}
        placeholder="e.g. Scottburgh Mall"
        placeholderTextColor={colors.muted}
        accessibilityLabel="Dropoff"
      />
      <Pressable onPress={() => void findPlaces("dropoff")} disabled={blocked || loading || locating || checking || dropoff.trim().length < 3} accessibilityRole="button" style={styles.change}>
        <Text style={styles.actionText}>Search / select destination</Text>
      </Pressable>
      {searchField && placeResults.length > 0 ? <View style={styles.recovery}>
        <Text style={styles.label}>Select the precise {searchField === "pickup" ? "pickup" : "destination"}</Text>
        {placeResults.map(place => <Pressable key={place.id} onPress={() => selectPlace(place)} accessibilityRole="button" style={styles.change}>
          <Text style={styles.actionText}>{place.address}</Text>
        </Pressable>)}
      </View> : null}
      <Text style={styles.label}>Choose a ride</Text>
      <View accessibilityLabel="Ride options" style={styles.products}>
        {PRODUCTS.map(item => {
          const fare = options.find(option => option.productId === item.id)?.totalCents;
          return <Pressable key={item.id} accessibilityRole="button" accessibilityState={{ selected: product === item.id, disabled: blocked || loading || locating || checking }}
            disabled={blocked || loading || locating || checking} style={[styles.product, product === item.id && styles.selectedProduct]}
            onPress={() => { if (blocked || product === item.id) return; invalidate(); setProduct(item.id); setError(null); }}>
            <Text style={styles.productName}>{item.name}</Text>
            <Text style={styles.fareDetail}>{item.capacity} {item.capacity === 1 ? "seat" : "seats"}{typeof fare === "number" ? ` · R ${(fare / 100).toFixed(2)}` : ""}</Text>
          </Pressable>;
        })}
      </View>
      {error ? (
        <Text style={styles.error} accessibilityLiveRegion="assertive" accessibilityRole="alert">
          {error}
        </Text>
      ) : null}

      {originalQuoteId || recoveryBlocked ? (
        <View style={styles.recovery}>
          <Text style={styles.fareDetail}>Check the previous confirmation before requesting another ride. This check does not create a booking or charge a payment.</Text>
          {recoveryBlocked ? <Pressable onPress={() => retryIdentity.current?.()} accessibilityRole="button" style={styles.change}><Text style={styles.actionText}>Retry recovery check</Text></Pressable> : null}
          {originalQuoteId ? <Pressable onPress={() => void recoverOriginal()} disabled={!identityReady || loading || checking} accessibilityRole="button" style={styles.change}>{checking ? <ActivityIndicator color={colors.primary} /> : <Text style={styles.actionText}>Check original ride</Text>}</Pressable> : null}
          {originalQuoteId && reviewState === "PENDING_REVIEW" ? <Text style={styles.fareDetail}>Support review is pending. Keep checking the original ride before requesting another one.</Text> : null}
          {originalQuoteId && reviewState === "REQUEST_UNKNOWN" ? <Text style={styles.fareDetail}>The support review status is unknown. Check the original ride to recover its status.</Text> : null}
          {originalQuoteId && (reviewState === null || reviewState === "NOT_REQUESTED") ? <Pressable onPress={() => void recoverOriginal(true)} disabled={!identityReady || loading || checking} accessibilityRole="button" style={styles.change}><Text style={styles.actionText}>Request support review</Text></Pressable> : null}
          <Pressable onPress={() => router.push("/orders")} accessibilityRole="button" style={styles.change}><Text style={styles.actionText}>Open your orders</Text></Pressable>
        </View>
      ) : null}

      {quote ? (
        <View style={styles.fare}>
          {/* The server's number, for this route. Not an estimate, and not this
              app's opinion -- confirming charges exactly this. */}
          <Text style={styles.fareLabel}>Your fare</Text>
          <Text style={styles.fareValue}>R {(quote.totalCents / 100).toFixed(2)}</Text>
          <Text style={styles.fareDetail}>
            {quote.distanceKm.toFixed(1)} km · about {Math.round(quote.durationMin)} min
          </Text>
          <Text style={styles.fareDetail}>{expired ? "This fare has expired. Get a new fare before confirming." : quote.availableDrivers > 0 ? `${quote.availableDrivers} ${quote.availableDrivers === 1 ? "General" : "Generals"} available for this ride.` : "No General is available for this ride. Refresh the fare or choose another ride."}</Text>
          {canConfirm ? <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: approved, disabled: confirming }} disabled={confirming}
            onPress={() => setApproved(value => !value)} style={styles.approval}>
            <Text style={styles.approvalText}>{approved ? "☑" : "☐"} I have checked the pickup, destination and fare.</Text>
          </Pressable> : null}
        </View>
      ) : null}

      <Pressable
        style={[styles.btn, !enabled && styles.btnDisabled]}
        onPress={() => void (canConfirm ? book() : getQuote())}
        disabled={!enabled}
        accessibilityRole="button"
      >
        {loading ? (
          <ActivityIndicator color={colors.onPrimary} />
        ) : (
          <Text style={styles.btnText}>{canConfirm ? "Confirm ride" : quote ? "Refresh fare" : "Get a fare"}</Text>
        )}
      </Pressable>

      {quote ? (
        <Pressable disabled={blocked || loading || locating || checking} onPress={() => { invalidate(); setOptions([]); setError(null); }} accessibilityRole="button" style={styles.change}>
          <Text style={styles.changeText}>Change the trip</Text>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  recovery: { padding: 12, borderColor: colors.border, borderWidth: 1, borderRadius: 12, marginTop: 12 },
  actionText: { color: colors.primary, fontSize: 15, fontFamily: fonts.medium },
  content: { padding: 16, paddingBottom: 110 },
  products: { gap: 8, marginBottom: 14 },
  product: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 12, padding: 12, minHeight: 48 },
  selectedProduct: { borderColor: colors.primary, backgroundColor: colors.intent },
  productName: { color: colors.text, fontSize: 15, fontFamily: fonts.medium },
  approval: { paddingVertical: 12, minHeight: 48, justifyContent: "center" },
  approvalText: { color: colors.text, fontSize: 14, fontFamily: fonts.regular },
  error: { color: colors.danger, fontSize: 14, marginTop: 12, fontFamily: fonts.regular },
  fareDetail: { color: colors.muted, fontSize: 13, marginTop: 4, fontFamily: fonts.regular },
  change: { alignItems: "center", paddingVertical: 14, minHeight: 48, justifyContent: "center" },
  changeText: { color: colors.muted, fontSize: 15, fontFamily: fonts.regular },
  sub: { color: colors.muted, marginBottom: 20, fontFamily: fonts.regular },
  label: { color: colors.muted, marginBottom: 6, fontSize: 13, fontFamily: fonts.regular },
  labelRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  locate: { color: colors.primary, marginBottom: 6, fontSize: 13, fontFamily: fonts.medium },
  input: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    color: colors.text,
    paddingHorizontal: 14,
    height: 48,
    marginBottom: 14,
    fontFamily: fonts.regular,
  },
  fare: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    marginVertical: 8,
  },
  fareLabel: { color: colors.muted, fontSize: 13, fontFamily: fonts.regular },
  fareValue: {
    color: colors.primary,
    fontSize: 28,
    marginTop: 4,
    fontFamily: fonts.extrabold,
  },
  btn: {
    backgroundColor: colors.primary,
    borderRadius: 14,
    height: 52,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 12,
  },
  btnDisabled: { opacity: 0.5 },
  btnText: { color: colors.onPrimary, fontSize: 16, fontFamily: fonts.extrabold },
});
