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
import { confirmRide, quoteRide, searchRidePlaces, readNativeConfirmation, nativeInitialRejection, type RidePlace, type RideQuote } from "../src/api";
import * as Location from "expo-location";
import { currentSession, supabase } from "../src/session";
import { awaitWithSignal, requestSignal } from "../src/request-signal";
import { loadNativeRecovery, reserveNativeRecovery, clearNativeRecovery } from "../src/noah-recovery";

// Display metadata mirrors the active entries in lib/ride/products.ts. Fares come only from the API.
const PRODUCTS = [
  { id: "go", name: "nowww Go", capacity: 4 },
  { id: "comfort", name: "nowww Comfort", capacity: 4 },
  { id: "xl", name: "nowww XL", capacity: 6 },
];

type Field = "pickup" | "dropoff";
type Point = { address: string; lat: number; lng: number };

export default function RideScreen() {
  // Empty, not an example trip: a prefilled pickup is a pickup somebody
  // confirms without reading, and the fare it prices is for somewhere else.
  const [pickup, setPickup] = useState("");
  const [dropoff, setDropoff] = useState("");
  // The fix behind "Use my location", kept so the pickup is priced from where
  // the phone actually is rather than from its address geocoded back again.
  const [here, setHere] = useState<Point | null>(null);
  const [destination, setDestination] = useState<Point | null>(null);
  const [matches, setMatches] = useState<{ field: Field; places: RidePlace[] } | null>(null);
  const [locating, setLocating] = useState(false);
  const [pickupNotice, setPickupNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [quote, setQuote] = useState<RideQuote | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [product, setProduct] = useState("go");
  const [options, setOptions] = useState<RideQuote["options"]>([]);
  const [approved, setApproved] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [identityReady, setIdentityReady] = useState(false);
  const recoveryRef=useRef<{ready:boolean;quoteId:string|null}>({ready:false,quoteId:null});
  const [recovery,setRecovery]=useState(recoveryRef.current);
  const publishRecovery=useCallback((ready:boolean,quoteId:string|null)=>{const value={ready,quoteId};recoveryRef.current=value;setRecovery(value);},[]);
  const [now, setNow] = useState(() => Date.now());
  // Native geocoding cannot be aborted. The same identity guard protects it
  // and HTTP replies, including errors and finally blocks from older work.
  const inFlight = useRef<{ kind: "location" | "places" | "quote" | "confirm" | "recover"; controller: AbortController } | null>(null);
  const account = useRef<string | null | undefined>(undefined);

  const invalidate = useCallback(() => {
    inFlight.current?.controller.abort();
    inFlight.current = null;
    setLoading(false); setLocating(false); setConfirming(false);
    setQuote(null); setApproved(false); setMatches(null); setPickupNotice(null);
  }, []);

  function start(kind: "location" | "places" | "quote" | "confirm" | "recover") {
    if (inFlight.current) return null;
    const work = { kind, controller: new AbortController() };
    inFlight.current = work;
    return { signal: work.controller.signal, current: () => inFlight.current === work,
      finish: () => { if (inFlight.current === work) { inFlight.current = null; setLoading(false); setLocating(false); setConfirming(false); } } };
  }

  useFocusEffect(useCallback(() => {
    let cancelled = false;
    let identityVersion = 0,readGeneration=0,started=false;
    const changeAccount = (id: string | null) => {
      if (cancelled) return;
      const changed=account.current!==id;
      if(started&&!changed)return;
      started=true;
      if (account.current !== undefined && changed) {
        invalidate(); setPickup(""); setDropoff(""); setHere(null); setDestination(null); setOptions([]); setError(null);
      }
      account.current = id;
      const generation=++readGeneration;
      publishRecovery(false,null);setIdentityReady(true);
      if(!id){publishRecovery(true,null);return;}
      void loadNativeRecovery(id,"transport").then(marker=>{
        if(cancelled||readGeneration!==generation||account.current!==id)return;
        publishRecovery(true,marker?.quoteId??null);
        if(marker)setError("A previous ride or parcel request needs checking before another confirmation.");
      }).catch(()=>{
        if(!cancelled&&readGeneration===generation&&account.current===id){publishRecovery(false,null);setError("Request recovery is unavailable. Retry the recovery check before continuing.");}
      });
    };
    const subscription = supabase?.auth.onAuthStateChange((_event, session) => {
      identityVersion += 1;
      changeAccount(session?.user.id ?? null);
    });
    const version = identityVersion;
    const initialization = requestSignal();
    void awaitWithSignal(currentSession(), initialization.signal).then(session => {
      if (identityVersion === version) changeAccount(session?.user.id ?? null);
    }).catch(() => { if (identityVersion === version) changeAccount(null); })
      .finally(() => initialization.dispose());
    return () => {
      cancelled = true;
      initialization.cancel(); initialization.dispose();
      subscription?.data.subscription.unsubscribe();
      invalidate(); setOptions([]); setIdentityReady(false);publishRecovery(false,null);
    };
  }, [invalidate,publishRecovery]));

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
    if (suggested === seen.current || confirming) return;
    const timer = setTimeout(() => {
      if (inFlight.current?.kind === "confirm") return;
      seen.current = suggested;
      invalidate(); setOptions([]); setHere(null); setDestination(null); setError(null);
      if (typeof params.pickup === "string" && params.pickup.trim()) setPickup(params.pickup.slice(0, 200));
      if (typeof params.destination === "string" && params.destination.trim()) setDropoff(params.destination.slice(0, 200));
    }, 0);
    return () => clearTimeout(timer);
  }, [suggested, params.pickup, params.destination, confirming, invalidate]);

  function editRoute(field: "pickup" | "dropoff", value: string) {
    if (inFlight.current?.kind === "confirm") return;
    invalidate(); setOptions([]); setError(null);
    if (field === "pickup") { setPickup(value); setHere(null); }
    else { setDropoff(value); setDestination(null); }
  }

  async function findPlaces(field: Field) {
    const work = start("places");
    if (!work) return;
    setLoading(true); setError(null); setMatches(null); setPickupNotice(null);
    try {
      const places = await searchRidePlaces(field === "pickup" ? pickup : dropoff, work.signal);
      if (!work.current()) return;
      if (places.length) setMatches({ field, places });
      else setError("No matching address. Try a street or landmark and town.");
    } catch (e) {
      if (work.current()) setError(e instanceof Error ? e.message : "Address search unavailable.");
    } finally { work.finish(); }
  }

  function selectPlace(field: Field, place: RidePlace) {
    if (inFlight.current || matches?.field !== field) return;
    invalidate(); setOptions([]); setError(null);
    if (field === "pickup") { setHere(place); setPickup(place.address); }
    else { setDestination(place); setDropoff(place.address); }
  }

  /** Fill the pickup from the phone's own position, as an address a driver can read. */
  async function locateMe() {
    const work = start("location"); if (!work) return;
    setLocating(true); setMatches(null); setPickupNotice(null);
    setError(null);
    setQuote(null);
    let deadline: ReturnType<typeof requestSignal> | undefined;
    try {
      // Keep the OS permission prompt outside the GPS deadline.
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!work.current()) return;
      if (!permission.granted) {
        setPickupNotice("Location is off. Type your pickup instead.");
        return;
      }
      // Expo's native calls keep running after the screen stops waiting.
      // Bound both calls together, and discard their late results.
      deadline = requestSignal(work.signal);
      const fix = await awaitWithSignal(
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }), deadline.signal,
      );
      if (!work.current()) return;
      const { latitude, longitude } = fix.coords;
      const [found] = await awaitWithSignal(
        Location.reverseGeocodeAsync({ latitude, longitude }).catch(() => []), deadline.signal,
      );
      if (!work.current()) return;
      const street = [found?.streetNumber, found?.street].filter(Boolean).join(" ") || found?.name;
      const parts = [street, found?.district, found?.city ?? found?.subregion].filter(
        (part, i, all): part is string => Boolean(part) && all.indexOf(part) === i,
      );
      if (!parts.length) {
        setPickupNotice("No pickup address was found here. Type your pickup instead.");
        return;
      }
      const address = parts.join(", ").slice(0, 200);
      setHere({ address, lat: latitude, lng: longitude });
      setPickup(address);
      setOptions([]); setApproved(false);
    } catch {
      if (!work.current()) return;
      setPickupNotice(deadline?.signal.aborted
        ? "Finding your location took too long. Type your pickup instead."
        : "Could not use your location. Type your pickup instead.");
    } finally {
      deadline?.dispose();
      work.finish();
    }
  }

  async function getQuote() {
    const owner=account.current;
    if(!owner){setError("Sign in before reviewing a fare.");return;}
    if (!here||!destination||!recoveryRef.current.ready||recoveryRef.current.quoteId) return;
    const work = start("quote"); if (!work) return;
    setLoading(true);
    setError(null);
    setQuote(null);
    setApproved(false);
    try {
      let marker;
      try{marker=await awaitWithSignal(loadNativeRecovery(owner,"transport"),work.signal);}
      catch(e){if(work.current())publishRecovery(false,null);throw e;}
      if(!work.current())return;
      if(marker){publishRecovery(true,marker.quoteId);setError("A previous request needs checking before another fare.");return;}
      const priced = await quoteRide({ pickup: here, dropoff: destination, productId: product },owner,work.signal);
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
    const owner=account.current;
    if (!owner||!recoveryRef.current.ready||recoveryRef.current.quoteId||!quote || !approved || quote.expiresAt <= Date.now() || !(quote.availableDrivers > 0)) return;
    const work = start("confirm"); if (!work) return;
    setConfirming(true);setLoading(true);setError(null);
    let reserved=false,confirmed=false;
    try {
      const saved=await awaitWithSignal(reserveNativeRecovery(owner,"transport",quote.id,work.current),work.signal);
      if(!work.current())return;
      publishRecovery(true,saved.marker.quoteId);
      if(!saved.acquired){setQuote(null);setApproved(false);setError("A previous request needs checking before another confirmation.");return;}
      reserved=true;
      const result=await confirmRide(quote.token,quote.id,owner,work.signal);
      if(!work.current())return;
      confirmed=true;
      const persisted=await readNativeConfirmation(quote.id,owner,"transport",work.signal);
      if(!work.current()||persisted.id!==result.bookingId)return;
      await awaitWithSignal(clearNativeRecovery(owner,"transport",quote.id,work.current),work.signal);
      if(!work.current())return;
      publishRecovery(true,null);setQuote(null);setApproved(false);
      router.push({ pathname:"/checkout",params:{bookingId:result.bookingId} });
    } catch(e) {
      if(!work.current())return;
      setQuote(null);setApproved(false);
      if(!reserved){publishRecovery(false,null);setError("The recovery reference could not be saved. No confirmation was sent. Retry recovery.");}
      else if(!confirmed&&nativeInitialRejection(e)){
        try{
          await awaitWithSignal(clearNativeRecovery(owner,"transport",quote.id,work.current),work.signal);
          if(work.current()){publishRecovery(true,null);setError(e instanceof Error?e.message:"Request rejected. Review a new fare.");}
        }catch{if(work.current())setError("The original recovery reference could not be cleared. Check your request.");}
      }else setError("We could not verify the original request. Check your request before confirming another. Payment is not confirmed here.");
    } finally { work.finish(); }
  }

  async function checkOriginal(){
    const owner=account.current;
    if(!owner)return;
    const work=start("recover");if(!work)return;
    setLoading(true);setError(null);
    try{
      const marker=await awaitWithSignal(loadNativeRecovery(owner,"transport"),work.signal);
      if(!work.current())return;
      publishRecovery(true,marker?.quoteId??null);
      if(!marker)return;
      const booking=await readNativeConfirmation(marker.quoteId,owner,"transport",work.signal);
      if(!work.current())return;
      await awaitWithSignal(clearNativeRecovery(owner,"transport",marker.quoteId,work.current),work.signal);
      if(!work.current())return;
      publishRecovery(true,null);setQuote(null);setApproved(false);
      router.push({pathname:"/track",params:{id:booking.id}});
    }catch{
      if(work.current())setError("The original request could not be verified yet. Check again or open Orders. No new request was sent.");
    }finally{work.finish();}
  }

  const missingPoint: Field | null = !here ? "pickup" : !destination ? "dropoff" : null;
  const query = missingPoint === "pickup" ? pickup : dropoff;
  const ready = identityReady && recovery.ready && !recovery.quoteId && !loading && !locating && (!missingPoint || query.trim().length >= 3);
  const findLabel = missingPoint === "pickup" ? "Find pickup" : "Find destination";
  const expired = Boolean(quote && quote.expiresAt <= now);
  const canConfirm = Boolean(quote && !expired && quote.availableDrivers > 0);
  const enabled = ready && (!canConfirm || approved);

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={styles.sub}>Safe rides with smart matching.</Text>
      {identityReady&&(!recovery.ready||!!recovery.quoteId)?<View style={styles.fare}>
        <Text style={styles.fareDetail}>{recovery.quoteId?"An original ride or parcel request needs checking before you can confirm another.":"Request recovery is unavailable."}</Text>
        <Pressable accessibilityRole="button" disabled={loading} style={styles.change} onPress={()=>void checkOriginal()}><Text style={styles.changeText}>{recovery.quoteId?"Check original request":"Retry recovery check"}</Text></Pressable>
        <Pressable accessibilityRole="button" style={styles.change} onPress={()=>router.push("/orders")}><Text style={styles.changeText}>View Orders</Text></Pressable>
      </View>:null}
      <View style={styles.labelRow}>
        <Text style={styles.label}>Pickup</Text>
        <Pressable
          onPress={() => void locateMe()}
          disabled={locating || loading}
          accessibilityRole="button"
          accessibilityLabel={locating ? "Finding your pickup location" : "Use my location as the pickup"}
          accessibilityState={{ disabled: locating || loading, busy: locating }}
          hitSlop={12}
        >
          <Text style={styles.locate}>{locating ? "Finding pickup…" : "Use my location"}</Text>
        </Pressable>
      </View>
      <TextInput
        style={styles.input}
        value={pickup}
        onChangeText={value => editRoute("pickup", value)}
        editable={!confirming}
        maxLength={200}
        placeholder="e.g. Umkomaas Main Beach"
        placeholderTextColor={colors.muted}
        accessibilityLabel="Pickup"
      />
      {pickupNotice ? (
        <Text style={styles.pickupNotice} accessibilityLiveRegion="assertive" accessibilityRole="alert">
          {pickupNotice}
        </Text>
      ) : null}
      <Text style={styles.label}>Dropoff</Text>
      <TextInput
        style={styles.input}
        value={dropoff}
        onChangeText={value => editRoute("dropoff", value)}
        editable={!confirming}
        maxLength={200}
        placeholder="e.g. Scottburgh Mall"
        placeholderTextColor={colors.muted}
        accessibilityLabel="Dropoff"
      />
      <Text style={styles.label}>Choose a ride</Text>
      <View accessibilityLabel="Ride options" style={styles.products}>
        {PRODUCTS.map(item => {
          const fare = options.find(option => option.productId === item.id)?.totalCents;
          return <Pressable key={item.id} accessibilityRole="button" accessibilityState={{ selected: product === item.id, disabled: loading || locating }}
            disabled={loading || locating} style={[styles.product, product === item.id && styles.selectedProduct]}
            onPress={() => { if (product === item.id) return; invalidate(); setProduct(item.id); setError(null); }}>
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

      {quote ? (
        <View style={styles.fare}>
          {/* The server's number, for this route. Not an estimate, and not this
              app's opinion -- confirming charges exactly this. */}
          <Text style={styles.fareLabel}>Your fare</Text>
          {quote.testMode?<Text style={styles.fareDetail}>Test fare · no real payment</Text>:null}
          <Text style={styles.fareValue}>R {(quote.totalCents / 100).toFixed(2)}</Text>
          <Text style={styles.fareDetail}>
            {quote.distanceKm.toFixed(1)} km · about {Math.round(quote.durationMin)} min
          </Text>
          <Text style={styles.fareDetail}>{expired ? "This fare has expired. Get a new fare before confirming." : quote.availableDrivers > 0 ? `${quote.availableDrivers} ${quote.availableDrivers === 1 ? "Admiral" : "Admirals"} available for this ride.` : "No Admiral is available for this ride. Refresh the fare or choose another ride."}</Text>
          {canConfirm ? <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: approved, disabled: confirming }} disabled={confirming}
            onPress={() => setApproved(value => !value)} style={styles.approval}>
            <Text style={styles.approvalText}>{approved ? "☑" : "☐"} I have checked the pickup, destination and fare.</Text>
          </Pressable> : null}
        </View>
      ) : null}

      {matches && (
        <View style={styles.products}>
          <Text style={styles.label}>Choose your {matches.field === "pickup" ? "pickup" : "destination"}</Text>
          {matches.places.map(place => (
            <Pressable key={place.id} accessibilityRole="button" style={styles.product}
              onPress={() => selectPlace(matches.field, place)}>
              <Text style={styles.productName}>{place.address}</Text>
            </Pressable>
          ))}
        </View>
      )}

      <Pressable
        style={[styles.btn, !enabled && styles.btnDisabled]}
        onPress={() => void (missingPoint ? findPlaces(missingPoint) : canConfirm ? book() : getQuote())}
        disabled={!enabled}
        accessibilityRole="button"
      >
        {loading ? (
          <ActivityIndicator color={colors.onPrimary} />
        ) : (
          <Text style={styles.btnText}>{missingPoint ? findLabel : canConfirm ? "Confirm ride" : quote ? "Refresh fare" : "Get a fare"}</Text>
        )}
      </Pressable>

      {quote ? (
        <Pressable disabled={loading || locating} onPress={() => { invalidate(); setOptions([]); setError(null); }} accessibilityRole="button" style={styles.change}>
          <Text style={styles.changeText}>Change the trip</Text>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, paddingBottom: 110 },
  products: { gap: 8, marginBottom: 14 },
  product: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 12, padding: 12, minHeight: 48 },
  selectedProduct: { borderColor: colors.primary, backgroundColor: colors.intent },
  productName: { color: colors.text, fontSize: 15, fontFamily: fonts.medium },
  approval: { paddingVertical: 12, minHeight: 48, justifyContent: "center" },
  approvalText: { color: colors.text, fontSize: 14, fontFamily: fonts.regular },
  error: { color: colors.danger, fontSize: 14, marginTop: 12, fontFamily: fonts.regular },
  pickupNotice: { color: colors.danger, fontSize: 14, marginTop: -6, marginBottom: 14, fontFamily: fonts.regular },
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
