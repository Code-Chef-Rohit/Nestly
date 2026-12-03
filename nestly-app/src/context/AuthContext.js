import React, { createContext, useContext, useEffect, useState } from "react";
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as WebBrowser from "expo-web-browser";
import { makeRedirectUri } from "expo-auth-session";
import { supabase, isSupabaseConfigured } from "../config/supabase";
import { PUBLIC_COMMUNITY, PUBLIC_GUEST_USER } from "../constants/publicDefaults";

WebBrowser.maybeCompleteAuthSession();

const AuthContext = createContext(null);

const STORAGE_KEY = "@nestly_session_v1";

export function AuthProvider({ children }) {
  const [user, setUser] = useState(PUBLIC_GUEST_USER);
  const [community, setCommunity] = useState(PUBLIC_COMMUNITY);
  const [loading, setLoading] = useState(true);

  async function hydrateAuthenticatedUser(authUser, currentCommunity) {
    const resolvedName =
      authUser.user_metadata?.full_name ||
      authUser.user_metadata?.name ||
      authUser.email?.split("@")[0] ||
      "Resident";

    try {
      await supabase.from("users").upsert({
        id: authUser.id,
        name: resolvedName,
        email: authUser.email,
      });
    } catch (e) {
      console.warn("User profile sync notice:", e.message);
    }

    const resolvedUser = {
      ...authUser,
      name: resolvedName,
      isGuest: false,
    };
    setUser(resolvedUser);

    let nextCommunity = currentCommunity || PUBLIC_COMMUNITY;
    try {
      const { data: memberRows } = await supabase
        .from("community_members")
        .select("community_id, communities(*)")
        .eq("user_id", authUser.id)
        .limit(1);

      if (memberRows && memberRows.length > 0 && memberRows[0].communities) {
        nextCommunity = memberRows[0].communities;
        setCommunity(nextCommunity);
      }
    } catch (err) {
      console.warn("Membership check notice:", err.message);
    }

    await persistSession(resolvedUser, nextCommunity);
    return resolvedUser;
  }

  useEffect(() => {
    const safetyTimer = setTimeout(() => {
      setLoading(false);
    }, 2500);

    restoreSession().finally(() => {
      clearTimeout(safetyTimer);
      setLoading(false);
    });

    let subscription = null;
    if (isSupabaseConfigured) {
      const { data } = supabase.auth.onAuthStateChange(async (event, session) => {
        if ((event === "SIGNED_IN" || event === "TOKEN_REFRESHED") && session?.user) {
          await hydrateAuthenticatedUser(session.user, community);
        } else if (event === "SIGNED_OUT") {
          setUser(PUBLIC_GUEST_USER);
          setCommunity(PUBLIC_COMMUNITY);
        }
      });
      subscription = data?.subscription;
    }

    return () => {
      clearTimeout(safetyTimer);
      subscription?.unsubscribe?.();
    };
  }, []);

  async function restoreSession() {
    try {
      // 1. Read persistent cache
      const raw = await AsyncStorage.getItem(STORAGE_KEY);
      let localCommunity = null;
      let localUser = null;
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          localCommunity = parsed.community || null;
          localUser = parsed.user || null;
          if (localCommunity) setCommunity(localCommunity);
          if (localUser) setUser(localUser);
        } catch (err) {
          console.warn("Session parse error:", err);
        }
      }

      // 2. Refresh Supabase session
      if (isSupabaseConfigured) {
        const { data } = await supabase.auth.getSession();
        if (data?.session?.user) {
          const authUser = data.session.user;
          const resolvedUser = {
            ...authUser,
            name: authUser.user_metadata?.name || authUser.email?.split("@")[0] || "Resident",
          };
          setUser(resolvedUser);

          // If no local community, query membership with safety timeout
          if (!localCommunity) {
            try {
              const { data: memberRows } = await supabase
                .from("community_members")
                .select("community_id, communities(*)")
                .eq("user_id", authUser.id)
                .limit(1);

              if (memberRows && memberRows.length > 0 && memberRows[0].communities) {
                const userCommunity = memberRows[0].communities;
                setCommunity(userCommunity);
                await persistSession(resolvedUser, userCommunity);
              }
            } catch (err) {
              console.warn("Membership check notice:", err);
            }
          }
        }
      }
    } catch (e) {
      console.warn("Failed to restore session", e);
    }
  }

  async function persistSession(nextUser, nextCommunity) {
    try {
      await AsyncStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ user: nextUser, community: nextCommunity })
      );
    } catch (e) {
      console.warn("Error persisting session:", e);
    }
  }

  // Sign-in & Sign-up (strictly verified via Supabase — never lets invalid users through)
  async function signIn({ email, password, name, isSignUp = false }) {
    if (!isSupabaseConfigured || !supabase) {
      throw new Error("Authentication service is not configured. Please check Supabase settings.");
    }

    if (isSignUp) {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { name: name || "Resident" } },
      });
      if (error) throw error;
      if (data?.user && !data?.session) {
        throw new Error(
          "Account created! Please check your email and click the confirmation link before logging in."
        );
      }
      if (!data?.user) {
        throw new Error("Could not create account. Please try again.");
      }
      return await hydrateAuthenticatedUser(data.user, community);
    }

    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    if (error) throw error;
    if (!data?.user || !data?.session) {
      throw new Error("Invalid email or password.");
    }
    return await hydrateAuthenticatedUser(data.user, community);
  }

  async function signInWithGoogle() {
    if (!isSupabaseConfigured || !supabase) {
      throw new Error("Google sign-in requires Supabase configuration.");
    }

    if (Platform.OS === "web" && typeof window !== "undefined") {
      const redirectTo = window.location.origin;
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo,
        },
      });
      if (error) throw error;
      return null;
    }

    const redirectUrl = makeRedirectUri({ scheme: "nestly" });
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: redirectUrl,
        skipBrowserRedirect: true,
      },
    });

    if (error) throw error;
    if (!data?.url) {
      throw new Error("Could not start Google sign-in.");
    }

    const result = await WebBrowser.openAuthSessionAsync(data.url, redirectUrl);
    if (result.type !== "success" || !result.url) {
      throw new Error("Google sign-in was cancelled.");
    }

    // Handle PKCE ?code= flow
    const parsedUrl = new URL(result.url);
    const code = parsedUrl.searchParams.get("code");
    if (code) {
      const { data: exchangeData, error: exchangeErr } =
        await supabase.auth.exchangeCodeForSession(code);
      if (exchangeErr) throw exchangeErr;
      if (exchangeData?.user) {
        return await hydrateAuthenticatedUser(exchangeData.user, community);
      }
    }

    // Handle implicit #access_token= flow
    const hash = result.url.split("#")[1];
    if (hash) {
      const params = new URLSearchParams(hash);
      const access_token = params.get("access_token");
      const refresh_token = params.get("refresh_token");
      if (access_token && refresh_token) {
        const { data: sessionData, error: sErr } = await supabase.auth.setSession({
          access_token,
          refresh_token,
        });
        if (sErr) throw sErr;
        if (sessionData?.user) {
          return await hydrateAuthenticatedUser(sessionData.user, community);
        }
      }
    }

    throw new Error("Google authentication could not be verified. Please try again.");
  }

  async function joinCommunity(nextCommunity) {
    setCommunity(nextCommunity);
    await persistSession(user || PUBLIC_GUEST_USER, nextCommunity);
    return nextCommunity;
  }

  async function continueAsGuest() {
    const nextUser = PUBLIC_GUEST_USER;
    const nextComm = community || PUBLIC_COMMUNITY;
    setUser(nextUser);
    setCommunity(nextComm);
    await persistSession(nextUser, nextComm);
    return nextUser;
  }

  async function signOut() {
    if (isSupabaseConfigured) {
      try {
        await supabase.auth.signOut();
      } catch (e) {}
    }
    setUser(PUBLIC_GUEST_USER);
    setCommunity(PUBLIC_COMMUNITY);
    await AsyncStorage.removeItem(STORAGE_KEY);
  }

  const value = {
    user,
    community,
    loading,
    isAuthenticated: Boolean(user),
    hasCommunity: Boolean(community),
    isGuest: Boolean(user?.isGuest),
    signIn,
    signInWithGoogle,
    continueAsGuest,
    signOut,
    joinCommunity,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
