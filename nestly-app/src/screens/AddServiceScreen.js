import React, { useState } from "react";
import {
  ActivityIndicator,
  Alert,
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
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useQueryClient } from "@tanstack/react-query";
import colors, { shadows, radii } from "../theme/colors";
import { SERVICE_CATEGORIES } from "../constants/categories";
import { supabase, isSupabaseConfigured } from "../config/supabase";
import { useAuth } from "../context/AuthContext";
import { showAlert } from "../utils/platformAlert";
import {
  PUBLIC_COMMUNITY,
  PUBLIC_GUEST_USER,
  STORAGE_KEYS,
  isUuid,
} from "../constants/publicDefaults";

export default function AddServiceScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const { community, user } = useAuth();
  const queryClient = useQueryClient();

  const [name, setName] = useState("");
  const [category, setCategory] = useState(SERVICE_CATEGORIES[0]);
  const [phone, setPhone] = useState(user?.phone || "");
  const [startingPrice, setStartingPrice] = useState("");
  const [description, setDescription] = useState("");

  // Validation & Submission State
  const [errors, setErrors] = useState({});
  const [generalError, setGeneralError] = useState("");
  const [processing, setProcessing] = useState(false);

  async function handlePublishService() {
    const newErrors = {};

    if (!name.trim()) {
      newErrors.name = "Please enter your business or service name.";
    } else if (name.trim().length < 3) {
      newErrors.name = "Service name must be at least 3 characters.";
    }

    const cleanPhone = (phone || "").replace(/[^0-9]/g, "");
    if (!cleanPhone) {
      newErrors.phone = "Phone number is required so neighbours can contact you.";
    } else if (cleanPhone.length !== 10) {
      newErrors.phone = `Phone number must be exactly 10 digits (currently ${cleanPhone.length}).`;
    } else if (!/^[6-9]\d{9}$/.test(cleanPhone)) {
      newErrors.phone = "Please enter a valid 10-digit mobile number starting with 6, 7, 8, or 9.";
    }

    const numericPrice = Number(startingPrice);
    if (!startingPrice.toString().trim() || isNaN(numericPrice) || numericPrice <= 0) {
      newErrors.startingPrice = "Please enter a valid starting price in ₹ (e.g. 199).";
    } else if (numericPrice < 50) {
      newErrors.startingPrice = "Starting price must be at least ₹50.";
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      const topError =
        newErrors.name ||
        newErrors.phone ||
        newErrors.startingPrice ||
        newErrors.general ||
        "Please fill in all required details.";
      setGeneralError(topError);
      showAlert("Incomplete Details", topError);
      return;
    }

    setErrors({});
    setGeneralError("");
    setProcessing(true);

    const activeUser = user || PUBLIC_GUEST_USER;
    const activeCommunity = community || PUBLIC_COMMUNITY;

    try {
      const newService = {
        id: `srv_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        provider_id: activeUser.id,
        community_id: activeCommunity.id,
        category,
        name: name.trim(),
        location: cleanPhone,
        starting_price: Number(startingPrice) || 199,
        description: description.trim()
          ? `${description.trim()} • Direct Phone: ${cleanPhone}`
          : `Direct Phone: ${cleanPhone}`,
        rating: 5.0,
        verified: true,
        created_at: new Date().toISOString(),
      };

      // 1. Persist immediately to local storage
      try {
        const storedRaw = await AsyncStorage.getItem(STORAGE_KEYS.LOCAL_SERVICES);
        const storedList = storedRaw ? JSON.parse(storedRaw) : [];
        const updatedList = [
          newService,
          ...storedList.filter((s) => s.id !== newService.id && s.name !== newService.name),
        ];
        await AsyncStorage.setItem(STORAGE_KEYS.LOCAL_SERVICES, JSON.stringify(updatedList));
      } catch (storageErr) {
        console.warn("Local services storage notice:", storageErr.message);
      }

      // 2. Optimistically update React Query cache so it is immediately visible
      queryClient.setQueryData(["community_services", activeCommunity.id], (old) => {
        const list = Array.isArray(old) ? old : [];
        return [newService, ...list.filter((s) => s.name !== newService.name)];
      });

      // 3. Background sync to Supabase if configured with a real UUID user
      if (isSupabaseConfigured && isUuid(activeUser.id)) {
        try {
          const { error } = await supabase.from("services").insert({
            provider_id: activeUser.id,
            community_id: isUuid(activeCommunity.id) ? activeCommunity.id : null,
            category,
            name: name.trim(),
            location: cleanPhone,
            starting_price: Number(startingPrice) || 199,
            description: description.trim()
              ? `${description.trim()} • Direct Phone: ${cleanPhone}`
              : `Direct Phone: ${cleanPhone}`,
            rating: 5.0,
            verified: true,
          });
          if (error) {
            console.warn("Supabase background sync notice:", error.message);
          } else {
            await queryClient.invalidateQueries({ queryKey: ["community_services"] });
          }
        } catch (dbErr) {
          console.warn("Supabase network sync bypassed:", dbErr.message);
        }
      }

      await queryClient.invalidateQueries({ queryKey: ["dashboard_stats"] });

      if (Platform.OS === "web" && typeof window !== "undefined") {
        window.alert(
          `Listing Published! "${name.trim()}" is now live in ${activeCommunity.name}.`
        );
        navigation.goBack();
      } else {
        Alert.alert(
          "Listing Published",
          `"${name.trim()}" is now live in ${activeCommunity.name}.\n\nResidents in your area can now call and book your services directly.`,
          [{ text: "View Services", onPress: () => navigation.goBack() }]
        );
      }
    } catch (err) {
      showAlert("Listing Error", err.message || "Failed to save service listing.");
    } finally {
      setProcessing(false);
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
            paddingTop: Math.max(insets.top, 16) + 8,
            paddingBottom: Math.max(insets.bottom, 24) + 12,
          },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.contentWrap}>
          {/* Header */}
          <View style={styles.header}>
            <TouchableOpacity
              onPress={() => navigation.goBack()}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            >
              <Ionicons name="arrow-back" size={26} color={colors.text} />
            </TouchableOpacity>
            <Text style={styles.title}>List Your Service</Text>
            <View style={{ width: 26 }} />
          </View>

          {/* Location Banner */}
          <View style={styles.locationBanner}>
            <Ionicons name="business" size={18} color={colors.primary} />
            <Text style={styles.locationBannerText}>
              Listing in: <Text style={{ fontWeight: "800" }}>{community?.name || "Community"}</Text>
            </Text>
          </View>

          {/* Business / Provider Name */}
          <View style={styles.fieldGroup}>
            <Text style={styles.label}>Service / Business Name *</Text>
            <TextInput
              style={[styles.input, errors.name && styles.inputError]}
              placeholder="e.g. Ramesh Electricals & Inverter Service"
              placeholderTextColor={colors.textMuted}
              value={name}
              onChangeText={(t) => {
                setName(t);
                if (errors.name) setErrors((prev) => ({ ...prev, name: null }));
                if (generalError) setGeneralError("");
              }}
            />
            {errors.name ? <Text style={styles.fieldErrorText}>{errors.name}</Text> : null}
          </View>

          {/* Category Picker */}
          <Text style={styles.label}>Select Service Category *</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipRow}
          >
            {SERVICE_CATEGORIES.map((item) => {
              const active = category === item;
              return (
                <TouchableOpacity
                  key={item}
                  style={[styles.chip, active && styles.chipActive]}
                  onPress={() => setCategory(item)}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>
                    {item}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {/* Phone Number */}
          <View style={styles.fieldGroup}>
            <View style={styles.labelRow}>
              <Text style={[styles.label, { marginBottom: 0, flexShrink: 1 }]}>
                Contact Phone Number *
              </Text>
              <Text style={[styles.counterText, phone.length === 10 && styles.counterTextSuccess]}>
                {phone.length}/10 digits
              </Text>
            </View>
            <TextInput
              style={[styles.input, errors.phone && styles.inputError]}
              placeholder="e.g. 9876543210 (10-digit mobile number)"
              placeholderTextColor={colors.textMuted}
              keyboardType="number-pad"
              maxLength={10}
              value={phone}
              onChangeText={(t) => {
                const digits = t.replace(/[^0-9]/g, "").slice(0, 10);
                setPhone(digits);
                if (errors.phone) setErrors((prev) => ({ ...prev, phone: null }));
                if (generalError) setGeneralError("");
              }}
            />
            {errors.phone ? <Text style={styles.fieldErrorText}>{errors.phone}</Text> : null}
          </View>

          {/* Starting Price */}
          <View style={styles.fieldGroup}>
            <Text style={styles.label}>Starting Visit / Service Price (₹) *</Text>
            <TextInput
              style={[styles.input, errors.startingPrice && styles.inputError]}
              placeholder="e.g. 199"
              placeholderTextColor={colors.textMuted}
              keyboardType="numeric"
              value={startingPrice}
              onChangeText={(t) => {
                const numericOnly = t.replace(/[^0-9]/g, "");
                setStartingPrice(numericOnly);
                if (errors.startingPrice) setErrors((prev) => ({ ...prev, startingPrice: null }));
                if (generalError) setGeneralError("");
              }}
            />
            {errors.startingPrice ? (
              <Text style={styles.fieldErrorText}>{errors.startingPrice}</Text>
            ) : null}
          </View>

          {/* Description */}
          <View style={styles.fieldGroup}>
            <Text style={styles.label}>Description & Experience (Optional)</Text>
            <TextInput
              style={styles.textArea}
              placeholder="e.g. 10+ years residential experience, 24x7 emergency call support, certified electrician..."
              placeholderTextColor={colors.textMuted}
              multiline
              numberOfLines={3}
              value={description}
              onChangeText={setDescription}
            />
          </View>

          {/* Error Banner */}
          {generalError ? (
            <View style={styles.errorAlertBox}>
              <Ionicons name="alert-circle" size={20} color={colors.danger} />
              <View style={{ flex: 1 }}>
                <Text style={styles.errorAlertTitle}>Please check the form</Text>
                <Text style={styles.errorAlertText}>{generalError}</Text>
              </View>
            </View>
          ) : null}

          {/* Publish Button */}
          <TouchableOpacity
            style={styles.submitBtn}
            onPress={handlePublishService}
            disabled={processing}
            activeOpacity={0.8}
          >
            {processing ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <>
                <Ionicons name="checkmark-circle" size={20} color="#fff" />
                <Text style={styles.submitBtnText}>Publish Service Listing</Text>
              </>
            )}
          </TouchableOpacity>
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
    paddingHorizontal: 16,
  },
  contentWrap: {
    width: "100%",
    maxWidth: 520,
    alignSelf: "center",
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 16,
  },
  title: {
    fontSize: 22,
    fontWeight: "900",
    color: colors.text,
    letterSpacing: -0.3,
  },
  locationBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: colors.primaryLight,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    marginBottom: 20,
  },
  locationBannerText: {
    flex: 1,
    fontSize: 14.5,
    color: colors.primaryDark,
  },
  fieldGroup: {
    marginBottom: 16,
  },
  labelRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
    marginBottom: 8,
  },
  label: {
    fontSize: 15,
    fontWeight: "800",
    color: colors.text,
    marginBottom: 8,
    letterSpacing: -0.2,
  },
  counterText: {
    fontSize: 12.5,
    fontWeight: "700",
    color: colors.textMuted,
  },
  counterTextSuccess: {
    color: colors.success,
    fontWeight: "800",
  },
  input: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderLight,
    borderRadius: radii.md,
    paddingHorizontal: 16,
    height: 52,
    fontSize: 15.5,
    color: colors.text,
    ...shadows.sm,
  },
  inputError: {
    borderColor: colors.danger,
    backgroundColor: "#FEF2F2",
    borderWidth: 1.5,
  },
  fieldErrorText: {
    color: colors.danger,
    fontSize: 12.5,
    fontWeight: "700",
    marginTop: 6,
    marginLeft: 4,
  },
  chipRow: {
    gap: 10,
    paddingVertical: 4,
    marginBottom: 16,
  },
  chip: {
    borderWidth: 1,
    borderColor: colors.borderLight,
    borderRadius: radii.pill,
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: colors.surface,
    height: 40,
    justifyContent: "center",
    ...shadows.sm,
  },
  chipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primaryDark,
  },
  chipText: {
    fontSize: 13.5,
    color: colors.textMuted,
    fontWeight: "800",
  },
  chipTextActive: {
    color: "#fff",
  },
  textArea: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderLight,
    borderRadius: radii.md,
    padding: 14,
    minHeight: 90,
    fontSize: 15.5,
    color: colors.text,
    textAlignVertical: "top",
    ...shadows.sm,
  },
  errorAlertBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "#FEF2F2",
    borderWidth: 1.5,
    borderColor: "#FECACA",
    borderRadius: radii.md,
    padding: 14,
    marginBottom: 16,
    ...shadows.emergency,
  },
  errorAlertTitle: {
    fontSize: 14,
    fontWeight: "900",
    color: colors.danger,
  },
  errorAlertText: {
    fontSize: 13,
    color: colors.danger,
    marginTop: 2,
    lineHeight: 18,
    fontWeight: "600",
  },
  submitBtn: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 10,
    backgroundColor: colors.primary,
    borderRadius: radii.pill,
    height: 54,
    marginTop: 4,
    ...shadows.button,
  },
  submitBtnText: {
    color: "#fff",
    fontWeight: "800",
    fontSize: 16,
  },
});
