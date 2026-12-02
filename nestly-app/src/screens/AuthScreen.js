import React, { useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import colors, { shadows, radii } from "../theme/colors";
import { useAuth } from "../context/AuthContext";
import BrandLogo from "../components/BrandLogo";

export default function AuthScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const { signIn, signInWithGoogle, continueAsGuest } = useAuth();
  const [mode, setMode] = useState("login"); // 'login' | 'signup'
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit() {
    setError("");
    if (!email.trim()) {
      setError("Please enter your email address.");
      return;
    }
    if (!password.trim()) {
      setError("Please enter your password.");
      return;
    }
    if (mode === "signup" && !name.trim()) {
      setError("Please enter your full name.");
      return;
    }

    setLoading(true);
    try {
      await signIn({
        email: email.trim(),
        password: password.trim(),
        name: name.trim(),
        isSignUp: mode === "signup",
      });
      if (navigation?.canGoBack()) {
        navigation.goBack();
      }
    } catch (e) {
      setError(e.message || "Failed to authenticate. Please check your credentials.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingTop: Math.max(insets.top, 20) + 12,
            paddingBottom: Math.max(insets.bottom, 24) + 12,
          },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.contentWrap}>
          {navigation?.canGoBack() ? (
            <TouchableOpacity
              style={styles.closeBtn}
              onPress={() => navigation.goBack()}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              accessibilityRole="button"
              accessibilityLabel="Close sign in"
            >
              <Ionicons name="close" size={22} color={colors.text} />
            </TouchableOpacity>
          ) : null}

          {/* Branded App Logo Header */}
          <View style={styles.header}>
            <BrandLogo size="lg" style={styles.logoFrame} />
            <Text style={styles.title}>Nestly</Text>
            <Text style={styles.subtitle}>
              {mode === "login"
                ? "Welcome back to your neighbourhood community"
                : "Join your local neighbourhood in seconds"}
            </Text>
          </View>

          {/* Large Tab Switcher */}
          <View style={styles.tabSwitch}>
            <TouchableOpacity
              style={[styles.tabBtn, mode === "login" && styles.tabBtnActive]}
              onPress={() => {
                setError("");
                setMode("login");
              }}
              activeOpacity={0.8}
            >
              <Text style={[styles.tabBtnText, mode === "login" && styles.tabBtnTextActive]}>
                Log In
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.tabBtn, mode === "signup" && styles.tabBtnActive]}
              onPress={() => {
                setError("");
                setMode("signup");
              }}
              activeOpacity={0.8}
            >
              <Text style={[styles.tabBtnText, mode === "signup" && styles.tabBtnTextActive]}>
                Sign Up
              </Text>
            </TouchableOpacity>
          </View>

          {/* Form Fields */}
          <View style={styles.form}>
            {mode === "signup" && (
              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Full Name</Text>
                <TextInput
                  style={styles.input}
                  placeholder="e.g. Ramesh Kumar"
                  placeholderTextColor={colors.textMuted}
                  autoCapitalize="words"
                  value={name}
                  onChangeText={setName}
                />
              </View>
            )}

            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Email Address</Text>
              <TextInput
                style={styles.input}
                placeholder="name@example.com"
                placeholderTextColor={colors.textMuted}
                autoCapitalize="none"
                keyboardType="email-address"
                value={email}
                onChangeText={setEmail}
              />
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Password</Text>
              <View style={styles.passwordContainer}>
                <TextInput
                  style={styles.passwordInput}
                  placeholder="At least 6 characters"
                  placeholderTextColor={colors.textMuted}
                  secureTextEntry={!showPassword}
                  value={password}
                  onChangeText={setPassword}
                />
                <TouchableOpacity
                  style={styles.eyeBtn}
                  onPress={() => setShowPassword(!showPassword)}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  accessibilityRole="button"
                  accessibilityLabel="Toggle password visibility"
                >
                  <Ionicons
                    name={showPassword ? "eye-off-outline" : "eye-outline"}
                    size={22}
                    color={colors.textMuted}
                  />
                </TouchableOpacity>
              </View>
            </View>

            {error ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle" size={18} color={colors.danger} />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            {/* Primary Action Button */}
            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={handleSubmit}
              disabled={loading}
              activeOpacity={0.8}
            >
              <Text style={styles.primaryBtnText}>
                {loading
                  ? "Please wait..."
                  : mode === "login"
                  ? "Log In to Nestly"
                  : "Create My Account"}
              </Text>
            </TouchableOpacity>

            {/* Divider */}
            <View style={styles.dividerRow}>
              <View style={styles.dividerLine} />
              <Text style={styles.dividerText}>or</Text>
              <View style={styles.dividerLine} />
            </View>

            {/* Google Sign-In */}
            <TouchableOpacity
              style={styles.googleBtn}
              onPress={async () => {
                setError("");
                setLoading(true);
                try {
                  await signInWithGoogle();
                  if (navigation?.canGoBack()) {
                    navigation.goBack();
                  }
                } catch (err) {
                  setError(err.message || "Google sign-in was cancelled or failed.");
                } finally {
                  setLoading(false);
                }
              }}
              disabled={loading}
              activeOpacity={0.8}
            >
              <Ionicons name="logo-google" size={20} color="#EA4335" />
              <Text style={styles.googleBtnText}>Continue with Google</Text>
            </TouchableOpacity>

            {/* Public Guest Access */}
            <TouchableOpacity
              style={styles.guestBtn}
              onPress={async () => {
                await continueAsGuest();
                if (navigation?.canGoBack()) {
                  navigation.goBack();
                }
              }}
              disabled={loading}
              activeOpacity={0.75}
            >
              <Ionicons name="compass-outline" size={20} color={colors.primary} />
              <Text style={styles.guestBtnText}>Explore Publicly (No Login Needed)</Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.hint}>
            🔒 Your data is protected. Designed for residents of all ages.
          </Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: 18,
  },
  contentWrap: {
    width: "100%",
    maxWidth: 480,
    alignSelf: "center",
  },
  closeBtn: {
    alignSelf: "flex-end",
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderLight,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 8,
    ...shadows.sm,
  },
  header: {
    alignItems: "center",
    marginBottom: 22,
  },
  logoFrame: {
    marginBottom: 14,
  },
  title: {
    fontSize: 32,
    fontWeight: "900",
    color: colors.text,
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: 15,
    color: colors.textMuted,
    marginTop: 6,
    textAlign: "center",
    lineHeight: 22,
    paddingHorizontal: 12,
  },
  tabSwitch: {
    flexDirection: "row",
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    padding: 5,
    borderWidth: 1,
    borderColor: colors.borderLight,
    marginBottom: 22,
    ...shadows.sm,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 12,
    alignItems: "center",
    borderRadius: radii.md,
  },
  tabBtnActive: {
    backgroundColor: colors.primary,
    ...shadows.sm,
  },
  tabBtnText: {
    fontSize: 15,
    fontWeight: "800",
    color: colors.textMuted,
  },
  tabBtnTextActive: {
    color: "#fff",
  },
  form: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    padding: 24,
    borderWidth: 1,
    borderColor: colors.borderLight,
    ...shadows.card,
  },
  fieldGroup: {
    marginBottom: 16,
  },
  label: {
    fontSize: 14.5,
    color: colors.text,
    fontWeight: "800",
    marginBottom: 8,
  },
  input: {
    backgroundColor: colors.background,
    borderWidth: 1.5,
    borderColor: colors.borderLight,
    borderRadius: radii.md,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 16,
    color: colors.text,
    height: 52,
  },
  passwordContainer: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.background,
    borderWidth: 1.5,
    borderColor: colors.borderLight,
    borderRadius: radii.md,
    height: 52,
  },
  passwordInput: {
    flex: 1,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 16,
    color: colors.text,
  },
  eyeBtn: {
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  errorBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: colors.dangerLight,
    borderWidth: 1,
    borderColor: "#FCA5A5",
    padding: 12,
    borderRadius: radii.md,
    marginTop: 4,
    marginBottom: 14,
  },
  errorText: {
    flex: 1,
    color: colors.danger,
    fontSize: 14,
    fontWeight: "700",
  },
  primaryBtn: {
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    height: 54,
    justifyContent: "center",
    alignItems: "center",
    marginTop: 8,
    ...shadows.button,
  },
  primaryBtnText: {
    color: "#fff",
    fontWeight: "800",
    fontSize: 16.5,
  },
  dividerRow: {
    flexDirection: "row",
    alignItems: "center",
    marginVertical: 18,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: colors.borderLight,
  },
  dividerText: {
    paddingHorizontal: 12,
    color: colors.textMuted,
    fontSize: 13,
    fontWeight: "600",
  },
  googleBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: 14,
    height: 52,
    backgroundColor: colors.surface,
  },
  googleBtnText: {
    color: colors.text,
    fontWeight: "700",
    fontSize: 15.5,
  },
  guestBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginTop: 12,
    borderRadius: 14,
    height: 48,
    backgroundColor: colors.primaryLight,
    borderWidth: 1,
    borderColor: "rgba(13,122,95,0.2)",
  },
  guestBtnText: {
    color: colors.primaryDark,
    fontWeight: "800",
    fontSize: 14.5,
  },
  hint: {
    textAlign: "center",
    color: colors.textMuted,
    fontSize: 13,
    marginTop: 22,
    lineHeight: 18,
  },
});
