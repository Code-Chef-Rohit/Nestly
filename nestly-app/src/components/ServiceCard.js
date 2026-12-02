import React, { useEffect, useRef, useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Linking,
  Modal,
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
import { showAlert } from "../utils/platformAlert";
import { useAuth } from "../context/AuthContext";
import { notifyServiceBooking } from "../services/emailClient";

export default function ServiceCard({ service }) {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const phoneNumber = service.phone || service.location || "9876543210";
  const price = Number(service.starting_price || service.startingPrice) || 299;

  const [bookingModalVisible, setBookingModalVisible] = useState(false);
  const [flatNumber, setFlatNumber] = useState("");
  const [timeSlot, setTimeSlot] = useState("Today, As soon as possible");
  const [bookingNote, setBookingNote] = useState("");
  const [bookingError, setBookingError] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const timerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handleCall = () => {
    const url = `tel:${phoneNumber}`;
    Linking.canOpenURL(url)
      .then((supported) => {
        if (supported) {
          Linking.openURL(url);
        } else {
          showAlert("Contact Service", `Call ${service.name} at: ${phoneNumber}`);
        }
      })
      .catch(() => {
        showAlert("Contact Service", `Call ${service.name} at: ${phoneNumber}`);
      });
  };

  const handleConfirmBooking = () => {
    if (!flatNumber.trim()) {
      setBookingError("Please enter your flat, house, or street address.");
      return;
    }
    setBookingError("");
    setConfirmed(true);
    const savedFlat = flatNumber.trim();
    const savedTimeSlot = timeSlot;
    const savedNote = bookingNote.trim();
    const recipient =
      service.providerEmail ||
      service.email ||
      (user?.email && !user?.isGuest ? user.email : null);
    if (recipient) {
      void notifyServiceBooking({
        to: recipient,
        replyTo: user?.email && !user?.isGuest ? user.email : undefined,
        serviceName: service.name,
        category: service.category,
        flatNumber: savedFlat,
        timeSlot: savedTimeSlot,
        bookingNote: savedNote,
        providerPhone: phoneNumber,
        residentName: user?.name || "Neighbour",
      }).catch(() => {});
    }
    timerRef.current = setTimeout(() => {
      setBookingModalVisible(false);
      setConfirmed(false);
      setFlatNumber("");
      setBookingNote("");

      const summary =
        `Your request for ${service.name} (${service.category}) has been submitted.\n\n` +
        `• Location: ${savedFlat}\n` +
        `• Preferred Time: ${savedTimeSlot}\n` +
        `• Estimated Visit Charge: ₹${price}\n` +
        `• Provider: ${service.name} (${phoneNumber})\n\n` +
        `The provider has been notified and will call you shortly.`;

      if (Platform.OS === "web" && typeof window !== "undefined") {
        window.alert(`Booking Confirmed! 🛠️\n\n${summary}`);
      } else {
        Alert.alert("Booking Confirmed! 🛠️", summary, [
          { text: "Call Provider", onPress: handleCall },
          { text: "Done", style: "cancel" },
        ]);
      }
    }, 400);
  };

  return (
    <View style={styles.card}>
      {/* Title & verification */}
      <View style={styles.row}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Text style={styles.name} numberOfLines={2}>{service.name}</Text>
            {service.verified && (
              <Ionicons name="checkmark-circle" size={18} color={colors.success} style={{ flexShrink: 0 }} />
            )}
          </View>
          <Text style={styles.category} numberOfLines={1}>{service.category}</Text>
        </View>

        {price ? (
          <View style={styles.priceContainer}>
            <Text style={styles.priceLabel}>Starting from</Text>
            <Text style={styles.priceValue}>₹{price}</Text>
          </View>
        ) : null}
      </View>

      {/* Meta Row: Rating, distance, verified */}
      <View style={styles.metaRow}>
        <View style={styles.metaBadge}>
          <Ionicons name="star" size={15} color={colors.warning} />
          <Text style={styles.ratingText}>{service.rating || "4.8"}</Text>
        </View>
        {service.distanceKm && (
          <View style={styles.metaItem}>
            <Ionicons name="location-outline" size={15} color={colors.textMuted} />
            <Text style={styles.metaText}>{service.distanceKm} km away</Text>
          </View>
        )}
        <View style={styles.metaItem}>
          <Ionicons name="shield-checkmark-outline" size={15} color={colors.primary} />
          <Text style={[styles.metaText, { color: colors.primary, fontWeight: "600" }]}>
            Verified Neighbour Pro
          </Text>
        </View>
      </View>

      {service.description ? (
        <Text style={styles.description} numberOfLines={2}>
          {service.description}
        </Text>
      ) : null}

      {/* Action Buttons - large and senior accessible */}
      <View style={styles.actionsRow}>
        <TouchableOpacity
          style={styles.callBtn}
          onPress={handleCall}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={`Call ${service.name}`}
        >
          <Ionicons name="call" size={18} color="#fff" />
          <Text style={styles.callBtnText}>Call Now</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.bookBtn}
          onPress={() => setBookingModalVisible(true)}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={`Book ${service.name}`}
        >
          <Text style={styles.bookBtnText}>Book Visit</Text>
        </TouchableOpacity>
      </View>

      {/* Booking & 10% Commission Breakdown Modal */}
      <Modal
        visible={bookingModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setBookingModalVisible(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <View style={[styles.modalCard, { paddingBottom: Math.max(insets.bottom, 22) + 12 }]}>
            <View style={styles.modalHeader}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1, minWidth: 0 }}>
                <Ionicons name="calendar" size={22} color={colors.primary} />
                <Text style={styles.modalTitle} numberOfLines={1}>Book {service.name}</Text>
              </View>
              <TouchableOpacity
                onPress={() => setBookingModalVisible(false)}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                accessibilityRole="button"
                accessibilityLabel="Close booking modal"
              >
                <Ionicons name="close-circle" size={26} color={colors.textMuted} />
              </TouchableOpacity>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              <Text style={styles.modalCategory}>Category: {service.category}</Text>

            {/* Estimated Charge Box */}
            <View style={styles.splitBox}>
              <View style={styles.splitRow}>
                <Text style={styles.splitTotalLabel}>Estimated Service Charge:</Text>
                <Text style={styles.splitTotalValue}>₹{price}</Text>
              </View>

              <Text style={styles.splitNote}>
                Discuss and settle charges directly with your service provider after completion.
              </Text>
            </View>

            {/* Flat / Location Input */}
            <Text style={styles.inputLabel}>Flat / Villa / House Number *</Text>
            <TextInput
              style={[styles.input, bookingError && { borderColor: colors.danger }]}
              placeholder="e.g. Flat 304, Tower B"
              placeholderTextColor={colors.textMuted}
              value={flatNumber}
              onChangeText={(t) => {
                setFlatNumber(t);
                if (bookingError) setBookingError("");
              }}
            />
            {bookingError ? (
              <Text style={styles.bookingErrorText}>{bookingError}</Text>
            ) : null}

            {/* Time Slot */}
            <Text style={styles.inputLabel}>Preferred Visit Timing</Text>
            <TextInput
              style={styles.input}
              placeholder="e.g. Today evening 5:00 PM"
              placeholderTextColor={colors.textMuted}
              value={timeSlot}
              onChangeText={setTimeSlot}
            />

            {/* Issue Details */}
            <Text style={styles.inputLabel}>Work Details / Notes</Text>
            <TextInput
              style={styles.input}
              placeholder="e.g. Kitchen tap leaking, please bring spare washers"
              placeholderTextColor={colors.textMuted}
              value={bookingNote}
              onChangeText={setBookingNote}
            />

            {/* Confirm Button */}
            <TouchableOpacity
              style={styles.confirmBtn}
              onPress={handleConfirmBooking}
              activeOpacity={0.8}
            >
              <Ionicons name="checkmark-done" size={20} color="#fff" />
              <Text style={styles.confirmBtnText}>
                {confirmed ? "Booking Confirmed..." : "Confirm & Send Booking"}
              </Text>
            </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    padding: 18,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: colors.borderLight,
    ...shadows.card,
  },
  row: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 10,
    marginBottom: 10,
  },
  name: {
    fontWeight: "800",
    fontSize: 17,
    color: colors.text,
    letterSpacing: -0.2,
    flexShrink: 1,
  },
  category: {
    fontSize: 13.5,
    color: colors.textMuted,
    marginTop: 2,
    fontWeight: "600",
  },
  priceContainer: {
    alignItems: "flex-end",
    backgroundColor: colors.primaryLight,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.sm,
    flexShrink: 0,
    borderWidth: 1,
    borderColor: "rgba(13,122,95,0.15)",
  },
  priceLabel: {
    fontSize: 10.5,
    color: colors.primaryDark,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  priceValue: {
    fontSize: 16,
    fontWeight: "900",
    color: colors.primaryDark,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 16,
    flexWrap: "wrap",
  },
  metaBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#FEF3C7",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radii.pill,
  },
  ratingText: {
    fontSize: 13,
    fontWeight: "800",
    color: "#92400E",
  },
  metaItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: colors.surfaceSubtle,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radii.pill,
  },
  metaText: {
    fontSize: 12.5,
    color: colors.textMuted,
    fontWeight: "600",
  },
  description: {
    fontSize: 13.5,
    color: colors.textSecondary,
    lineHeight: 19,
    marginBottom: 14,
  },
  bookingErrorText: {
    fontSize: 12.5,
    color: colors.danger,
    fontWeight: "700",
    marginTop: -6,
    marginBottom: 8,
  },
  actionsRow: {
    flexDirection: "row",
    gap: 12,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
  },
  callBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: colors.primary,
    height: 50,
    borderRadius: radii.md,
    ...shadows.button,
  },
  callBtnText: {
    color: "#fff",
    fontWeight: "800",
    fontSize: 15,
  },
  bookBtn: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.background,
    borderWidth: 1.5,
    borderColor: colors.border,
    height: 50,
    borderRadius: radii.md,
  },
  bookBtnText: {
    color: colors.text,
    fontWeight: "800",
    fontSize: 15,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.65)",
    justifyContent: "flex-end",
  },
  modalCard: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: 20,
    maxHeight: "90%",
    maxWidth: 520,
    width: "100%",
    alignSelf: "center",
    ...shadows.cardHover,
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 10,
    marginBottom: 4,
  },
  modalTitle: {
    fontSize: 18.5,
    fontWeight: "800",
    color: colors.text,
    flexShrink: 1,
  },
  modalCategory: {
    fontSize: 14,
    color: colors.textMuted,
    marginBottom: 14,
  },
  splitBox: {
    backgroundColor: colors.primaryLight,
    borderWidth: 1.5,
    borderColor: colors.primary,
    borderRadius: 14,
    padding: 14,
    marginBottom: 16,
  },
  splitRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
    marginBottom: 6,
  },
  splitLabel: {
    fontSize: 13.5,
    color: colors.text,
    fontWeight: "600",
  },
  splitValue: {
    fontSize: 14.5,
    color: colors.text,
    fontWeight: "700",
  },
  splitDivider: {
    height: 1,
    backgroundColor: "rgba(13,122,95,0.2)",
    marginVertical: 8,
  },
  splitTotalLabel: {
    flex: 1,
    minWidth: 0,
    fontSize: 15,
    fontWeight: "800",
    color: colors.primaryDark,
  },
  splitTotalValue: {
    flexShrink: 0,
    fontSize: 20,
    fontWeight: "900",
    color: colors.primaryDark,
  },
  splitNote: {
    fontSize: 11.5,
    color: colors.primaryDark,
    marginTop: 8,
    lineHeight: 16,
  },
  inputLabel: {
    fontSize: 13.5,
    fontWeight: "700",
    color: colors.text,
    marginBottom: 6,
    marginTop: 4,
  },
  input: {
    backgroundColor: colors.background,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    height: 46,
    fontSize: 14.5,
    color: colors.text,
    marginBottom: 10,
  },
  confirmBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: colors.primary,
    borderRadius: 14,
    height: 52,
    marginTop: 10,
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 3,
  },
  confirmBtnText: {
    color: "#fff",
    fontWeight: "800",
    fontSize: 15.5,
  },
});
