import React, { useState } from "react";
import {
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
import colors, { shadows, radii } from "../theme/colors";
import { FEED_CATEGORIES } from "../constants/categories";
import { supabase, isSupabaseConfigured } from "../config/supabase";
import { useAuth } from "../context/AuthContext";
import { useQueryClient } from "@tanstack/react-query";
import { showAlert } from "../utils/platformAlert";
import {
  PUBLIC_COMMUNITY,
  PUBLIC_GUEST_USER,
  STORAGE_KEYS,
  isUuid,
} from "../constants/publicDefaults";
import {
  BURST_WINDOW_MS,
  DUPLICATE_WINDOW_MS,
  checkRateLimit,
  validatePostContent,
} from "../utils/moderation";

export default function CreatePostScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const { community, user } = useAuth();
  const queryClient = useQueryClient();
  const [category, setCategory] = useState(FEED_CATEGORIES[0]);
  const [content, setContent] = useState("");
  const [posting, setPosting] = useState(false);

  async function handleSubmit() {
    const activeCommunity = community || PUBLIC_COMMUNITY;
    const currentUserId = user?.id || PUBLIC_GUEST_USER.id;
    const now = Date.now();

    // Load recent rate/post history for this user & community
    let rateLog = [];
    let existingLocalPosts = [];
    try {
      const [rawRateLog, rawLocalPosts] = await Promise.all([
        AsyncStorage.getItem(STORAGE_KEYS.MODERATION_RATE_LOG),
        AsyncStorage.getItem(STORAGE_KEYS.LOCAL_POSTS),
      ]);
      rateLog = rawRateLog ? JSON.parse(rawRateLog) : [];
      existingLocalPosts = rawLocalPosts ? JSON.parse(rawLocalPosts) : [];
    } catch (e) {
      // ignore storage read error
    }

    const userCommunityLogs = (Array.isArray(rateLog) ? rateLog : []).filter(
      (entry) =>
        entry &&
        entry.userId === currentUserId &&
        entry.communityId === activeCommunity.id
    );

    const rateCheck = checkRateLimit(
      userCommunityLogs.map((entry) => entry.timestamp),
      now
    );
    if (!rateCheck.allowed) {
      showAlert("Please Slow Down", rateCheck.message);
      return;
    }

    const contentCheck = validatePostContent(content, userCommunityLogs, now);
    if (!contentCheck.valid) {
      showAlert(
        contentCheck.reason === "empty" ? "Content Required" : "Post Not Allowed",
        contentCheck.message
      );
      return;
    }

    setPosting(true);
    try {
      let syncedToSupabase = false;
      // If authenticated UUID user + community, check Supabase first so DB rate limit is respected
      if (isSupabaseConfigured && isUuid(user?.id) && isUuid(activeCommunity.id)) {
        const { error } = await supabase.from("posts").insert({
          community_id: activeCommunity.id,
          user_id: user.id,
          category,
          content: content.trim(),
        });
        if (error) {
          if (error.message?.toLowerCase().includes("rate limit")) {
            showAlert("Please Slow Down", error.message);
            return;
          }
          console.warn("Supabase post sync notice:", error.message);
        } else {
          syncedToSupabase = true;
        }
      }

      const localPost = {
        id: `post_${now}_${Math.random().toString(36).slice(2, 6)}`,
        community_id: activeCommunity.id,
        user_id: currentUserId,
        author: user?.name || "Neighbour",
        category,
        content: content.trim(),
        time: "Just now",
        created_at: new Date(now).toISOString(),
        likes: 0,
        comments: 0,
        liked: false,
      };

      // 1. Record moderation rate log; only store local post if not already synced to Supabase
      const maxWindow = Math.max(BURST_WINDOW_MS, DUPLICATE_WINDOW_MS);
      const prunedLog = (Array.isArray(rateLog) ? rateLog : []).filter(
        (entry) => entry && typeof entry.timestamp === "number" && now - entry.timestamp <= maxWindow
      );
      const nextRateLog = [
        ...prunedLog,
        {
          userId: currentUserId,
          communityId: activeCommunity.id,
          timestamp: now,
          normalizedContent: contentCheck.normalizedContent,
        },
      ];

      try {
        const writes = [
          AsyncStorage.setItem(STORAGE_KEYS.MODERATION_RATE_LOG, JSON.stringify(nextRateLog)),
        ];
        if (!syncedToSupabase) {
          writes.push(
            AsyncStorage.setItem(
              STORAGE_KEYS.LOCAL_POSTS,
              JSON.stringify([localPost, ...(Array.isArray(existingLocalPosts) ? existingLocalPosts : [])])
            )
          );
        }
        await Promise.all(writes);
      } catch (storageErr) {
        console.warn("Local post storage notice:", storageErr.message);
      }

      // 2. Optimistic cache update when stored locally
      if (!syncedToSupabase) {
        queryClient.setQueryData(["community_posts", activeCommunity.id], (old = []) => [
          localPost,
          ...(Array.isArray(old) ? old : []),
        ]);
      }

      await queryClient.invalidateQueries({ queryKey: ["community_posts"] });
      await queryClient.invalidateQueries({ queryKey: ["dashboard_stats"] });

      if (Platform.OS === "web" && typeof window !== "undefined") {
        window.alert("Post Published! Your post is now visible to everyone in the community.");
        navigation.goBack();
      } else {
        Alert.alert(
          "Post Published",
          "Your post is now visible to all neighbours in your community.",
          [{ text: "View Feed", onPress: () => navigation.goBack() }]
        );
      }
    } catch (e) {
      showAlert("Posting Error", e.message || "Failed to publish post.");
    } finally {
      setPosting(false);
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
              accessibilityRole="button"
              accessibilityLabel="Cancel post"
            >
              <Ionicons name="close" size={26} color={colors.text} />
            </TouchableOpacity>
            <Text style={styles.title}>Create New Post</Text>
            <View style={{ width: 26 }} />
          </View>

          {/* Location Badge */}
          <View style={styles.locationBanner}>
            <Ionicons name="location-sharp" size={18} color={colors.primary} />
            <Text style={styles.locationBannerText}>
              Sharing in: <Text style={{ fontWeight: "800" }}>{community?.name || "My Community"}</Text>
            </Text>
          </View>

          {/* Category Picker */}
          <Text style={styles.label}>1. Select Category</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipRow}
          >
            {FEED_CATEGORIES.map((item) => {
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

          {/* Text Area */}
          <Text style={[styles.label, { marginTop: 18 }]}>2. What would you like to share?</Text>
          <TextInput
            style={styles.textArea}
            placeholder="Write your notice, request, question, or announcement here..."
            placeholderTextColor={colors.textMuted}
            multiline
            numberOfLines={6}
            value={content}
            onChangeText={setContent}
          />

          {/* Submit Button */}
          <TouchableOpacity
            style={styles.submitBtn}
            onPress={handleSubmit}
            disabled={posting}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Publish post"
          >
            <Ionicons name="send" size={20} color="#fff" />
            <Text style={styles.submitBtnText}>
              {posting ? "Publishing..." : "Publish to Community"}
            </Text>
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
    maxWidth: 540,
    alignSelf: "center",
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 16,
  },
  title: {
    fontSize: 20,
    fontWeight: "800",
    color: colors.text,
    letterSpacing: -0.3,
  },
  locationBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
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
  label: {
    fontSize: 16,
    fontWeight: "800",
    color: colors.text,
    marginBottom: 10,
    letterSpacing: -0.2,
  },
  chipRow: {
    gap: 10,
    paddingVertical: 4,
    marginBottom: 6,
  },
  chip: {
    borderWidth: 1,
    borderColor: colors.borderLight,
    borderRadius: radii.pill,
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: colors.surface,
    ...shadows.sm,
  },
  chipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primaryDark,
  },
  chipText: {
    fontSize: 14,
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
    borderRadius: radii.xl,
    padding: 16,
    minHeight: 140,
    fontSize: 16,
    color: colors.text,
    textAlignVertical: "top",
    lineHeight: 23,
    marginBottom: 24,
    ...shadows.sm,
  },
  submitBtn: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 8,
    backgroundColor: colors.primary,
    borderRadius: radii.pill,
    height: 54,
    ...shadows.button,
  },
  submitBtnText: {
    color: "#fff",
    fontWeight: "800",
    fontSize: 16.5,
  },
});
