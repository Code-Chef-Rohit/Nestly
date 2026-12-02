import React, { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  RefreshControl,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Clipboard from "expo-clipboard";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import colors, { shadows, radii } from "../theme/colors";
import PostCard from "../components/PostCard";
import { FEED_CATEGORIES } from "../constants/categories";
import { supabase, isSupabaseConfigured } from "../config/supabase";
import { useAuth } from "../context/AuthContext";
import { showAlert } from "../utils/platformAlert";
import { notifyModerationAlert } from "../services/emailClient";
import {
  PUBLIC_COMMUNITY,
  PUBLIC_GUEST_USER,
  STARTER_COMMENTS,
  STARTER_POSTS,
  STORAGE_KEYS,
  isUuid,
} from "../constants/publicDefaults";
import {
  AUTO_HIDE_THRESHOLD,
  REPORT_REASONS,
  applyPostReport,
  isPostHidden,
  validateReplyContent,
} from "../utils/moderation";

export default function CommunityFeedScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const { community, user } = useAuth();
  const activeCommunity = community || PUBLIC_COMMUNITY;
  const currentUserId = user?.id || PUBLIC_GUEST_USER.id;
  const [filter, setFilter] = useState("All");
  const [searchQuery, setSearchQuery] = useState("");
  const queryClient = useQueryClient();

  // Comments / Replies Modal State
  const [activePost, setActivePost] = useState(null);
  const [replyText, setReplyText] = useState("");

  // Post Report Modal State
  const [reportingPost, setReportingPost] = useState(null);
  const [reportReason, setReportReason] = useState(REPORT_REASONS[0]);
  const [reportDetails, setReportDetails] = useState("");
  const [submittingReport, setSubmittingReport] = useState(false);

  // Persisted comments map query
  const { data: commentsMap = STARTER_COMMENTS } = useQuery({
    queryKey: ["community_comments"],
    queryFn: async () => {
      try {
        const rawComments = await AsyncStorage.getItem(STORAGE_KEYS.LOCAL_COMMENTS);
        if (rawComments) {
          return { ...STARTER_COMMENTS, ...JSON.parse(rawComments) };
        }
      } catch (e) {}
      return { ...STARTER_COMMENTS };
    },
    staleTime: Infinity,
  });

  // Cached Query using TanStack React Query
  const {
    data: posts = [],
    isLoading,
    isRefetching,
    refetch,
  } = useQuery({
    queryKey: ["community_posts", activeCommunity.id],
    queryFn: async () => {
      let localPosts = [];
      let localComments = { ...STARTER_COMMENTS };
      let localLikes = {};
      let localReports = {};

      try {
        const [rawPosts, rawComments, rawLikes, rawReports] = await Promise.all([
          AsyncStorage.getItem(STORAGE_KEYS.LOCAL_POSTS),
          AsyncStorage.getItem(STORAGE_KEYS.LOCAL_COMMENTS),
          AsyncStorage.getItem(STORAGE_KEYS.LOCAL_LIKES),
          AsyncStorage.getItem(STORAGE_KEYS.POST_REPORTS),
        ]);
        if (rawPosts) {
          const parsed = JSON.parse(rawPosts);
          localPosts = parsed.filter(
            (p) => !p.community_id || p.community_id === activeCommunity.id
          );
        }
        if (rawComments) {
          localComments = { ...STARTER_COMMENTS, ...JSON.parse(rawComments) };
        }
        if (rawLikes) {
          localLikes = JSON.parse(rawLikes);
        }
        if (rawReports) {
          localReports = JSON.parse(rawReports) || {};
        }
      } catch (e) {
        // ignore storage read error
      }

      let remotePosts = [];
      if (isSupabaseConfigured && isUuid(activeCommunity.id)) {
        try {
          const { data, error } = await supabase
            .from("posts")
            .select("*, users(name)")
            .eq("community_id", activeCommunity.id)
            .order("created_at", { ascending: false });
          if (!error && data) {
            remotePosts = data;
          } else {
            throw error || new Error("Relation query failed");
          }
        } catch (relErr) {
          try {
            const { data: standaloneData } = await supabase
              .from("posts")
              .select("*")
              .eq("community_id", activeCommunity.id)
              .order("created_at", { ascending: false });
            remotePosts = standaloneData || [];
          } catch (e) {}
        }
      }

      const normalizedRemote = remotePosts.map((p) => ({
        id: p.id,
        author: p.users?.name || "Neighbour",
        category: p.category || "General",
        content: p.content,
        image: p.image,
        time: new Date(p.created_at).toLocaleDateString(),
        likes: 0,
        comments: (localComments[p.id] || []).length,
        liked: false,
        report_count: p.report_count || 0,
        is_hidden: Boolean(p.is_hidden),
      }));

      const combined = [...localPosts, ...normalizedRemote];
      const finalPosts =
        combined.length > 0
          ? [...combined, ...(activeCommunity.isPublicDefault ? STARTER_POSTS : [])]
          : STARTER_POSTS;

      const seen = new Set();
      return finalPosts
        .filter((p) => {
          if (seen.has(p.id)) return false;
          seen.add(p.id);
          return !isPostHidden(p, localReports, currentUserId);
        })
        .map((p) => {
          const isLiked = localLikes[p.id] !== undefined ? Boolean(localLikes[p.id]) : Boolean(p.liked);
          const baseLikes = Number(p.likes) || 0;
          const adjustedLikes =
            localLikes[p.id] === true && !p.liked
              ? baseLikes + 1
              : localLikes[p.id] === false && p.liked
              ? Math.max(0, baseLikes - 1)
              : baseLikes;
          return {
            ...p,
            liked: isLiked,
            likes: adjustedLikes,
            comments:
              localComments[p.id] !== undefined ? localComments[p.id].length : p.comments || 0,
          };
        });
    },
    staleTime: 1000 * 60 * 3,
  });

  async function handleLike(postId) {
    let nextLikedState = true;
    queryClient.setQueryData(["community_posts", activeCommunity.id], (old = []) =>
      old.map((p) => {
        if (p.id !== postId) return p;
        nextLikedState = !p.liked;
        return {
          ...p,
          liked: nextLikedState,
          likes: p.liked ? Math.max(0, p.likes - 1) : p.likes + 1,
        };
      })
    );
    try {
      const rawLikes = await AsyncStorage.getItem(STORAGE_KEYS.LOCAL_LIKES);
      const likesMap = rawLikes ? JSON.parse(rawLikes) : {};
      likesMap[postId] = nextLikedState;
      await AsyncStorage.setItem(STORAGE_KEYS.LOCAL_LIKES, JSON.stringify(likesMap));
    } catch (e) {}
  }

  async function handleSharePost(post) {
    const text = `🏡 ${post.author} in ${activeCommunity.name} (${post.category}):\n"${post.content}"\n\nShared via Nestly V1`;
    if (Platform.OS === "web") {
      try {
        if (typeof navigator !== "undefined" && navigator.share) {
          await navigator.share({ title: "Nestly Community Post", text });
          return;
        }
      } catch (e) {
        if (e.name === "AbortError") return;
      }
      await Clipboard.setStringAsync(text);
      showAlert("Copied", "Post copied to clipboard!");
      return;
    }

    try {
      await Share.share({ message: text });
    } catch (e) {
      await Clipboard.setStringAsync(text);
      showAlert("Copied", "Post text copied to your clipboard.");
    }
  }

  async function handleAddReply() {
    if (!activePost) return;
    const now = Date.now();
    const existingReplies = commentsMap[activePost.id] || [];
    const myRecentReplies = existingReplies.filter(
      (r) =>
        r &&
        (r.userId === currentUserId ||
          (!r.userId && r.author === (user?.name || PUBLIC_GUEST_USER.name)))
    );
    const replyCheck = validateReplyContent(replyText, myRecentReplies, now);
    if (!replyCheck.valid) {
      if (replyCheck.reason !== "empty") {
        showAlert("Reply Not Allowed", replyCheck.message);
      }
      return;
    }

    const newReply = {
      id: `reply_${now}`,
      userId: currentUserId,
      author: user?.name || "Guest Neighbour",
      content: replyText.trim(),
      normalizedContent: replyCheck.normalizedContent,
      timestamp: now,
      time: "Just now",
    };

    const updatedForPost = [...existingReplies, newReply];
    const nextMap = { ...commentsMap, [activePost.id]: updatedForPost };
    queryClient.setQueryData(["community_comments"], nextMap);
    setReplyText("");

    try {
      await AsyncStorage.setItem(STORAGE_KEYS.LOCAL_COMMENTS, JSON.stringify(nextMap));
    } catch (e) {}

    if (
      isSupabaseConfigured &&
      isUuid(user?.id) &&
      isUuid(activePost.id)
    ) {
      try {
        await supabase.from("comments").insert({
          post_id: activePost.id,
          user_id: user.id,
          content: newReply.content,
        });
      } catch (e) {}
    }

    queryClient.setQueryData(["community_posts", activeCommunity.id], (old = []) =>
      old.map((p) =>
        p.id === activePost.id ? { ...p, comments: updatedForPost.length } : p
      )
    );
  }

  function handleOpenReport(post) {
    setReportingPost(post);
    setReportReason(REPORT_REASONS[0]);
    setReportDetails("");
  }

  async function handleSubmitReport() {
    if (!reportingPost || submittingReport) return;
    setSubmittingReport(true);
    try {
      let existingReports = {};
      try {
        const raw = await AsyncStorage.getItem(STORAGE_KEYS.POST_REPORTS);
        existingReports = raw ? JSON.parse(raw) || {} : {};
      } catch (e) {}

      const result = applyPostReport(
        existingReports,
        reportingPost.id,
        currentUserId,
        reportReason,
        reportDetails
      );

      if (result.alreadyReported) {
        setReportingPost(null);
        showAlert("Already Reported", "You have already reported this post.");
        return;
      }

      try {
        await AsyncStorage.setItem(
          STORAGE_KEYS.POST_REPORTS,
          JSON.stringify(result.nextReportsMap)
        );
      } catch (e) {}

      // Sync to Supabase if authenticated UUID user & post
      if (isSupabaseConfigured && isUuid(user?.id) && isUuid(reportingPost.id)) {
        try {
          const { error } = await supabase.from("post_reports").insert({
            post_id: reportingPost.id,
            reporter_id: user.id,
            reason: reportReason,
            details: reportDetails.trim() || null,
          });
          if (error) {
            console.warn("Supabase report sync notice:", error.message);
          }
        } catch (e) {}
      }

      // Immediately hide reported post from the feed cache
      const reportedId = reportingPost.id;
      const trimmedDetails = reportDetails.trim();
      const moderatorRecipient =
        activeCommunity?.moderatorEmail ||
        activeCommunity?.adminEmail ||
        (user?.email && !user?.isGuest ? user.email : null);
      if (moderatorRecipient) {
        void notifyModerationAlert({
          to: moderatorRecipient,
          postId: reportedId,
          communityName: activeCommunity.name,
          reason: reportReason,
          details: trimmedDetails,
          reportCount: result.reportCount,
          autoHidden: result.autoHidden,
        }).catch(() => {});
      }
      queryClient.setQueryData(["community_posts", activeCommunity.id], (old = []) =>
        (Array.isArray(old) ? old : []).filter((p) => p.id !== reportedId)
      );
      await queryClient.invalidateQueries({ queryKey: ["dashboard_stats"] });

      setReportingPost(null);
      setReportDetails("");

      if (result.autoHidden) {
        showAlert(
          "Post Auto-Hidden",
          `Thank you! This post reached ${AUTO_HIDE_THRESHOLD} community reports and has been automatically hidden from everyone's feed.`
        );
      } else {
        showAlert(
          "Report Submitted",
          "Thank you for keeping Nestly safe. This post has been hidden from your feed."
        );
      }
    } finally {
      setSubmittingReport(false);
    }
  }

  const filteredPosts = posts.filter((p) => {
    const matchesCategory = filter === "All" || p.category === filter;
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      p.content?.toLowerCase().includes(q) ||
      p.author?.toLowerCase().includes(q) ||
      p.category?.toLowerCase().includes(q);
    return matchesCategory && matchesSearch;
  });

  const activeReplies = activePost ? commentsMap[activePost.id] || [] : [];

  return (
    <View style={[styles.container, { paddingTop: Math.max(insets.top, 16) + 8 }]}>
      <View style={styles.contentWrap}>
        {/* Header */}
        <View style={styles.header}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.title} numberOfLines={1}>Community Feed</Text>
            <View style={styles.locationChip}>
              <Ionicons name="location-sharp" size={14} color={colors.primary} />
              <Text style={styles.subtitle} numberOfLines={1}>
                {activeCommunity.name}
              </Text>
            </View>
          </View>
          <TouchableOpacity
            style={styles.postBtn}
            onPress={() => navigation.navigate("CreatePost")}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Create Post"
          >
            <Ionicons name="add" size={20} color="#fff" />
            <Text style={styles.postBtnText}>Post</Text>
          </TouchableOpacity>
        </View>

        {/* Search Bar */}
        <View style={styles.searchBox}>
          <Ionicons name="search" size={18} color={colors.textMuted} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search posts, neighbours, or topics..."
            placeholderTextColor={colors.textMuted}
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery("")}>
              <Ionicons name="close-circle" size={18} color={colors.textMuted} />
            </TouchableOpacity>
          )}
        </View>

        {/* Filter Categories */}
        <View style={{ height: 50, marginBottom: 8 }}>
          <FlatList
            horizontal
            showsHorizontalScrollIndicator={false}
            data={["All", ...FEED_CATEGORIES]}
            keyExtractor={(c) => c}
            contentContainerStyle={styles.filterBar}
            renderItem={({ item }) => {
              const active = filter === item;
              return (
                <TouchableOpacity
                  style={[styles.chip, active && styles.chipActive]}
                  onPress={() => setFilter(item)}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>
                    {item}
                  </Text>
                </TouchableOpacity>
              );
            }}
          />
        </View>

        {/* Posts List */}
        {isLoading ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={styles.loadingText}>Loading community feed...</Text>
          </View>
        ) : (
          <FlatList
            data={filteredPosts}
            keyExtractor={(p) => p.id}
            contentContainerStyle={styles.listContent}
            refreshControl={
              <RefreshControl
                refreshing={isRefetching}
                onRefresh={refetch}
                colors={[colors.primary]}
              />
            }
            renderItem={({ item }) => (
              <PostCard
                post={item}
                onLike={handleLike}
                onReply={(post) => setActivePost(post)}
                onShare={handleSharePost}
                onReport={handleOpenReport}
              />
            )}
            ListEmptyComponent={
              <View style={styles.emptyContainer}>
                <View style={styles.emptyIconCircle}>
                  <Ionicons name="chatbubbles-outline" size={42} color={colors.primary} />
                </View>
                <Text style={styles.emptyText}>
                  {searchQuery
                    ? `No posts matching "${searchQuery}"`
                    : `No posts in ${activeCommunity.name} yet.`}
                </Text>
                <Text style={styles.emptySub}>
                  Share news, ask questions, or say hello to your neighbours!
                </Text>
                <TouchableOpacity
                  style={styles.firstPostBtn}
                  onPress={() => navigation.navigate("CreatePost")}
                >
                  <Ionicons name="create-outline" size={18} color="#fff" />
                  <Text style={styles.firstPostBtnText}>Create a Post</Text>
                </TouchableOpacity>
              </View>
            }
          />
        )}
      </View>

      {/* Replies / Comments Modal */}
      <Modal
        visible={Boolean(activePost)}
        transparent
        animationType="slide"
        onRequestClose={() => setActivePost(null)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <View style={[styles.modalCard, { paddingBottom: Math.max(insets.bottom, 22) + 10 }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { flex: 1, minWidth: 0 }]} numberOfLines={1}>
                Replies to {activePost?.author}
              </Text>
              <TouchableOpacity
                onPress={() => setActivePost(null)}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                accessibilityRole="button"
                accessibilityLabel="Close replies modal"
              >
                <Ionicons name="close-circle" size={28} color={colors.textMuted} />
              </TouchableOpacity>
            </View>

            <View style={styles.modalPostPreview}>
              <Text
                style={styles.modalPostPreviewText}
                numberOfLines={3}
                ellipsizeMode="tail"
              >
                {activePost?.content}
              </Text>
            </View>

            <FlatList
              data={activeReplies}
              keyExtractor={(r) => r.id}
              style={{ maxHeight: 260 }}
              contentContainerStyle={{ paddingVertical: 8 }}
              renderItem={({ item }) => (
                <View style={styles.replyItem}>
                  <View style={styles.replyHeader}>
                    <Text style={styles.replyAuthor}>{item.author}</Text>
                    <Text style={styles.replyTime}>{item.time}</Text>
                  </View>
                  <Text style={styles.replyContent}>{item.content}</Text>
                </View>
              )}
              ListEmptyComponent={
                <Text style={styles.noRepliesText}>
                  No replies yet. Be the first neighbour to respond!
                </Text>
              }
            />

            <View style={styles.replyInputRow}>
              <TextInput
                style={styles.replyInput}
                placeholder="Write a helpful reply..."
                placeholderTextColor={colors.textMuted}
                value={replyText}
                onChangeText={setReplyText}
              />
              <TouchableOpacity
                style={styles.sendReplyBtn}
                onPress={handleAddReply}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel="Send reply"
              >
                <Ionicons name="send" size={18} color="#fff" />
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Report Post Modal */}
      <Modal
        visible={Boolean(reportingPost)}
        transparent
        animationType="slide"
        onRequestClose={() => {
          if (!submittingReport) setReportingPost(null);
        }}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <View style={[styles.modalCard, { paddingBottom: Math.max(insets.bottom, 22) + 10 }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { flex: 1, minWidth: 0 }]} numberOfLines={1}>
                Report Unwanted Post
              </Text>
              <TouchableOpacity
                onPress={() => {
                  if (!submittingReport) setReportingPost(null);
                }}
                disabled={submittingReport}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                accessibilityRole="button"
                accessibilityLabel="Close report modal"
              >
                <Ionicons name="close-circle" size={28} color={colors.textMuted} />
              </TouchableOpacity>
            </View>

            <View style={styles.modalPostPreview}>
              <Text
                style={styles.modalPostPreviewText}
                numberOfLines={3}
                ellipsizeMode="tail"
              >
                {reportingPost?.author}: "{reportingPost?.content}"
              </Text>
            </View>

            <Text style={styles.reportSectionLabel}>Why are you reporting this post?</Text>
            <View style={styles.reasonList}>
              {REPORT_REASONS.map((reason) => {
                const selected = reportReason === reason;
                return (
                  <TouchableOpacity
                    key={reason}
                    style={[styles.reasonOption, selected && styles.reasonOptionActive]}
                    onPress={() => setReportReason(reason)}
                    activeOpacity={0.7}
                  >
                    <Ionicons
                      name={selected ? "radio-button-on" : "radio-button-off"}
                      size={18}
                      color={selected ? colors.danger : colors.textMuted}
                    />
                    <Text
                      style={[
                        styles.reasonOptionText,
                        selected && styles.reasonOptionTextActive,
                      ]}
                    >
                      {reason}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <TextInput
              style={styles.reportDetailsInput}
              placeholder="Optional note for community moderators..."
              placeholderTextColor={colors.textMuted}
              value={reportDetails}
              onChangeText={setReportDetails}
              maxLength={300}
            />

            <TouchableOpacity
              style={[styles.submitReportBtn, submittingReport && { opacity: 0.7 }]}
              onPress={handleSubmitReport}
              disabled={submittingReport}
              activeOpacity={0.8}
            >
              <Ionicons name="flag" size={18} color="#fff" />
              <Text style={styles.submitReportBtnText}>
                {submittingReport ? "Submitting..." : "Report & Hide Post"}
              </Text>
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  contentWrap: {
    flex: 1,
    width: "100%",
    maxWidth: 540,
    alignSelf: "center",
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 16,
    marginBottom: 14,
    gap: 10,
  },
  title: {
    fontSize: 22,
    fontWeight: "900",
    color: colors.text,
    letterSpacing: -0.3,
  },
  locationChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 4,
  },
  subtitle: {
    fontSize: 13.5,
    color: colors.textMuted,
    fontWeight: "600",
    flexShrink: 1,
  },
  postBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: colors.primary,
    borderRadius: radii.pill,
    paddingHorizontal: 15,
    paddingVertical: 9,
    flexShrink: 0,
    ...shadows.button,
  },
  postBtnText: {
    color: "#fff",
    fontWeight: "900",
    fontSize: 15,
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderLight,
    borderRadius: radii.md,
    paddingHorizontal: 14,
    height: 46,
    marginHorizontal: 16,
    marginBottom: 12,
    gap: 8,
    ...shadows.sm,
  },
  searchInput: {
    flex: 1,
    fontSize: 14.5,
    color: colors.text,
  },
  filterBar: {
    paddingHorizontal: 16,
    gap: 8,
    alignItems: "center",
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
  listContent: {
    padding: 16,
    paddingTop: 8,
    paddingBottom: 32,
  },
  center: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  loadingText: {
    marginTop: 14,
    fontSize: 15,
    color: colors.textMuted,
    fontWeight: "600",
  },
  emptyContainer: {
    alignItems: "center",
    justifyContent: "center",
    marginTop: 50,
    paddingHorizontal: 24,
  },
  emptyIconCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: colors.primaryLight,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  emptyText: {
    fontSize: 17,
    fontWeight: "800",
    color: colors.text,
    textAlign: "center",
  },
  emptySub: {
    marginTop: 6,
    fontSize: 14,
    color: colors.textMuted,
    textAlign: "center",
    lineHeight: 20,
    marginBottom: 20,
  },
  firstPostBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: colors.primary,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 14,
  },
  firstPostBtnText: {
    color: "#fff",
    fontWeight: "800",
    fontSize: 15,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.6)",
    justifyContent: "flex-end",
  },
  modalCard: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: 20,
    maxHeight: "88%",
    maxWidth: 540,
    width: "100%",
    alignSelf: "center",
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 10,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: "900",
    color: colors.text,
  },
  modalPostPreview: {
    backgroundColor: colors.background,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: radii.md,
    marginBottom: 12,
  },
  modalPostPreviewText: {
    fontSize: 13.5,
    color: colors.textSecondary,
    lineHeight: 19,
  },
  replyItem: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radii.md,
    padding: 12,
    marginBottom: 8,
  },
  replyHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 4,
  },
  replyAuthor: {
    fontSize: 13.5,
    fontWeight: "800",
    color: colors.text,
  },
  replyTime: {
    fontSize: 12,
    color: colors.textMuted,
  },
  replyContent: {
    fontSize: 14,
    color: colors.textSecondary,
    lineHeight: 20,
  },
  noRepliesText: {
    textAlign: "center",
    color: colors.textMuted,
    fontSize: 13.5,
    paddingVertical: 20,
  },
  replyInputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 10,
  },
  replyInput: {
    flex: 1,
    backgroundColor: colors.background,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radii.pill,
    paddingHorizontal: 16,
    height: 46,
    fontSize: 14.5,
    color: colors.text,
  },
  sendReplyBtn: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
    ...shadows.button,
  },
  reportSectionLabel: {
    fontSize: 14,
    fontWeight: "800",
    color: colors.text,
    marginBottom: 8,
  },
  reasonList: {
    gap: 8,
    marginBottom: 12,
  },
  reasonOption: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.background,
  },
  reasonOptionActive: {
    borderColor: colors.danger,
    backgroundColor: colors.dangerLight,
  },
  reasonOptionText: {
    fontSize: 14,
    fontWeight: "600",
    color: colors.textSecondary,
  },
  reasonOptionTextActive: {
    color: colors.danger,
    fontWeight: "800",
  },
  reportDetailsInput: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: 14,
    height: 44,
    fontSize: 14,
    color: colors.text,
    marginBottom: 14,
  },
  submitReportBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: colors.danger,
    borderRadius: radii.pill,
    height: 48,
    ...shadows.button,
  },
  submitReportBtnText: {
    color: "#fff",
    fontWeight: "800",
    fontSize: 15,
  },
});
