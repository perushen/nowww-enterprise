import { Link, Tabs } from "expo-router";
import { Pressable } from "react-native";
import { StatusBar } from "expo-status-bar";
import { Ionicons } from "@expo/vector-icons";
import { colors } from "../src/theme";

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
  return (
    <>
      <StatusBar style="light" />
      <Tabs
        screenOptions={{
          headerStyle: { backgroundColor: colors.bg },
          headerTintColor: colors.text,
          headerTitleStyle: { fontWeight: "700" },
          tabBarStyle: {
            backgroundColor: "#000",
            borderTopColor: colors.border,
            height: 60,
            paddingBottom: 8,
            paddingTop: 6,
          },
          tabBarActiveTintColor: colors.primary,
          tabBarInactiveTintColor: colors.muted,
          sceneStyle: { backgroundColor: colors.bg },
          /**
           * Five tabs.
           *
           * There were nine, which iOS collapses into "More" -- hiding four of
           * them behind a list most people never open -- and which Android
           * simply crowds: on a 390pt screen nine tabs are about 43pt each,
           * under the 48pt that makes a target reliably hittable.
           *
           * The four that left are not gone. Offers has nothing running, Track
           * needs an order to track, and the General's job screen belongs to
           * people who have one -- none of them is a destination somebody
           * reaches by browsing, and every one is still routable from where it
           * makes sense.
           */
          /**
           * Account lives in the header rather than the tab bar.
           *
           * There are already nine tabs. On a 390pt phone a tenth leaves each
           * one about 39pt wide, under the 48pt that makes a target reliably
           * hittable -- so adding it to the bar would have made every tab
           * harder to hit in order to reach one screen. A header icon is on
           * every screen and costs the bar nothing.
           */
          headerRight: () => (
            <Link href="/account" asChild>
              <Pressable
                hitSlop={12}
                style={{ paddingHorizontal: 16 }}
                accessibilityRole="button"
                accessibilityLabel="Your account"
              >
                <Ionicons name="person-circle-outline" size={28} color={colors.text} />
              </Pressable>
            </Link>
          ),
        }}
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
            tabBarIcon: ({ color, size }) => (
              <Ionicons name="home" size={size} color={color} />
            ),
          }}
        />
        <Tabs.Screen
          name="feed"
          options={{
            title: "Feed",
            tabBarIcon: ({ color, size }) => (
              <Ionicons name="restaurant" size={size} color={color} />
            ),
          }}
        />
        <Tabs.Screen
          name="ride"
          options={{
            title: "Ride",
            tabBarIcon: ({ color, size }) => (
              <Ionicons name="car" size={size} color={color} />
            ),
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
          name="orders"
          options={{
            title: "Orders",
            tabBarIcon: ({ color, size }) => (
              <Ionicons name="receipt" size={size} color={color} />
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
        <Tabs.Screen
          name="messages"
          options={{
            title: "Messages",
            tabBarIcon: ({ color, size }) => (
              <Ionicons name="chatbubbles" size={size} color={color} />
            ),
          }}
        />
        {/* One thread is opened from the inbox or from a notification, so it is a
            route rather than a tab. `href: null` is how this SDK hides one. */}
        <Tabs.Screen name="chat" options={{ title: "Chat", href: null }} />
      </Tabs>
    </>
  );
}
