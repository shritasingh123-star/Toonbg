# ToonBG Studio — Full-Stack AI Setup (GitHub + Cloudflare Workers + D1 + Firebase)

## Architecture (Hybrid — Zero Data Loss)
- **Existing Images, Auth, Ratings & Requests:** Firebase Firestore (`anti-gravity-6c9f0`) + Cloudinary (`kxgcxmfk`)
- **AI Search, Guest Credits (IST Midnight Reset), Usage Logs & Embeddings:** Cloudflare Workers (`src/worker.js`) + Cloudflare D1 (`schema.sql`) + Cloudflare Workers AI (`@cf/baai/bge-m3` + `@cf/meta/llama-3.1-8b-instruct`)
- **Optional Backup AI:** Gemini API (`GEMINI_API_KEY` stored only in Cloudflare Worker Secrets)

---

## Step 1: Create Cloudflare D1 Database & Run Schema
1. Open Cloudflare Dashboard → **Storage & Databases → D1 SQL Database → Create**.
2. Name it **`toonbg-db`** and copy its **Database ID**.
3. Put that Database ID into `wrangler.toml`:
   ```toml
   database_id = "YOUR_REAL_D1_DATABASE_ID"
   ```
4. Inside `toonbg-db` → **Console**, paste the entire contents of **`schema.sql`** and click **Execute**.

---

## Step 2: Push to GitHub & Connect Cloudflare Auto-Deploy
1. Create a new GitHub repository (e.g. `toonbg-studio`).
2. Upload/push the contents of the `toonbg-studio` folder (including `src/`, `js/`, `css/`, `index.html`, `wrangler.toml`, `.assetsignore`, `schema.sql`).
3. In Cloudflare Dashboard → **Workers & Pages → Create → Workers → Connect to Git**.
4. Select your GitHub repository → Cloudflare automatically reads `wrangler.toml` and deploys both the Static Website + Worker API (`/api/*`) + Workers AI binding (`AI`) + D1 binding (`DB`).

---

## Step 3: Add Environment Secrets (Never Put Keys in Frontend Code!)
In Cloudflare Dashboard → your Worker → **Settings → Variables and Secrets → Add Secret**:
- `COOKIE_SECRET` = any long random string (used to sign Guest Credit cookies securely)
- `GEMINI_API_KEY` *(Optional)* = your Google AI Studio Gemini API key (only needed if you enable Gemini backup or primary in Admin Studio)
- `CLOUDFLARE_ACCOUNT_ID` *(Optional — native `env.AI` binding works automatically without needing a token)*

---

## Step 4: Verify & Scan Existing Images
1. Update **Firebase Console → Firestore Database → Rules** with `firestore.rules` (enables 1–5 star ratings safely).
2. Open your live site → `/admin.html` (or triple-tap `ToonBG Studio` in the footer) → login with `shritasingh123@gmail.com`.
3. In **AI & Credits Control Center**, click **Scan & Index All Images**.
4. Open the floating **ToonBG AI** button on the website and test searching in English or Hindi!
