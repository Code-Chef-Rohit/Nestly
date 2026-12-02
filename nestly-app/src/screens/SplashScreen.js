import React, { useEffect, useRef } from "react";
import { ActivityIndicator, Animated, Platform, StyleSheet, Text, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import BrandLogo from "../components/BrandLogo";
import colors from "../theme/colors";

export default function SplashScreen({ message = "Connecting your neighbourhood..." }) {
  const insets = useSafeAreaInsets();
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const scaleAnim = useRef(new Animated.Value(0.92)).current;

  useEffect(() => {
    const useNative = Platform.OS !== "web";
    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 420,
        useNativeDriver: useNative,
      }),
      Animated.spring(scaleAnim, {
        toValue: 1,
        friction: 7,
        tension: 60,
        useNativeDriver: useNative,
      }),
    ]).start();
  }, [fadeAnim, scaleAnim]);

  return (
    <View
      style={[
        styles.container,
        { paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, 24) },
      ]}
    >
      <StatusBar style="light" />
      <View style={styles.topGlow} />
      <View style={styles.bottomGlow} />

      <Animated.View
        style={[
          styles.centerContent,
          { opacity: fadeAnim, transform: [{ scale: scaleAnim }] },
        ]}
      >
        <View style={styles.logoHalo}>
          <BrandLogo size="xl" style={styles.logoFrame} />
        </View>
        <Text style={styles.title}>Nestly</Text>
        <Text style={styles.subtitle}>Your neighbourhood. Your community. One app.</Text>
      </Animated.View>

      <View style={styles.footer}>
        <ActivityIndicator size="small" color="#FFFFFF" />
        <Text style={styles.statusText}>{message}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 28,
    overflow: "hidden",
  },
  topGlow: {
    position: "absolute",
    top: -120,
    right: -90,
    width: 280,
    height: 280,
    borderRadius: 140,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
  },
  bottomGlow: {
    position: "absolute",
    bottom: -140,
    left: -100,
    width: 300,
    height: 300,
    borderRadius: 150,
    backgroundColor: "rgba(9, 82, 64, 0.55)",
  },
  centerContent: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  logoHalo: {
    padding: 12,
    borderRadius: 36,
    backgroundColor: "rgba(255, 255, 255, 0.14)",
    marginBottom: 20,
  },
  logoFrame: {
    borderColor: "rgba(255, 255, 255, 0.7)",
  },
  title: {
    fontSize: 34,
    fontWeight: "900",
    color: "#FFFFFF",
    letterSpacing: -0.6,
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 14.5,
    color: "rgba(255, 255, 255, 0.88)",
    textAlign: "center",
    lineHeight: 21,
    maxWidth: 280,
    fontWeight: "500",
  },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 14,
    paddingHorizontal: 18,
    borderRadius: 9999,
    backgroundColor: "rgba(9, 82, 64, 0.45)",
  },
  statusText: {
    fontSize: 13,
    color: "rgba(255, 255, 255, 0.92)",
    fontWeight: "600",
  },
});
