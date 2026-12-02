import React from "react";
import { Image, StyleSheet, View } from "react-native";
import colors, { shadows } from "../theme/colors";

/**
 * Consistent, professional brand logo frame for Nestly.
 * Supports sizes: 'sm' (header), 'md' (footer/sub-header), 'lg' (onboarding), 'xl' (splash).
 */
export default function BrandLogo({ size = "md", style }) {
  const dimensions =
    size === "xl"
      ? { box: 104, radius: 28, pad: 4 }
      : size === "lg"
      ? { box: 84, radius: 24, pad: 3 }
      : size === "sm"
      ? { box: 42, radius: 12, pad: 2 }
      : { box: 56, radius: 16, pad: 2 };

  return (
    <View
      style={[
        styles.frame,
        {
          width: dimensions.box,
          height: dimensions.box,
          borderRadius: dimensions.radius,
          padding: dimensions.pad,
        },
        style,
      ]}
    >
      <Image
        source={require("../../assets/logo.png")}
        style={[
          styles.image,
          { borderRadius: Math.max(6, dimensions.radius - dimensions.pad) },
        ]}
        resizeMode="cover"
        accessibilityLabel="Nestly logo"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
    borderColor: "rgba(13, 122, 95, 0.18)",
    ...shadows.card,
  },
  image: {
    width: "100%",
    height: "100%",
  },
});
