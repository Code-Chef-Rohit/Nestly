# Nestly 🏡
> **Your Neighbourhood. Your Community. Connected & Verified.**

Nestly is a modern, mobile-first neighbourhood engagement and local services platform designed for residential societies, apartment complexes, and local neighbourhoods. Built with a focus on simplicity, community trust, and **senior accessibility**, Nestly empowers neighbours to communicate, report maintenance issues, hire verified local professionals, and reach emergency helplines in one touch.

---

## 🌟 Key Features

### 🏘️ Hyper-Local Neighbourhood Communities
- **Real-Time Feed**: Post community updates, ask questions, share notices, and connect with verified neighbours.
- **Neighbourhood Search & Join**: Auto-detect your location or search by area/pincode to join or create your society.
- **Invite Neighbours**: One-tap WhatsApp and SMS invite links with auto-filled neighbourhood invite codes.

### 🛠️ Verified Local Services
- **Direct Service Directory**: Discover trusted local service providers (electricians, plumbers, carpenters, cleaning, senior assistance, cooking).
- **Service Registration**: Providers list their services directly with transparent estimated visit fees and direct booking confirmations.
- **10-Digit Verified Contact**: Direct calling and WhatsApp integration for instant service coordination.

### 📧 Provider-Agnostic SMTP Email Service
- **Standalone Node.js Microservice (`server/`)**: Built with Node.js ESM and `nodemailer` to send transactional emails (issue reports, service bookings, community invites, moderation alerts, support requests, and generic emails).
- **Provider-Agnostic Configuration**: Works with any SMTP relay (Gmail, Brevo, AWS SES, Postmark, Mailgun, Mailpit) via `SMTP_*` environment variables with zero hardcoded credentials.
- **Security & Reliability**: Header-injection protection, HTML escaping, optional API key authentication (`x-api-key` / `Authorization: Bearer`), per-IP rate limiting, and structured JSON success/error responses.

### 🚨 Emergency SOS & Senior Assistance
- **One-Touch Helplines**: Immediate access to Ambulance (108), Senior Citizen Helpline (14567), Police (112), Fire Station (101), and Gate Security.
- **Accessible UI/UX**: Large typography, high-contrast color palettes, 48px+ touch targets, and tactile visual feedback designed for all age groups.

### 📋 Civic Maintenance & Issue Tracking
- **Step-by-Step Reporting**: Report maintenance issues (water, electricity, lifts, garbage, security) with urgency levels (Normal, Important, Urgent SOS).
- **Ticket Tracking**: Status pipeline tracking (`Reported` → `Assigned` → `In Progress` → `Resolved`).

---

## 🛠️ Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Mobile App** | React Native, Expo (SDK 51), React Navigation |
| **Data & Caching** | TanStack React Query v5, AsyncStorage |
| **Backend & Database** | Supabase (PostgreSQL), Row Level Security (RLS) |
| **Email Service** | Node.js ESM, Nodemailer (`server/`) |
| **Icons & Assets** | Expo Vector Icons (Ionicons), Custom Nestly Design System |

---

## 🚀 Getting Started

### 1. Clone the Repository
```bash
git clone https://github.com/Code-Chef-Rohit/Nestly.git
cd Nestly/nestly-app
```

### 2. Install Dependencies
```bash
npm install
```

### 3. Configure Environment Variables
Create a `.env` file in `nestly-app/` (see `nestly-app/.env.example`):
```env
EXPO_PUBLIC_SUPABASE_URL=your_supabase_project_url
EXPO_PUBLIC_SUPABASE_ANON_KEY=your_supabase_anon_key
EXPO_PUBLIC_GOOGLE_MAPS_API_KEY=your_google_maps_api_key
EXPO_PUBLIC_EMAIL_ENDPOINT=http://localhost:4001
```

Create a `.env` file in `server/` (see `server/.env.example`):
```env
PORT=4001
HOST=0.0.0.0
CORS_ORIGIN=*
EMAIL_API_KEY=
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your_smtp_username
SMTP_PASS=your_smtp_password
SMTP_FROM=noreply@example.com
SMTP_FROM_NAME=Nestly
```

### 4. Run the Backend SMTP Email Microservice
```bash
cd ../server
npm install
npm start
```
Endpoints:
- `GET /health` (and `GET /health?verify=1` to verify SMTP connectivity)
- `POST /api/email/send` (supports `issue_report`, `service_booking`, `community_invite`, `moderation_alert`, `support_request`, and `generic` templates)

### 5. Run Automated Tests
```bash
# Backend SMTP & HTTP endpoint tests
cd server && npm test

# Mobile app unit & client tests
cd nestly-app && npm test
```

### 6. Launch the Mobile App
```bash
cd nestly-app
npx expo start
```
- Press `a` for Android emulator
- Press `w` for Web browser
- Scan the terminal QR code with **Expo Go** on Android or iOS

---

## 📁 Repository Structure

```
Nestly/
├── server/                    # Provider-agnostic Node.js + Nodemailer SMTP service
│   ├── src/                   # config.js, templates.js, mailer.js, server.js
│   ├── tests/                 # smtp.test.mjs (local TCP SMTP + mock + HTTP tests)
│   ├── .env.example           # SMTP & server environment template
│   └── package.json
├── nestly-app/
│   ├── assets/                # Official Nestly logos, icons, and splash screens
│   ├── database/              # PostgreSQL schema & Row Level Security policies
│   ├── tests/                 # moderation.test.mjs, emailClient.test.mjs
│   ├── .env.example           # Client environment template
│   └── src/
│       ├── components/        # PostCard, IssueCard, ServiceCard, QuickActionButton
│       ├── config/            # Supabase cloud client configuration
│       ├── constants/         # Category definitions and metadata
│       ├── context/           # AuthContext (session, auth state, active community)
│       ├── navigation/        # Stack & Bottom Tab navigators
│       ├── screens/           # Core app screens (Home, Feed, Services, Issues, Profile)
│       ├── services/          # emailClient.js (optional non-blocking email API client)
│       ├── theme/             # Design tokens (colors, shadows, radii)
│       └── utils/             # Moderation utilities, platform alerts, invite sharing
├── .gitignore                 # Root ignores (.env, .env.*, node_modules, build artifacts)
├── LICENSE                    # Apache-2.0 License
└── README.md                  # Project documentation
```

---

## 📄 License
This project is licensed under the Apache License 2.0. See the [LICENSE](LICENSE) file for details.
