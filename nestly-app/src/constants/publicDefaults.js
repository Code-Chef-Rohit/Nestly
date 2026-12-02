export const PUBLIC_COMMUNITY = {
  id: "public-nestly-v1",
  name: "Nestly Public Square",
  address: "Open Access • All Neighbourhoods",
  isPublicDefault: true,
};

export const PUBLIC_GUEST_USER = {
  id: "guest_public_v1",
  name: "Guest Neighbour",
  email: "public@nestly.app",
  phone: null,
  profile_photo: null,
  isGuest: true,
};

export const STORAGE_KEYS = {
  LOCAL_SERVICES: "@nestly_local_services",
  LOCAL_POSTS: "@nestly_local_posts",
  LOCAL_COMMENTS: "@nestly_local_comments",
  LOCAL_LIKES: "@nestly_local_likes",
  LOCAL_ISSUES: "@nestly_local_issues",
  LOCAL_COMMUNITIES: "@nestly_local_communities",
  POST_REPORTS: "@nestly_post_reports",
  MODERATION_RATE_LOG: "@nestly_moderation_rate_log",
};

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value) {
  return typeof value === "string" && UUID_REGEX.test(value);
}

export const STARTER_POSTS = [];

export const STARTER_COMMENTS = {};

export const STARTER_SERVICES = [];

export const STARTER_ISSUES = [];
