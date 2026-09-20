import { useEffect, useRef } from "react";
import { Tabs, router } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { Ionicons } from "@expo/vector-icons";
import * as Notifications from "expo-notifications";
import { colors } from "../src/theme";

/**
 * Where a tapped notification lands.
 *
 * `useLastNotificationResponse` also reports the tap that launched the app from
 * cold, which a listener alone misses — and a message notification that opens the
 * home screen is a notification the General has to go hunting after.
 *
 * The payload is our own, and it is still checked before being used to navigate:
 * whatever arrives is data, not an instruction.
 */
function useNotificationRouting() {
  const response = Notifications.useLastNotificationResponse();
  const handled = useRef<string | null>(null);

  useEffect(() => {
    if (!response) return;
    const key = response.notification.request.identifier;
    if (handled.current === key) return;

    const data = response.notification.request.content.data as Record<string, unknown> | undefined;
    const conversationId = typeof data?.conversationId === "string" ? data.conversationId : null;
    if (!conversationId || !/^[A-Za-z0-9_-]{6,64}$/.test(conversationId)) return;

    handled.current = key;
    router.push({ pathname: "/chat", params: { id: conversationId } });
  }, [response]);
}

export default function RootLayout() {
  useNotificationRouting();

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
