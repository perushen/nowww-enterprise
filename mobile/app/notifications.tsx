import { useCallback, useState } from "react";
import {
  View, Text, FlatList, Pressable, StyleSheet, RefreshControl, ActivityIndicator,
} from "react-native";
import { router, useFocusEffect } from "expo-router";
import { colors, fonts } from "../src/theme";
import { ApiError } from "../src/request";
import {
  markNotificationRead, notifications, whoAmI, type InboxNotification,
} from "../src/api";
import { notificationRoute } from "../src/notification-route";

/**
 * Your alerts, and where each one leads.
 *
 * A push carries fixed, generic text and nothing else (lib/push/transports.ts),
 * so the lock screen and the push provider learn nothing. Tapping one opens
 * this list, read over the signed-in session, and each alert opens the screen
 * the website's bell would: a store update opens the customer's order for a
 * customer and the store console for a store (src/notification-route.ts).
 */

function when(createdAt: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(createdAt).getTime()) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return new Date(createdAt).toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric" });
}

export default function NotificationsScreen() {
  const [items, setItems] = useState<InboxNotification[]>([]);
  const [role, setRole] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [signedOut, setSignedOut] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      // The role decides where an alert leads, and is the server's to say.
      const [inbox, me] = await Promise.all([notifications(30), whoAmI().catch(() => null)]);
      setItems(inbox.notifications);
      if (me) setRole(me.user.role);
      setSignedOut(false);
      setError(null);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setSignedOut(true);
      else setError(e instanceof Error ? e.message : "Your alerts could not be loaded");
    } finally {
      setLoaded(true);
    }
  }, []);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  function open(n: InboxNotification) {
    if (!n.read) {
      setItems((list) => list.map((x) => (x.id === n.id ? { ...x, read: true } : x)));
      void markNotificationRead(n.id).catch(() => undefined);
    }
    const route = notificationRoute(n, role);
    if (route) router.push(route);
  }

  if (!loaded) {
    return (
      <View style={[styles.root, styles.centre]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  if (signedOut) {
    return (
      <View style={[styles.root, styles.list]}>
        <View style={styles.card}>
          <Text style={styles.title}>Your alerts</Text>
          <Text style={styles.body}>Sign in to see updates about your orders, your store or your jobs.</Text>
          <Pressable style={styles.primary} onPress={() => router.push("/account")} accessibilityRole="button">
            <Text style={styles.primaryText}>Sign in</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <FlatList
      style={styles.root}
      contentContainerStyle={styles.list}
      data={items}
      keyExtractor={(n) => n.id}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => { setRefreshing(true); void load().finally(() => setRefreshing(false)); }}
          tintColor={colors.primary}
        />
      }
      ListHeaderComponent={error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
      ListEmptyComponent={error ? null : <Text style={styles.empty}>No alerts yet.</Text>}
      renderItem={({ item }) => {
        const leads = notificationRoute(item, role) !== null;
        return (
          <Pressable
            style={[styles.card, !item.read && styles.unread]}
            onPress={() => open(item)}
            disabled={!leads && item.read}
            accessibilityRole={leads ? "link" : "text"}
            accessibilityState={{ selected: !item.read }}
          >
            <Text style={item.read ? styles.titleRead : styles.title}>{item.title}</Text>
            <Text style={styles.body}>{item.body}</Text>
            <Text style={styles.meta}>{when(item.createdAt)}</Text>
          </Pressable>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  centre: { alignItems: "center", justifyContent: "center" },
  list: { padding: 16, gap: 10, flexGrow: 1 },
  card: {
    backgroundColor: colors.surface, borderRadius: 14, borderWidth: 1, borderColor: colors.border,
    padding: 14, gap: 4,
  },
  unread: { borderColor: colors.primary, backgroundColor: colors.intent },
  title: { color: colors.text, fontSize: 15, fontFamily: fonts.semibold },
  titleRead: { color: colors.muted, fontSize: 15, fontFamily: fonts.medium },
  body: { color: colors.muted, fontSize: 13, lineHeight: 19, fontFamily: fonts.regular },
  meta: { color: colors.muted, fontSize: 11, fontFamily: fonts.regular },
  empty: { color: colors.muted, textAlign: "center", marginTop: 40, fontFamily: fonts.regular },
  error: { color: colors.danger, fontSize: 14, marginBottom: 8, fontFamily: fonts.regular },
  primary: {
    marginTop: 10, backgroundColor: colors.primary, borderRadius: 12, minHeight: 48,
    alignItems: "center", justifyContent: "center",
  },
  primaryText: { color: colors.onPrimary, fontSize: 15, fontFamily: fonts.bold },
});
