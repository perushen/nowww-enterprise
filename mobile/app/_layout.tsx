import { Tabs } from "expo-router";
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
        }}
      >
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
            tabBarIcon: ({ color, size }) => (
              <Ionicons name="pricetag" size={size} color={color} />
            ),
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
            tabBarIcon: ({ color, size }) => (
              <Ionicons name="navigate" size={size} color={color} />
            ),
          }}
        />
        <Tabs.Screen
          name="driver"
          options={{
            title: "General",
            tabBarIcon: ({ color, size }) => (
              <Ionicons name="briefcase" size={size} color={color} />
            ),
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
