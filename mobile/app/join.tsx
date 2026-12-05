import { useState } from "react";
import {
  View, Text, TextInput, Pressable, StyleSheet, ActivityIndicator, ScrollView,
} from "react-native";
import { router } from "expo-router";
import { colors, fonts } from "../src/theme";
import { registerAccount } from "../src/api";
import { tidySouthAfricanPhone } from "../src/phone";
import { signIn } from "../src/session";

/**
 * Joining, as a customer, a General or a merchant.
 *
 * One screen rather than the web's three pages. A phone has no room for a
 * separate landing per role, and the fields that differ are one each.
 *
 * NOTHING HERE DECIDES WHAT IS VALID. The server's rules are the rules and its
 * message is what gets shown. The only client-side work is tidying a phone
 * number into the shape the server reads, which is not the same as judging it
 * -- a client rule that disagrees with the server either blocks a number it
 * would have taken or promises one it will refuse. The web flows carry no
 * `+27` regex of their own for exactly this reason, and there is a test
 * keeping it that way.
 *
 * The one thing checked here is the password length, because the server states
 * it as a number and telling somebody after a round trip that eight characters
 * were needed is a worse way to learn it.
 */

type Role = "USER" | "DRIVER" | "VENDOR";

const ROLES: Array<{ id: Role; label: string; blurb: string }> = [
  { id: "USER", label: "Customer", blurb: "Order, ride and track." },
  { id: "DRIVER", label: "General", blurb: "Earn by delivering and driving." },
  { id: "VENDOR", label: "Merchant", blurb: "Sell from your shop." },
];

export default function JoinScreen() {
  const [role, setRole] = useState<Role>("USER");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [city, setCity] = useState("");
  const [password, setPassword] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [vehicle, setVehicle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const needsBusiness = role === "VENDOR";
  const needsVehicle = role === "DRIVER";

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      if (password.length < 8) {
        throw new Error("Use a password of at least 8 characters.");
      }
      await registerAccount({
        name: name.trim(),
        email: email.trim().toLowerCase(),
        phone: tidySouthAfricanPhone(phone),
        city: city.trim(),
        password,
        role,
        ...(needsBusiness ? { businessName: businessName.trim() } : {}),
        ...(needsVehicle ? { vehicle: vehicle.trim() } : {}),
      });

      /**
       * Signing in straight afterwards, so nobody is left at a "now sign in"
       * screen holding a password they just chose. If the account needs an
       * email confirmation this fails, and the message says so rather than
       * pretending the registration did not work.
       */
      try {
        await signIn(email.trim().toLowerCase(), password);
        setPassword("");
        router.replace(role === "USER" ? "/" : "/documents");
      } catch {
        setPassword("");
        setError("Account created. Confirm your email, then sign in from Your account.");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "That account could not be created");
    } finally {
      setBusy(false);
    }
  }

  const ready =
    name.trim().length > 1 && email.includes("@") && phone.trim() && city.trim() &&
    password.length >= 8 &&
    (!needsBusiness || businessName.trim()) &&
    (!needsVehicle || vehicle.trim());

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={styles.heading}>Join NOWWW</Text>

      <View style={styles.roles} accessibilityRole="radiogroup">
        {ROLES.map((r) => (
          <Pressable
            key={r.id}
            onPress={() => setRole(r.id)}
            style={[styles.role, role === r.id && styles.roleOn]}
            accessibilityRole="radio"
            accessibilityState={{ selected: role === r.id }}
          >
            <Text style={[styles.roleLabel, role === r.id && styles.roleLabelOn]}>{r.label}</Text>
            <Text style={styles.roleBlurb}>{r.blurb}</Text>
          </Pressable>
        ))}
      </View>

      <Field label="Your name" value={name} onChange={setName} autoComplete="name" />
      <Field
        label="Email" value={email} onChange={setEmail}
        autoComplete="email" keyboardType="email-address" autoCapitalize="none"
      />
      <Field
        label="Phone" value={phone} onChange={setPhone}
        autoComplete="tel" keyboardType="phone-pad"
        hint="082 123 4567 or +27 82 123 4567 — both work."
      />
      <Field label="City or town" value={city} onChange={setCity} />

      {needsBusiness ? (
        <Field label="Business name" value={businessName} onChange={setBusinessName} />
      ) : null}
      {needsVehicle ? (
        <Field
          label="Vehicle" value={vehicle} onChange={setVehicle}
          hint="Make, model and registration, e.g. Toyota Corolla ND 123-456."
        />
      ) : null}

      <Field
        label="Password" value={password} onChange={setPassword}
        secureTextEntry autoComplete="new-password"
        hint="At least 8 characters."
      />

      {error ? (
        <Text style={styles.error} accessibilityLiveRegion="assertive" accessibilityRole="alert">
          {error}
        </Text>
      ) : null}

      <Pressable
        style={[styles.button, (!ready || busy) && styles.busy]}
        onPress={() => void submit()}
        disabled={!ready || busy}
        accessibilityRole="button"
      >
        {busy ? <ActivityIndicator color={colors.onPrimary} /> : <Text style={styles.buttonLabel}>Create account</Text>}
      </Pressable>

      {role !== "USER" ? (
        <Text style={styles.note}>
          You will be asked for documents before you can start. Only NOWWW operators
          reviewing your application can open them.
        </Text>
      ) : null}
    </ScrollView>
  );
}

function Field(props: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: string;
  secureTextEntry?: boolean;
  autoComplete?: React.ComponentProps<typeof TextInput>["autoComplete"];
  keyboardType?: React.ComponentProps<typeof TextInput>["keyboardType"];
  autoCapitalize?: React.ComponentProps<typeof TextInput>["autoCapitalize"];
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{props.label}</Text>
      <TextInput
        style={styles.input}
        value={props.value}
        onChangeText={props.onChange}
        secureTextEntry={props.secureTextEntry}
        autoComplete={props.autoComplete}
        keyboardType={props.keyboardType}
        autoCapitalize={props.autoCapitalize ?? "sentences"}
        placeholderTextColor={colors.muted}
        accessibilityLabel={props.label}
      />
      {props.hint ? <Text style={styles.hint}>{props.hint}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 14, paddingBottom: 48 },
  heading: { color: colors.text, fontSize: 26, fontFamily: fonts.bold },
  roles: { gap: 8 },
  role: {
    backgroundColor: colors.surface, borderRadius: 12, padding: 14,
    borderWidth: 1, borderColor: colors.border, minHeight: 48,
  },
  roleOn: { borderColor: colors.primary },
  roleLabel: { color: colors.text, fontSize: 16, fontFamily: fonts.bold },
  roleLabelOn: { color: colors.primary, fontFamily: fonts.regular },
  roleBlurb: { color: colors.muted, fontSize: 13, marginTop: 2, fontFamily: fonts.regular },
  field: { gap: 6 },
  label: { color: colors.muted, fontSize: 13, fontFamily: fonts.regular },
  input: {
    backgroundColor: colors.surfaceElevated, color: colors.text, borderRadius: 12,
    paddingHorizontal: 14, paddingVertical: 12, borderWidth: 1, borderColor: colors.border,
    fontSize: 16, minHeight: 48,
    fontFamily: fonts.regular,
  },
  hint: { color: colors.muted, fontSize: 12, fontFamily: fonts.regular },
  error: { color: colors.danger, fontSize: 14, fontFamily: fonts.regular },
  button: {
    backgroundColor: colors.primary, borderRadius: 12, paddingVertical: 14,
    alignItems: "center", justifyContent: "center", marginTop: 8, minHeight: 48,
  },
  busy: { opacity: 0.6 },
  buttonLabel: { color: colors.onPrimary, fontSize: 16, fontFamily: fonts.bold },
  note: { color: colors.muted, fontSize: 12, lineHeight: 18, fontFamily: fonts.regular },
});
