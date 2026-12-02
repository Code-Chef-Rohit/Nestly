import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useQuery } from "@tanstack/react-query";
import colors, { shadows, radii } from "../theme/colors";
import ServiceCard from "../components/ServiceCard";
import IssueCard from "../components/IssueCard";
import { SERVICE_CATEGORIES } from "../constants/categories";
import { supabase, isSupabaseConfigured } from "../config/supabase";
import { useAuth } from "../context/AuthContext";
import {
  PUBLIC_COMMUNITY,
  STARTER_ISSUES,
  STARTER_SERVICES,
  STORAGE_KEYS,
  isUuid,
} from "../constants/publicDefaults";

export default function ServicesScreen({ navigation, route }) {
  const insets = useSafeAreaInsets();
  const { community, user } = useAuth();
  const activeCommunity = community || PUBLIC_COMMUNITY;
  const [tab, setTab] = useState(route?.params?.initialTab || "services"); // 'services' | 'issues'
  const [category, setCategory] = useState("All");
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    if (route?.params?.initialTab) {
      setTab(route.params.initialTab);
    }
  }, [route?.params?.initialTab]);

  // Community services query
  const {
    data: services = [],
    isLoading: servicesLoading,
    isRefetching: servicesRefetching,
    refetch: refetchServices,
  } = useQuery({
    queryKey: ["community_services", activeCommunity.id],
    queryFn: async () => {
      let localServices = [];
      try {
        const stored = await AsyncStorage.getItem(STORAGE_KEYS.LOCAL_SERVICES);
        if (stored) {
          localServices = JSON.parse(stored);
        }
      } catch (e) {
        // ignore storage read error
      }

      let remoteServices = [];
      if (isSupabaseConfigured) {
        try {
          let query = supabase.from("services").select("*").order("created_at", { ascending: false });
          if (isUuid(activeCommunity.id)) {
            query = query.or(`community_id.eq.${activeCommunity.id},community_id.is.null`);
          }
          const { data, error } = await query;
          if (!error && Array.isArray(data)) {
            remoteServices = data;
          }
        } catch (netErr) {
          console.warn("Supabase remote services fetch notice:", netErr?.message || netErr);
        }
      }

      // Merge local, remote, and starter services, deduplicating by ID and name
      const combined = [...localServices];
      const seenIds = new Set(combined.map((s) => s.id));
      const seenNames = new Set(combined.map((s) => s.name?.toLowerCase()));

      for (const item of remoteServices) {
        if (!seenIds.has(item.id) && !seenNames.has(item.name?.toLowerCase())) {
          combined.push(item);
          seenIds.add(item.id);
          if (item.name) seenNames.add(item.name.toLowerCase());
        }
      }

      if (activeCommunity.isPublicDefault || combined.length === 0) {
        for (const item of STARTER_SERVICES) {
          if (!seenIds.has(item.id) && !seenNames.has(item.name?.toLowerCase())) {
            combined.push(item);
            seenIds.add(item.id);
          }
        }
      }

      return combined;
    },
    staleTime: 1000 * 60 * 3,
  });

  // Cached Issues Query (local + remote + starter public issues)
  const {
    data: issues = [],
    isLoading: issuesLoading,
    isRefetching: issuesRefetching,
    refetch: refetchIssues,
  } = useQuery({
    queryKey: ["user_issues", activeCommunity.id, user?.id || "public"],
    queryFn: async () => {
      let localIssues = [];
      try {
        const stored = await AsyncStorage.getItem(STORAGE_KEYS.LOCAL_ISSUES);
        if (stored) {
          localIssues = JSON.parse(stored);
        }
      } catch (e) {}

      let remoteIssues = [];
      if (isSupabaseConfigured && isUuid(user?.id)) {
        try {
          const { data, error } = await supabase
            .from("issues")
            .select("*")
            .eq("user_id", user.id)
            .order("created_at", { ascending: false });
          if (!error && Array.isArray(data)) {
            remoteIssues = data;
          }
        } catch (e) {}
      }

      const combined = [...localIssues];
      const seenIds = new Set(combined.map((i) => i.id));
      for (const item of remoteIssues) {
        if (!seenIds.has(item.id)) {
          combined.push(item);
          seenIds.add(item.id);
        }
      }

      if (activeCommunity.isPublicDefault || combined.length === 0) {
        for (const item of STARTER_ISSUES) {
          if (!seenIds.has(item.id)) {
            combined.push(item);
            seenIds.add(item.id);
          }
        }
      }

      return combined;
    },
    staleTime: 1000 * 60 * 3,
  });

  const filteredServices = services.filter((s) => {
    const matchesCategory =
      category === "All" || s.category?.toLowerCase().includes(category.toLowerCase());
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      s.name?.toLowerCase().includes(q) ||
      s.category?.toLowerCase().includes(q) ||
      s.description?.toLowerCase().includes(q);
    return matchesCategory && matchesSearch;
  });

  const isCurrentLoading = tab === "services" ? servicesLoading : issuesLoading;
  const isCurrentRefetching = tab === "services" ? servicesRefetching : issuesRefetching;
  const handleRefresh = tab === "services" ? refetchServices : refetchIssues;

  return (
    <View style={[styles.container, { paddingTop: Math.max(insets.top, 16) + 8 }]}>
      <View style={styles.contentWrap}>
        {/* Header Row */}
        <View style={styles.headerRow}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.title} numberOfLines={1}>Services & Help</Text>
            <Text style={styles.subtitle} numberOfLines={1}>
              Verified local pros for {community?.name || "your area"}
            </Text>
          </View>

          <TouchableOpacity
            style={styles.addServiceBtn}
            onPress={() => navigation.navigate("AddService")}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="List Your Service"
          >
            <Ionicons name="add" size={18} color="#fff" />
            <Text style={styles.addServiceBtnText}>List Service</Text>
          </TouchableOpacity>
        </View>

        {/* Big Accessible Tabs */}
        <View style={styles.tabRow}>
          <TouchableOpacity
            style={[styles.tab, tab === "services" && styles.tabActive]}
            onPress={() => setTab("services")}
            activeOpacity={0.8}
          >
            <Ionicons
              name="construct"
              size={16}
              color={tab === "services" ? "#fff" : colors.textMuted}
            />
            <Text style={[styles.tabText, tab === "services" && styles.tabTextActive]} numberOfLines={1}>
              Services ({services.length})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.tab, tab === "issues" && styles.tabActive]}
            onPress={() => setTab("issues")}
            activeOpacity={0.8}
          >
            <Ionicons
              name="clipboard"
              size={16}
              color={tab === "issues" ? "#fff" : colors.textMuted}
            />
            <Text style={[styles.tabText, tab === "issues" && styles.tabTextActive]} numberOfLines={1}>
              Reports ({issues.length})
            </Text>
          </TouchableOpacity>
        </View>

        {tab === "services" ? (
          <>
            {/* Monetization / Partner Banner */}
            <TouchableOpacity
              style={styles.partnerBanner}
              onPress={() => navigation.navigate("AddService")}
              activeOpacity={0.85}
            >
              <View style={styles.partnerIconCircle}>
                <Ionicons name="briefcase" size={20} color={colors.primary} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.partnerBannerTitle}>Offer a service in your area?</Text>
                <Text style={styles.partnerBannerSubtitle}>
                  List your service in {community?.name || "your community"} directory.
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.primary} />
            </TouchableOpacity>

            {/* Search Bar */}
            <View style={styles.searchBox}>
              <Ionicons name="search" size={18} color={colors.textMuted} />
              <TextInput
                style={styles.searchInput}
                placeholder="Search plumber, electrician, AC repair..."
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

            {/* Category Filter Chips */}
            <View style={{ height: 46, marginBottom: 8 }}>
              <FlatList
                horizontal
                showsHorizontalScrollIndicator={false}
                data={["All", ...SERVICE_CATEGORIES]}
                keyExtractor={(c) => c}
                contentContainerStyle={styles.filterBar}
                renderItem={({ item }) => {
                  const active = category === item;
                  return (
                    <TouchableOpacity
                      style={[styles.chip, active && styles.chipActive]}
                      onPress={() => setCategory(item)}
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

            {isCurrentLoading ? (
              <View style={styles.center}>
                <ActivityIndicator size="large" color={colors.primary} />
                <Text style={styles.loadingText}>Loading verified services...</Text>
              </View>
            ) : (
              <FlatList
                data={filteredServices}
                keyExtractor={(s) => String(s.id)}
                contentContainerStyle={styles.listContent}
                refreshControl={
                  <RefreshControl
                    refreshing={isCurrentRefetching}
                    onRefresh={handleRefresh}
                    colors={[colors.primary]}
                  />
                }
                renderItem={({ item }) => <ServiceCard service={item} />}
                ListEmptyComponent={
                  <View style={styles.emptyBox}>
                    <View style={styles.emptyIconCircle}>
                      <Ionicons name="construct-outline" size={40} color={colors.primary} />
                    </View>
                    <Text style={styles.emptyTitle}>
                      {category === "All"
                        ? `No services listed in ${community?.name || "your area"} yet`
                        : `No ${category} listed yet`}
                    </Text>
                    <Text style={styles.emptySub}>
                      Be the first to list a service and connect with neighbours who need assistance.
                    </Text>
                    <TouchableOpacity
                      style={styles.firstServiceBtn}
                      onPress={() => navigation.navigate("AddService")}
                      activeOpacity={0.8}
                    >
                      <Ionicons name="add-circle" size={18} color="#fff" />
                      <Text style={styles.firstServiceBtnText}>List a Service</Text>
                    </TouchableOpacity>
                  </View>
                }
              />
            )}
          </>
        ) : (
          <>
            {isCurrentLoading ? (
              <View style={styles.center}>
                <ActivityIndicator size="large" color={colors.primary} />
                <Text style={styles.loadingText}>Loading reports...</Text>
              </View>
            ) : (
              <FlatList
                data={issues}
                keyExtractor={(i) => String(i.id)}
                contentContainerStyle={styles.listContent}
                refreshControl={
                  <RefreshControl
                    refreshing={isCurrentRefetching}
                    onRefresh={handleRefresh}
                    colors={[colors.primary]}
                  />
                }
                renderItem={({ item }) => <IssueCard issue={item} />}
                ListEmptyComponent={
                  <View style={styles.emptyBox}>
                    <View style={styles.emptyIconCircle}>
                      <Ionicons name="checkmark-done" size={40} color={colors.success} />
                    </View>
                    <Text style={styles.emptyTitle}>No Pending Issues</Text>
                    <Text style={styles.emptySub}>
                      Everything is in order! Any issues or maintenance requests you report will be tracked here.
                    </Text>
                  </View>
                }
              />
            )}
          </>
        )}
      </View>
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
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 16,
    marginBottom: 14,
    gap: 10,
  },
  title: {
    fontSize: 21,
    fontWeight: "900",
    color: colors.text,
    letterSpacing: -0.3,
  },
  subtitle: {
    fontSize: 13,
    color: colors.textMuted,
    marginTop: 2,
  },
  addServiceBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: radii.pill,
    flexShrink: 0,
    ...shadows.button,
  },
  addServiceBtnText: {
    color: "#fff",
    fontWeight: "800",
    fontSize: 13,
  },
  tabRow: {
    flexDirection: "row",
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    padding: 4,
    marginHorizontal: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: colors.borderLight,
    ...shadows.sm,
  },
  tab: {
    flex: 1,
    flexDirection: "row",
    gap: 6,
    paddingVertical: 11,
    paddingHorizontal: 8,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.md,
  },
  tabActive: {
    backgroundColor: colors.primary,
    ...shadows.sm,
  },
  tabText: {
    fontSize: 13.5,
    fontWeight: "700",
    color: colors.textMuted,
  },
  tabTextActive: {
    color: "#fff",
  },
  partnerBanner: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.primaryLight,
    borderWidth: 1.5,
    borderColor: "rgba(13,122,95,0.25)",
    borderRadius: radii.xl,
    padding: 14,
    marginHorizontal: 16,
    marginBottom: 12,
    gap: 12,
    ...shadows.card,
  },
  partnerIconCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: "#fff",
    alignItems: "center",
    justifyContent: "center",
    ...shadows.sm,
  },
  partnerBannerTitle: {
    fontSize: 14.5,
    fontWeight: "900",
    color: colors.primaryDark,
  },
  partnerBannerSubtitle: {
    fontSize: 12,
    color: colors.text,
    marginTop: 2,
    lineHeight: 16,
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderLight,
    borderRadius: radii.md,
    paddingHorizontal: 14,
    height: 44,
    marginHorizontal: 16,
    marginBottom: 10,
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
    borderWidth: 1.5,
    borderColor: colors.borderLight,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 7,
    backgroundColor: colors.surface,
    height: 38,
    justifyContent: "center",
  },
  chipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primaryDark,
  },
  chipText: {
    fontSize: 13,
    color: colors.textMuted,
    fontWeight: "700",
  },
  chipTextActive: {
    color: "#fff",
  },
  listContent: {
    padding: 16,
    paddingTop: 4,
    paddingBottom: 32,
  },
  center: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  loadingText: {
    marginTop: 12,
    fontSize: 15,
    color: colors.textMuted,
    fontWeight: "600",
  },
  emptyBox: {
    alignItems: "center",
    marginTop: 40,
    paddingHorizontal: 24,
  },
  emptyIconCircle: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: colors.primaryLight,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 14,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: "800",
    color: colors.text,
    textAlign: "center",
  },
  emptySub: {
    marginTop: 8,
    fontSize: 14,
    color: colors.textMuted,
    textAlign: "center",
    lineHeight: 20,
    marginBottom: 20,
  },
  firstServiceBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: colors.primary,
    paddingHorizontal: 20,
    paddingVertical: 13,
    borderRadius: 14,
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 3,
  },
  firstServiceBtnText: {
    color: "#fff",
    fontWeight: "800",
    fontSize: 15,
  },
});
