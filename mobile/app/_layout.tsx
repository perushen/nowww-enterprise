/**
 * Imported for what they do on load, here because this is the module every
 * launch evaluates. The OS can relaunch the app in the background to deliver a
 * location fix or a notification without any screen being opened; the driver
 * task and the notification handler have to be registered by then, and only
 * the screens imported them before.
 */
import "../src/location";
import "../src/push";
import { useEffect } from "react";
import { Tabs, router } from "expo-router";
import { Platform, Text } from "react-native";
import * as Notifications from "expo-notifications";
import { StatusBar } from "expo-status-bar";
import { Feather } from "@expo/vector-icons";
import { colors, fonts, material, scheme } from "../src/theme";
import { AppHeader, NoahMark, Tile } from "../src/chrome";
import { whoAmI } from "../src/api";
import { useFonts } from "@expo-google-fonts/outfit/useFonts";
import { Outfit_400Regular } from "@expo-google-fonts/outfit/400Regular";
import { Outfit_500Medium } from "@expo-google-fonts/outfit/500Medium";
import { Outfit_600SemiBold } from "@expo-google-fonts/outfit/600SemiBold";
import { Outfit_700Bold } from "@expo-google-fonts/outfit/700Bold";
import { Outfit_800ExtraBold } from "@expo-google-fonts/outfit/800ExtraBold";

/**
 * Where a tapped notification lands: the alerts inbox, or a General's jobs.
 *
 * A push carries fixed, generic text and no data at all — not the message, not
 * who sent it, not which order it belongs to. That is the point: the push
 * provider and the lock screen learn nothing, and the signed-in app fetches the
 * content over its own session. So a tap opens the inbox, which lists what
 * arrived and opens each alert where the website's bell would: a store update
 * opens the customer's order for a customer, and the console for the store
 * (src/notification-route.ts).
 *
 * Both a tap while the app runs and the tap that launched it. Not on the web,
 * where there is no notification to tap and the module has no "last response".
 */
function PushTapRouter() {
  useEffect(() => {
    if (Platform.OS === "web") return;
    const open = (response: Notifications.NotificationResponse | null) => {
      if (!response || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
      try { Notifications.clearLastNotificationResponse(); } catch { /* nothing to clear */ }
      // A General's pushes are offers that lapse in seconds, so they go
      // straight to the job screen rather than through the inbox.
      void whoAmI()
        .then(({ user }) => router.push(user.role === "DRIVER" ? "/driver" : "/notifications"))
        .catch(() => router.push("/notifications"));
    };
    try { open(Notifications.getLastNotificationResponse()); } catch { /* unavailable on this platform */ }
    const tapped = Notifications.addNotificationResponseReceivedListener(open);
    return () => tapped.remove();
  }, []);
  return null;
}

export default function RootLayout() {
  // nowww.co.za's typeface. Nothing is drawn until it has loaded (or failed,
  // in which case the system font stands in), so no screen flashes in the
  // wrong face first.
  const [fontsLoaded, fontError] = useFonts({
    Outfit_400Regular, Outfit_500Medium, Outfit_600SemiBold, Outfit_700Bold, Outfit_800ExtraBold,
  });
  if (!fontsLoaded && !fontError) return null;

  return (
    <>
      <StatusBar style={scheme === "dark" ? "light" : "dark"} />
      <Tabs
        screenOptions={({ route }) => ({
          /**
           * nowww.co.za's chrome: a floating header bar with the wordmark
           * (the page's title on inner screens) and a floating dock of
           * sculpted icon tiles, in the site's order and words. The dock
           * floats, so every screen keeps room for it at the bottom.
           *
           * Five tabs: nine collapse into "More" on iOS and crowd Android
           * under the 48pt a target needs. Account lives in the header.
           */
          header: ({ options }) => (
            // The wordmark on Home and Noah, as the site's bar on / and /agent;
            // Noah's own screen names him just below.
            <AppHeader title={route.name === "index" || route.name === "noah" ? undefined : String(options.title ?? "")} />
          ),
          sceneStyle: { backgroundColor: colors.bg, paddingBottom: 92 },
          tabBarStyle: {
            position: "absolute",
            bottom: 12,
            marginHorizontal: 22,
            height: 76,
            paddingTop: 7,
            paddingBottom: 7,
            paddingHorizontal: 7,
            borderRadius: 24,
            backgroundColor: colors.surface,
            borderTopWidth: 1,
            borderWidth: 1,
            borderColor: colors.border,
            borderTopColor: material.rim,
            shadowColor: material.shadow,
            shadowOpacity: 1,
            shadowRadius: 15,
            shadowOffset: { width: 0, height: 10 },
            elevation: 8,
          },
          tabBarItemStyle: { borderRadius: 17, overflow: "hidden", marginHorizontal: 2, paddingTop: 4 },
          tabBarActiveBackgroundColor: colors.intent,
          tabBarActiveTintColor: colors.primary,
          tabBarInactiveTintColor: colors.muted,
          tabBarLabel: ({ focused, children }) => (
            <Text style={{ fontSize: 10, marginTop: 6, color: focused ? colors.primary : colors.muted, fontFamily: fonts.medium }}>{children}</Text>
          ),
        })}
      >
        <Tabs.Screen
          name="rewards"
          options={{ title: "Your credit", href: null }}
        />
        <Tabs.Screen
          name="privacy"
          options={{ title: "Privacy", href: null }}
        />
        <Tabs.Screen
          name="support"
          options={{ title: "Support", href: null }}
        />
        <Tabs.Screen
          name="merchant"
          options={{
            title: "Your shop",
            // Merchants reach it from Your account; nobody else has a shop.
            href: null,
          }}
        />
        <Tabs.Screen
          name="join"
          options={{
            title: "Join NOWWW",
            // Reached from the sign-in screen by people who have no account.
            href: null,
          }}
        />
        <Tabs.Screen
          name="documents"
          options={{
            title: "Your documents",
            // Reached from the account screen by people who are applying.
            href: null,
          }}
        />
        <Tabs.Screen
          name="notifications"
          options={{
            title: "Your alerts",
            // Reached from the bell in the header and from a tapped push.
            href: null,
          }}
        />
        <Tabs.Screen
          name="checkout"
          options={{
            title: "Payment",
            // Reached from an order, not browsed to.
            href: null,
          }}
        />
        <Tabs.Screen
          name="account"
          options={{
            title: "Your account",
            // Routable and reachable from the header, deliberately not a tab.
            href: null,
          }}
        />
        <Tabs.Screen
          name="index"
          options={{
            title: "Home",
            tabBarIcon: ({ focused }) => (
              <Tile active={focused}><Feather name="home" size={19} color={focused ? material.iconInk : colors.text} /></Tile>
            ),
          }}
        />
        <Tabs.Screen
          name="feed"
          options={{
            title: "Explore",
            tabBarIcon: ({ focused }) => (
              <Tile active={focused}><Feather name="compass" size={19} color={focused ? material.iconInk : colors.text} /></Tile>
            ),
          }}
        />
        <Tabs.Screen
          name="noah"
          options={{
            title: "Noah",
            // The middle of the dock, as on nowww.co.za: Noah is how a ride,
            // a meal or a shopping list starts.
            tabBarIcon: ({ focused }) => (
              <Tile active={focused}><NoahMark size={19} color={focused ? material.iconInk : colors.text} /></Tile>
            ),
          }}
        />
        <Tabs.Screen
          name="ride"
          options={{
            title: "Ride",
            // Reached from Noah's ride suggestion and from Offers, as the site
            // reaches /ride; the dock keeps the site's five.
            href: null,
          }}
        />
        <Tabs.Screen
          name="offers"
          options={{
            title: "Offers",
            // Reached from home. Nothing is running, so it does not earn a tab.
            href: null,
          }}
        />
        <Tabs.Screen
          name="messages"
          options={{
            title: "Messages",
            tabBarIcon: ({ focused }) => (
              <Tile active={focused}><Feather name="message-square" size={19} color={focused ? material.iconInk : colors.text} /></Tile>
            ),
          }}
        />
        <Tabs.Screen
          name="orders"
          options={{
            title: "Orders",
            tabBarIcon: ({ focused }) => (
              <Tile active={focused}><Feather name="list" size={19} color={focused ? material.iconInk : colors.text} /></Tile>
            ),
          }}
        />
        <Tabs.Screen
          name="track"
          options={{
            title: "Track",
            // Reached from an order, which is the only way to have one to track.
            href: null,
          }}
        />
        <Tabs.Screen
          name="driver"
          options={{
            title: "General",
            // Only Generals have a job screen. A customer seeing a tab for it is confusing, and it is reached from Your account.
            href: null,
          }}
        />
        {/* One thread is opened from the inbox or from a notification, so it is a
            route rather than a tab. `href: null` is how this SDK hides one. */}
        <Tabs.Screen name="chat" options={{ title: "Chat", href: null }} />
      </Tabs>
      <PushTapRouter />
    </>
  );
}
