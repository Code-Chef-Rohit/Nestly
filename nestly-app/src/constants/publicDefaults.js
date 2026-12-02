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

export const STARTER_POSTS = [
  {
    id: "starter-post-1",
    author: "Ananya Sharma",
    category: "General",
    content:
      "Welcome to Nestly V1! Everything is now open for public access — browse local pros, share updates, or report civic issues in 1 tap.",
    time: "Today",
    likes: 18,
    comments: 2,
    liked: false,
    isStarter: true,
  },
  {
    id: "starter-post-2",
    author: "Rajesh Verma",
    category: "Recommendation",
    content:
      "Highly recommend Ramesh Electricals for quick inverter & MCB repairs. Arrived within 25 minutes and charged a fair ₹199 visit fee.",
    time: "Today",
    likes: 12,
    comments: 1,
    liked: false,
    isStarter: true,
  },
  {
    id: "starter-post-3",
    author: "Meera Nair",
    category: "Event",
    content:
      "Sunday Morning Community Walk & Park Cleanup starts at 7:00 AM near the Main Gate. Gloves and water bottles will be provided!",
    time: "Yesterday",
    likes: 24,
    comments: 1,
    liked: false,
    isStarter: true,
  },
  {
    id: "starter-post-4",
    author: "Suresh Iyer",
    category: "Lost & Found",
    content:
      "Found a set of car keys with a blue leather keychain near Block B visitor parking. Please message or check with Gate Security.",
    time: "2 days ago",
    likes: 7,
    comments: 0,
    liked: false,
    isStarter: true,
  },
];

export const STARTER_COMMENTS = {
  "starter-post-1": [
    {
      id: "sc-1",
      author: "Vikram Patel",
      content: "Love how easy it is to use without any sign-up friction!",
      time: "2h ago",
    },
    {
      id: "sc-2",
      author: "Priya Menon",
      content: "Shared the invite link with our whole floor WhatsApp group.",
      time: "1h ago",
    },
  ],
  "starter-post-2": [
    {
      id: "sc-3",
      author: "Karan Mehta",
      content: "Thanks for the tip, just saved his number from Services tab.",
      time: "3h ago",
    },
  ],
  "starter-post-3": [
    {
      id: "sc-4",
      author: "Ananya Sharma",
      content: "Count me in! Bringing two extra trash bags.",
      time: "Yesterday",
    },
  ],
};

export const STARTER_SERVICES = [
  {
    id: "starter-srv-1",
    name: "Ramesh Electricals & Inverter",
    category: "Electrician",
    location: "9876543210",
    starting_price: 199,
    rating: 4.9,
    distanceKm: "0.4",
    verified: true,
    description: "12+ yrs experience • Wiring, MCB, ceiling fans & inverter setup",
    isStarter: true,
  },
  {
    id: "starter-srv-2",
    name: "Kiran Quick Plumbing",
    category: "Plumber",
    location: "9876543211",
    starting_price: 149,
    rating: 4.8,
    distanceKm: "0.6",
    verified: true,
    description: "Leakage repair, tap replacement, motor & overhead tank cleaning",
    isStarter: true,
  },
  {
    id: "starter-srv-3",
    name: "CoolBreeze AC Care",
    category: "AC Repair",
    location: "9876543212",
    starting_price: 399,
    rating: 4.9,
    distanceKm: "0.9",
    verified: true,
    description: "Split & window AC jet servicing, gas refill & PCB diagnostics",
    isStarter: true,
  },
  {
    id: "starter-srv-4",
    name: "Annapurna Home Tiffin & Cook",
    category: "Home Cook",
    location: "9876543213",
    starting_price: 250,
    rating: 4.7,
    distanceKm: "0.3",
    verified: true,
    description: "Hygienic home-style North & South Indian meals for families & seniors",
    isStarter: true,
  },
  {
    id: "starter-srv-5",
    name: "SparkleClean Home Pros",
    category: "Cleaning",
    location: "9876543214",
    starting_price: 499,
    rating: 4.8,
    distanceKm: "1.1",
    verified: true,
    description: "Deep bathroom, kitchen & balcony sanitization with eco-safe supplies",
    isStarter: true,
  },
];

export const STARTER_ISSUES = [
  {
    id: "NEST-1021",
    category: "Street Light",
    description: "LED street light near Park Gate #2 flickering since last night.",
    status: "In Progress",
    reporter: "Ramesh K.",
    created_at: new Date(Date.now() - 86400000).toISOString(),
    isStarter: true,
  },
  {
    id: "NEST-1018",
    category: "Water",
    description: "Low water pressure reported on 4th floor B-Wing.",
    status: "Resolved",
    reporter: "Meera N.",
    created_at: new Date(Date.now() - 86400000 * 3).toISOString(),
    isStarter: true,
  },
];
