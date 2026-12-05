import { Appearance } from "react-native";

/**
 * NOWWW's colours, taken from the website (app/globals.css) so the app looks
 * like nowww.co.za: the same light surfaces and teal, and the same dark theme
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
  primary: "#007f78",
  primaryDark: "#00655f",
  onPrimary: "#ffffff",
  bg: "#f6f7f9",
  surface: "#ffffff",
  surfaceElevated: "#ffffff",
  border: "#dfe5e9",
  borderStrong: "#b6c1c9",
  text: "#192127",
  muted: "#59656e",
  danger: "#ab323a",
  onDanger: "#ffffff",
  dangerSoft: "rgba(171,50,58,0.08)",
  dangerBorder: "rgba(171,50,58,0.3)",
  warning: "#805811",
  intent: "#edf5f4",
  intentInput: "#ffffff",
  /** Behind a dialog: the site's .product-dialog::backdrop, rgb(0 0 0 / .4). */
  scrim: "rgba(0,0,0,0.4)",
};

const DARK: typeof LIGHT = {
  primary: "#5de4d3",
  primaryDark: "#8beee0",
  onPrimary: "#082e2a",
  bg: "#101418",
  surface: "#191f25",
  surfaceElevated: "#252d35",
  border: "#303b45",
  borderStrong: "#536572",
  text: "#edf2f5",
  muted: "#a8b4be",
  danger: "#ffa5a8",
  onDanger: "#2b0b0d",
  dangerSoft: "rgba(255,165,168,0.1)",
  dangerBorder: "rgba(255,165,168,0.3)",
  warning: "#e6c488",
  intent: "#1c2b30",
  intentInput: "#151e24",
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
  iconFront: "#e0f2ee",
  iconEdge: "#94beb7",
  iconInk: "#146b62",
};
const DARK_MATERIAL: typeof LIGHT_MATERIAL = {
  rim: "rgba(240,247,255,0.16)",
  shade: "rgba(0,0,0,0.32)",
  shadow: "rgba(0,0,0,0.38)",
  iconFront: "#345e59",
  iconEdge: "#183531",
  iconInk: "#bef7ec",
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
