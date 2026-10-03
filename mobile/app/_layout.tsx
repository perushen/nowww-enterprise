/**
 * Imported for what they do on load, here because this is the module every
 * launch evaluates. The OS can relaunch the app in the background to deliver a
 * location fix or a notification without any screen being opened; the driver
 * task and the notification handler have to be registered by then, and only
 * the screens imported them before.
 */
import "../src/location";
import "../src/push";
import { Tabs } from "expo-router";
import { Text } from "react-native";
import { StatusBar } from "expo-status-bar";
import { Feather } from "@expo/vector-icons";
import { colors, fonts, material, scheme } from "../src/theme";
import { AppHeader, NoahMark, Tile } from "../src/chrome";
import { useFonts } from "@expo-google-fonts/outfit/useFonts";
import { Outfit_400Regular } from "@expo-google-fonts/outfit/400Regular";
import { Outfit_500Medium } from "@expo-google-fonts/outfit/500Medium";
import { Outfit_600SemiBold } from "@expo-google-fonts/outfit/600SemiBold";
import { Outfit_700Bold } from "@expo-google-fonts/outfit/700Bold";
import { Outfit_800ExtraBold } from "@expo-google-fonts/outfit/800ExtraBold";

/**
 * Where a tapped notification lands.
 *
 * Nowhere in particular, deliberately.
 *
 * A push carries fixed, generic text and no data at all — not the message, not
 * who sent it, not which conversation it belongs to. That is the point: the push
 * provider and the lock screen learn nothing, and the signed-in app fetches the
 * content over its own session. It also means a tap cannot know which thread to
 * open, so it opens the app and the inbox shows what arrived.
 *
 * Routing straight to the thread would cost one allow-listed opaque id in the
 * payload. That is a small disclosure for a real improvement, and it is a
 * decision to make deliberately rather than by leaving a deep link working.
 */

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
    </>
  );
}
