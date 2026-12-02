import React from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import colors, { shadows, radii } from "../theme/colors";

export default function QuickActionButton({ icon, label, onPress, color, bgColor }) {
  const iconColor = color || colors.primary;
  const containerBg = bgColor || colors.primaryLight;

  return (
    <TouchableOpacity
      style={styles.wrap}
      onPress={onPress}
      activeOpacity={0.65}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={{ top: 4, bottom: 4, left: 2, right: 2 }}
    >
      <View style={[styles.iconCircle, { backgroundColor: containerBg }]}>
        <Ionicons name={icon} size={24} color={iconColor} />
      </View>
      <Text
        style={styles.label}
        numberOfLines={2}
        adjustsFontSizeToFit
        minimumFontScale={0.85}
      >
        {label}
      </Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: "25%",
    alignItems: "center",
    marginBottom: 16,
    paddingHorizontal: 1,
  },
  iconCircle: {
    width: 54,
    height: 54,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 7,
    borderWidth: 1,
    borderColor: "rgba(0,0,0,0.06)",
    ...shadows.card,
  },
  label: {
    fontSize: 11.5,
    fontWeight: "800",
    color: colors.text,
    textAlign: "center",
    lineHeight: 15,
    letterSpacing: -0.2,
  },
});
