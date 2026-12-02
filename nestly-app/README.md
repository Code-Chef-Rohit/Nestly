# Nestly Mobile Application 📱

> **Hyper-Local Neighbourhood Care & Community Services**

The React Native (Expo) frontend for **Nestly**, connecting neighbours, local civic services, and verified home professionals.

---

## ⚡ Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Run the backend SMTP email server (in a separate terminal, from ../server)
cd ../server && npm install && npm start

# 3. Start Expo development server (from nestly-app)
npx expo start

# 4. Run automated tests
npm test
```

---

## 📦 Key Screens

1. **AuthScreen**: Resident authentication with email/password and session persistence.
2. **LocationSelectionScreen**: GPS auto-detection and locality search.
3. **JoinCommunityScreen**: Search and join residential societies or create a new community.
4. **HomeScreen**: Resident dashboard with live community stats, emergency helpline bar, and quick actions.
5. **CommunityFeedScreen**: Categorized neighbour updates, notice board, and discussion posts.
6. **CreatePostScreen**: Post creation with category tags.
7. **ReportIssueScreen**: Maintenance and issue reporting with priority selectors (Normal, Important, Urgent SOS).
8. **ServicesScreen**: Real-time directory of verified local services (plumbing, electrical, cleaning, senior care).
9. **AddServiceScreen**: Provider registration with 10-digit phone validation and direct listing publication.
10. **ProfileScreen**: Resident account management, community switcher, and live backend connection status.

---

## 🔒 Environment Configuration

Create a `.env` file in this directory (see `.env.example`):

```env
EXPO_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
EXPO_PUBLIC_GOOGLE_MAPS_API_KEY=your-google-maps-key
EXPO_PUBLIC_EMAIL_ENDPOINT=http://localhost:4001
```

---

## 🛡️ Architecture & Verification

- **Optional Transactional Email Client (`src/services/emailClient.js`)**: Best-effort, timeout-bounded client that forwards issue reports, service bookings, community invites, and moderation alerts to the backend `server/` SMTP service when `EXPO_PUBLIC_EMAIL_ENDPOINT` is configured (guest/offline flows remain non-blocking when unset).
- **Cache Invalidation**: TanStack Query automatically refetches and syncs changes across active tabs.
- **Senior Accessibility**: Standard 48px+ touch targets, high-contrast text, and simple navigation flows.
