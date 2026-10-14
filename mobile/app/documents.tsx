import { useCallback, useRef, useState } from "react";
import {
  View, Text, Pressable, StyleSheet, ActivityIndicator, ScrollView, RefreshControl, Alert,
} from "react-native";
import { useFocusEffect } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import { colors, fonts } from "../src/theme";
import { currentSession, supabase } from "../src/session";
import { awaitWithSignal, requestSignal, throwIfCancelled } from "../src/request-signal";
import {
  documentChecklist, documentTarget, reportDocument, type DocumentChecklistItem,
} from "../src/api";

/**
 * Submitting an ID or a licence from a phone.
 *
 * This is the most sensitive thing the platform asks anybody for, so three
 * things are deliberate.
 *
 * The bytes go straight from the phone to storage, as the signed-in person.
 * The bucket's own policies are the enforcement -- a path must begin with the
 * uploader's auth id -- so routing the file through this platform's API would
 * put it between somebody and their own folder and prove nothing.
 *
 * The path comes from the server and is never composed here. A client that
 * invents its own path is one that can try to write into somebody else's.
 *
 * And nothing is reported as submitted until the server has confirmed the
 * object is actually in the bucket. An upload that half-failed must not leave
 * a person believing their application is complete.
 */

const MIME: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png",
  heic: "image/heic", heif: "image/heic", webp: "image/webp", pdf: "application/pdf",
};

type DocumentScope = { id: string | null; controller: AbortController };

export default function DocumentsScreen() {
  const [items, setItems] = useState<DocumentChecklistItem[]>([]);
  const [outstanding, setOutstanding] = useState<string[]>([]);
  const [maxBytes, setMaxBytes] = useState(10 * 1024 * 1024);
  const [busyKind, setBusyKind] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const account = useRef<DocumentScope | null>(null);
  const submission = useRef<DocumentScope | null>(null);
  const readRevision = useRef(0);

  const isCurrent = (scope: DocumentScope) =>
    account.current === scope && !scope.controller.signal.aborted;

  const load = useCallback(async () => {
    const scope = account.current;
    if (!scope) return;
    const revision = ++readRevision.current;
    const current = () => account.current === scope && !scope.controller.signal.aborted && revision === readRevision.current;
    setError(null);
    try {
      const data = await documentChecklist(scope.controller.signal);
      if (!current()) return;
      setItems(data.checklist);
      setOutstanding(data.outstanding);
      setMaxBytes(data.maxBytes);
    } catch (e) {
      if (current()) setError(e instanceof Error ? e.message : "Could not load your documents");
    } finally {
      if (current()) setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    let cancelled = false;
    let authRevision = 0;
    const changeAccount = (id: string | null) => {
      if (cancelled || account.current?.id === id) return;
      account.current?.controller.abort();
      account.current = { id, controller: new AbortController() };
      submission.current = null;
      readRevision.current++;
      setItems([]); setOutstanding([]); setMaxBytes(10 * 1024 * 1024);
      setBusyKind(null); setError(null); setLoading(true);
      if (id) void load();
      else { setLoading(false); setError("Sign in to upload your documents."); }
    };
    const subscription = supabase?.auth.onAuthStateChange((_event, session) => {
      authRevision++;
      changeAccount(session?.user.id ?? null);
    });
    const revision = authRevision;
    const initialization = requestSignal();
    void awaitWithSignal(currentSession(), initialization.signal).then(session => {
      if (revision === authRevision) changeAccount(session?.user.id ?? null);
    }).catch(() => { if (revision === authRevision) changeAccount(null); })
      .finally(() => initialization.dispose());
    return () => {
      cancelled = true;
      initialization.cancel(); initialization.dispose();
      subscription?.data.subscription.unsubscribe();
      account.current?.controller.abort();
      account.current = null; submission.current = null;
      readRevision.current++;
    };
  }, [load]));

  async function submit(item: DocumentChecklistItem) {
    const scope = account.current;
    if (!scope?.id || submission.current) return;
    if (!supabase) {
      setError("This build has no storage configured, so nothing can be uploaded.");
      return;
    }
    submission.current = scope;
    setBusyKind(item.id);
    setError(null);
    try {
      const picked = await awaitWithSignal(ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        // Not edited: a cropped or filtered ID is a changed document, and an
        // operator has to see what the person actually holds.
        allowsEditing: false,
        quality: 0.8,
      }), scope.controller.signal);
      if (!isCurrent(scope)) return;
      if (picked.canceled) return;

      const asset = picked.assets[0];
      const extension = (asset.fileName?.split(".").pop() || asset.uri.split(".").pop() || "jpg").toLowerCase();
      const contentType = asset.mimeType || MIME[extension] || "image/jpeg";
      const response = await awaitWithSignal(fetch(asset.uri, { signal: scope.controller.signal }), scope.controller.signal);
      const body = await awaitWithSignal(response.arrayBuffer(), scope.controller.signal);
      if (!isCurrent(scope)) return;
      const sizeBytes = body.byteLength;

      if (sizeBytes > maxBytes) {
        throw new Error(`That file is ${(sizeBytes / 1024 / 1024).toFixed(1)} MB. The limit is ${Math.round(maxBytes / 1024 / 1024)} MB.`);
      }

      // The server decides where it goes, from who is asking.
      const session = await awaitWithSignal(currentSession(), scope.controller.signal);
      if (!isCurrent(scope)) return;
      if (!session || session.user.id !== scope.id) throw new Error("Your account changed. Choose the document again.");
      const target = await documentTarget({ kind: item.id, contentType, sizeBytes }, scope.controller.signal);
      if (!isCurrent(scope)) return;
      throwIfCancelled(scope.controller.signal);

      /**
       * A plain authenticated upload, with the session this app already holds.
       * No signed URL is involved: the server issued a PATH, and the bucket
       * policy is what decides whether this person may write to it. That is
       * the enforcement, so borrowing a signed-URL flow here would add a token
       * and check nothing extra.
       *
       * `upsert: false` so a second attempt cannot quietly overwrite a
       * document already under review.
       */
      const { error: uploadError } = await supabase.storage
        .from(target.bucket)
        .upload(target.storagePath, body, {
          contentType, upsert: false,
          // Storage may acquire auth asynchronously. Pin the person who picked
          // these bytes rather than borrowing a replacement account's session.
          headers: { Authorization: `Bearer ${session.access_token}` },
        });

      if (!isCurrent(scope)) return;

      if (uploadError) throw new Error(uploadError.message);

      // Only now. The server checks the object is really in the bucket before
      // it records anything, so this is the step that makes it submitted.
      await reportDocument({
        kind: item.id,
        contentType,
        sizeBytes,
        storagePath: target.storagePath,
        originalName: asset.fileName || `${item.id}.${extension}`,
      }, scope.controller.signal);

      if (!isCurrent(scope)) return;

      await load();
      if (isCurrent(scope)) Alert.alert("Submitted", `${item.label} has been sent for review.`);
    } catch (e) {
      if (isCurrent(scope)) setError(e instanceof Error ? e.message : "That upload did not go through");
    } finally {
      if (submission.current === scope) submission.current = null;
      if (isCurrent(scope)) setBusyKind(null);
    }
  }

  if (loading) {
    return (
      <View style={[styles.root, styles.centre]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={false} onRefresh={() => void load()} tintColor={colors.primary} />}
    >
      <Text style={styles.sub}>
        Only NOWWW operators reviewing your application can open these.
      </Text>

      {outstanding.length ? (
        <Text style={styles.outstanding}>
          Still needed: {outstanding.join(", ")}
        </Text>
      ) : items.length ? (
        <Text style={styles.done}>Everything required has been submitted.</Text>
      ) : null}

      {error ? (
        <Text style={styles.error} accessibilityLiveRegion="assertive" accessibilityRole="alert">
          {error}
        </Text>
      ) : null}

      {items.map((item) => (
        <View key={item.id} style={styles.card}>
          <View style={styles.rowTop}>
            <Text style={styles.label}>{item.label}</Text>
            {item.required ? <Text style={styles.required}>Required</Text> : null}
          </View>

          {item.uploaded ? (
            <Text style={styles.uploaded}>
              Submitted{item.originalName ? ` · ${item.originalName}` : ""}
            </Text>
          ) : (
            <Text style={styles.muted}>Not submitted yet</Text>
          )}

          <Pressable
            style={[styles.button, busyKind === item.id && styles.busy]}
            onPress={() => void submit(item)}
            disabled={Boolean(busyKind)}
            accessibilityRole="button"
            accessibilityLabel={`${item.uploaded ? "Replace" : "Upload"} ${item.label}`}
          >
            {busyKind === item.id ? (
              <ActivityIndicator color={colors.onPrimary} />
            ) : (
              <Text style={styles.buttonLabel}>{item.uploaded ? "Replace" : "Upload"}</Text>
            )}
          </Pressable>
        </View>
      ))}

      {!items.length && !error ? (
        <Text style={styles.muted}>
          This account is not an application that needs documents.
        </Text>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  centre: { alignItems: "center", justifyContent: "center" },
  content: { padding: 16, gap: 12 },
  sub: { color: colors.muted, fontSize: 13, lineHeight: 19, fontFamily: fonts.regular },
  outstanding: { color: colors.text, fontSize: 14, fontFamily: fonts.semibold },
  done: { color: colors.primary, fontSize: 14, fontFamily: fonts.semibold },
  error: { color: colors.danger, fontSize: 14, fontFamily: fonts.regular },
  card: {
    backgroundColor: colors.surface, borderRadius: 14, padding: 16, gap: 6,
    borderWidth: 1, borderColor: colors.border,
  },
  rowTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  label: { color: colors.text, fontSize: 16, flexShrink: 1, fontFamily: fonts.bold },
  required: { color: colors.muted, fontSize: 11, textTransform: "uppercase", letterSpacing: 1, fontFamily: fonts.regular },
  uploaded: { color: colors.primary, fontSize: 13, fontFamily: fonts.regular },
  muted: { color: colors.muted, fontSize: 13, fontFamily: fonts.regular },
  button: {
    backgroundColor: colors.primary, borderRadius: 12, paddingVertical: 12,
    alignItems: "center", justifyContent: "center", marginTop: 10, minHeight: 48,
  },
  busy: { opacity: 0.7 },
  buttonLabel: { color: colors.onPrimary, fontSize: 15, fontFamily: fonts.bold },
});
