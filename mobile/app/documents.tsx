import { useCallback, useState } from "react";
import {
  View, Text, Pressable, StyleSheet, ActivityIndicator, ScrollView, RefreshControl, Alert,
} from "react-native";
import { useFocusEffect } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import { colors, fonts } from "../src/theme";
import { supabase } from "../src/session";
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

export default function DocumentsScreen() {
  const [items, setItems] = useState<DocumentChecklistItem[]>([]);
  const [outstanding, setOutstanding] = useState<string[]>([]);
  const [maxBytes, setMaxBytes] = useState(10 * 1024 * 1024);
  const [busyKind, setBusyKind] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const data = await documentChecklist();
      setItems(data.checklist);
      setOutstanding(data.outstanding);
      setMaxBytes(data.maxBytes);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load your documents");
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  async function submit(item: DocumentChecklistItem) {
    if (!supabase) {
      setError("This build has no storage configured, so nothing can be uploaded.");
      return;
    }
    setBusyKind(item.id);
    setError(null);
    try {
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        // Not edited: a cropped or filtered ID is a changed document, and an
        // operator has to see what the person actually holds.
        allowsEditing: false,
        quality: 0.8,
      });
      if (picked.canceled) return;

      const asset = picked.assets[0];
      const extension = (asset.fileName?.split(".").pop() || asset.uri.split(".").pop() || "jpg").toLowerCase();
      const contentType = asset.mimeType || MIME[extension] || "image/jpeg";
      const body = await (await fetch(asset.uri)).arrayBuffer();
      const sizeBytes = body.byteLength;

      if (sizeBytes > maxBytes) {
        throw new Error(`That file is ${(sizeBytes / 1024 / 1024).toFixed(1)} MB. The limit is ${Math.round(maxBytes / 1024 / 1024)} MB.`);
      }

      // The server decides where it goes, from who is asking.
      const target = await documentTarget({ kind: item.id, contentType, sizeBytes });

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
        .upload(target.storagePath, body, { contentType, upsert: false });

      if (uploadError) throw new Error(uploadError.message);

      // Only now. The server checks the object is really in the bucket before
      // it records anything, so this is the step that makes it submitted.
      await reportDocument({
        kind: item.id,
        contentType,
        sizeBytes,
        storagePath: target.storagePath,
        originalName: asset.fileName || `${item.id}.${extension}`,
      });

      await load();
      Alert.alert("Submitted", `${item.label} has been sent for review.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That upload did not go through");
    } finally {
      setBusyKind(null);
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
