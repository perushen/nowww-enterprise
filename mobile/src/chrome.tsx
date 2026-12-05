import type { ReactNode } from "react";
import { Image, Pressable, Text, View, StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import { Link } from "expo-router";
import { colors, fonts, material } from "./theme";
import { Logo } from "./Logo";

/**
 * The pieces of nowww.co.za's chrome, for the app: the floating header, the
 * sculpted icon tile and Noah's mark. Sizes are the site's own
 * (app/globals.css: .navigation, .dock-icon, .noah-symbol), so the app and the
 * site read as one product.
 */

/** Noah's N, cropped from the official icon the way the site crops it (components/site/noah-mark.tsx). */
export function NoahMark({ size = 24, color = colors.primary }: { size?: number; color?: string }) {
  const s = size / 200;
  return (
    <View style={{ width: 180 * s, height: size, overflow: "hidden" }} accessible={false}>
      <Image
        source={require("../assets/nowww-icon.png")}
        style={{ width: 625 * s, height: 625 * s, marginLeft: -226 * s, marginTop: -218 * s, tintColor: color }}
        resizeMode="stretch"
      />
    </View>
  );
}

/**
 * A sculpted tile: the site's .dock-icon and .noah-symbol. Face, a lighter rim
 * on top, a darker lip underneath, and a soft drop shadow.
 */
export function Tile({ children, size = 35, radius = 12, active = false }: { children: ReactNode; size?: number; radius?: number; active?: boolean }) {
  return (
    <View
      style={[
        styles.tile,
        {
          width: size,
          height: Math.round(size * 0.94),
          borderRadius: radius,
          backgroundColor: active ? material.iconFront : colors.surfaceElevated,
          borderColor: active ? colors.text : material.rim,
          borderBottomColor: active ? colors.text : colors.borderStrong,
          transform: active ? [{ translateY: -2 }] : [],
        },
      ]}
    >
      {children}
    </View>
  );
}

/** The site's floating header: wordmark left, actions right, in a rounded bar. */
export function AppHeader({ title, right }: { title?: string; right?: ReactNode }) {
  return (
    <SafeAreaView edges={["top", "left", "right"]} style={styles.headerWrap}>
      <View style={styles.header}>
        {title ? <Text style={styles.headerTitle} numberOfLines={1}>{title}</Text> : <Logo height={30} />}
        <View style={styles.headerActions}>
          {right}
          {/* Where a tapped push lands: the push itself carries nothing to say
              which order it was about, so the inbox shows it (app/notifications.tsx). */}
          <Link href="/notifications" asChild>
            <Pressable hitSlop={8} style={styles.headerButton} accessibilityRole="button" accessibilityLabel="Your alerts">
              <Feather name="bell" size={21} color={colors.text} />
            </Pressable>
          </Link>
          <Link href="/account" asChild>
            <Pressable hitSlop={8} style={styles.headerButton} accessibilityRole="button" accessibilityLabel="Your account">
              <Feather name="user" size={21} color={colors.text} />
            </Pressable>
          </Link>
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  tile: {
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderBottomWidth: 3,
    shadowColor: material.shadow,
    shadowOpacity: 0.6,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  headerWrap: { paddingHorizontal: 14, paddingTop: 12, backgroundColor: colors.bg },
  header: {
    minHeight: 61,
    borderRadius: 18,
    paddingVertical: 8,
    paddingLeft: 16,
    paddingRight: 11,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderTopColor: material.rim,
    shadowColor: material.shadow,
    shadowOpacity: 1,
    shadowRadius: 15,
    shadowOffset: { width: 0, height: 10 },
    elevation: 3,
  },
  headerTitle: { color: colors.text, fontSize: 18, flexShrink: 1, fontFamily: fonts.semibold },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 8 },
  headerButton: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" },
});
