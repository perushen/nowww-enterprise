import { Image, View } from "react-native";
import { colors } from "./theme";

/**
 * The nowww wordmark, drawn the way nowww.co.za draws it
 * (components/site/logo.tsx): the same image, cropped to the letters and
 * filled with the text colour, so one file serves the light and dark themes.
 * The image has wide transparent margins, which is why it used to show as a
 * small mark lost in a 160-wide box.
 */
export function Logo({ height = 28 }: { height?: number }) {
  const scale = height / 180;
  return (
    <View
      style={{ width: 1199 * scale, height, overflow: "hidden" }}
      accessibilityRole="image"
      accessibilityLabel="nowww"
    >
      <Image
        source={require("../assets/nowww-logo.png")}
        style={{
          width: 1250 * scale,
          height: 1250 * scale,
          marginLeft: -30 * scale,
          marginTop: -532 * scale,
          tintColor: colors.text,
        }}
        resizeMode="stretch"
      />
    </View>
  );
}
