import { Appearance } from "react-native";

/**
 * NOWWW's colours, taken from the website (app/globals.css) so the app looks
 * like nowww.co.za: the same iris palette in light mode, and the same dark theme
 * when the phone is set to dark.
 *
 * The app used to have its own look -- black with a neon green -- that
 * nowww.co.za never had, so somebody moving between the site and the app met
 * two different products. tests/mobile-theme.mts holds these values to the
 * website's tokens, so the two cannot drift apart again.
 *
 * Read once, when the app starts: the styles are built at load, so a change
 * of the phone's setting applies the next time the app opens.
 */

const LIGHT = {
  primary: "#5436a6",
  primaryDark: "#402884",
  onPrimary: "#ffffff",
  bg: "#f7f5fa",
  surface: "#fdfcfe",
  surfaceElevated: "#ffffff",
  border: "#ded7e7",
  borderStrong: "#978ba5",
  text: "#24202e",
  muted: "#655b71",
  danger: "#ab323a",
  onDanger: "#ffffff",
  dangerSoft: "rgba(171,50,58,0.08)",
  dangerBorder: "rgba(171,50,58,0.3)",
  warning: "#805811",
  intent: "#ede7fb",
  intentInput: "#fdfcfe",
  /** Behind a dialog: the site's .product-dialog::backdrop, rgb(0 0 0 / .4). */
  scrim: "rgba(0,0,0,0.4)",
};

const DARK: typeof LIGHT = {
  primary: "#ddc9ff",
  primaryDark: "#eee2ff",
  onPrimary: "#241735",
  bg: "#16141d",
  surface: "#211d2a",
  surfaceElevated: "#292334",
  border: "#393242",
  borderStrong: "#797084",
  text: "#f4eff8",
  muted: "#bcb1c7",
  danger: "#ffa5a8",
  onDanger: "#2b0b0d",
  dangerSoft: "rgba(255,165,168,0.1)",
  dangerBorder: "rgba(255,165,168,0.3)",
  warning: "#e6c488",
  intent: "#2e2340",
  intentInput: "#1d1925",
  scrim: "rgba(0,0,0,0.4)",
};

/**
 * The site's "material" surfaces: the sculpted icon tiles in the bottom bar and
 * beside Noah, and the frosted header and dock (app/globals.css --material-*,
 * --icon-*). React Native has no gradients or inset shadows without extra
 * libraries, so a tile is drawn as its face, a lighter rim and a darker lip
 * underneath -- the same three colours the site's CSS mixes.
 */
const LIGHT_MATERIAL = {
  rim: "rgba(255,255,255,0.78)",
  shade: "rgba(28,40,50,0.12)",
  shadow: "rgba(24,34,44,0.13)",
  iconFront: "#ede7fb",
  iconEdge: "#b9abcf",
  iconInk: "#5436a6",
};
const DARK_MATERIAL: typeof LIGHT_MATERIAL = {
  rim: "rgba(240,247,255,0.16)",
  shade: "rgba(0,0,0,0.32)",
  shadow: "rgba(0,0,0,0.38)",
  iconFront: "#382c4d",
  iconEdge: "#251c33",
  iconInk: "#ddc9ff",
};

export const scheme: "light" | "dark" = Appearance.getColorScheme() === "dark" ? "dark" : "light";

export const colors = scheme === "dark" ? DARK : LIGHT;
export const material = scheme === "dark" ? DARK_MATERIAL : LIGHT_MATERIAL;

/** Exported for the test that holds the app to the website's tokens. */
export const palettes = { light: LIGHT, dark: DARK };

export const intents = [
  "I need a ride to the airport",
  "Order everything for a braai this weekend",
  "Plan dinner for 8 guests with wine pairings",
  "Stock up on weekly essentials",
  "Get me everything I need for a movie night",
];

/**
 * nowww.co.za's typeface, Outfit, by weight. Loaded once in app/_layout.tsx.
 * React Native does not inherit a font, so every text style names its face;
 * the weight is the face, not a fontWeight beside it, which Android would
 * otherwise use to fall back to the system font.
 */
export const fonts = {
  regular: "Outfit_400Regular",
  medium: "Outfit_500Medium",
  semibold: "Outfit_600SemiBold",
  bold: "Outfit_700Bold",
  extrabold: "Outfit_800ExtraBold",
} as const;
