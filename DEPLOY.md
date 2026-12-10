# Deploy runbook: 100% Google (Firebase + Google Cloud)

| Piece | Was (Lovable) | Now (Google) |
|---|---|---|
| App hosting | Lovable / Cloudflare | **Firebase App Hosting** (Cloud Run under the hood) |
| Database | Supabase Postgres | **Cloud Firestore** |
| Logins | Supabase Auth | **Firebase Authentication** (email + password) |
| Files (KPI charts, Builder photos) | Supabase Storage | **Cloud Storage for Firebase** |
| AI (summaries, KPI titles, photo intake, chart restyle) | Lovable AI gateway | **Gemini on Vertex AI** (no API key) |

No secrets to manage: the app's Google service account authenticates to Firestore, Storage,
Auth and Vertex AI automatically.

Everything below runs in the **Firebase console** and **Google Cloud Shell** (browser terminal,
nothing to install), inside the existing `automation-dev` project. Rough time: 60-90 min for a
working empty app.

---

## 0. Runs inside `automation-dev` without touching anything else

The app gets its **own Firestore database** (`wwle-initiatives`) and its **own Storage bucket**
(`automation-dev-wwle`) inside the existing project. Its security rules deploy only to those two,
so other apps' data and rules in `automation-dev` are untouched. Its login permissions are
namespaced (`wwle_admin`, `wwle_member`) and merged into any existing ones, never overwriting them.

**Who runs this:** one-time setup needs someone with **Owner** (or Editor + Firebase Admin) on
`automation-dev`: creating a database and bucket, enabling the Vertex AI API, and granting service-account
roles all need it. Your current account couldn't even use Gemini there, so likely not you; send this
file to the project owner. The project must be on the **Blaze** plan (it likely is, given its existing storage).

Shared-project notes:
- Firebase **Auth users are project-wide**. People who already have accounts in `automation-dev` can
  sign in but see nothing until a Site Admin gives them access, because the app checks its own roles list.
- Don't change project-wide Auth settings (e.g. disabling sign-up) for this app; other apps may rely on them.

## 1. Register the web app (the "Add Firebase to your web app" screen)

Project overview > **</> Web** > nickname `WWLE Initiatives` > leave "Firebase Hosting"
**unchecked** > Register. Copy `apiKey` and `appId` from the config it shows. Skip the "Add SDK" step.

## 2. Make sure Email/Password sign-in is on

**Build > Authentication > Sign-in method > Email/Password**: enable it if it isn't already.

## 3. Open Cloud Shell and load the code

console.cloud.google.com > project `automation-dev` > **Activate Cloud Shell** (top right `>_`).
Upload `WWLE_google.zip` (menu `⋮` > Upload), then:

```bash
unzip WWLE_google.zip -d wwle && cd wwle
export PROJECT_ID=automation-dev
export DB_ID=wwle-initiatives
export BUCKET=automation-dev-wwle      # bucket names are global; if taken, pick another and update apphosting.yaml
gcloud config set project $PROJECT_ID
npm ci
gcloud services enable aiplatform.googleapis.com firebaseapphosting.googleapis.com firestore.googleapis.com
```

## 4. Create the app's own database and bucket

```bash
gcloud firestore databases create --database=$DB_ID --location=nam5 --type=firestore-native
gcloud storage buckets create gs://$BUCKET --location=US --uniform-bucket-level-access
```

Then link the bucket to Firebase: Firebase console > **Build > Storage** > bucket dropdown (top) >
**Add bucket** > **Import existing Google Cloud Storage buckets** > pick `automation-dev-wwle`.

```bash
npx firebase-tools@latest target:apply storage wwle $BUCKET
```

## 5. Fill in config

`cloudshell edit apphosting.yaml`: paste `apiKey` and `appId` from step 1 into `VITE_FIREBASE_API_KEY`
and `VITE_FIREBASE_APP_ID`. Project, auth domain, bucket and database are already filled for
`automation-dev`; change `VITE_FIREBASE_STORAGE_BUCKET` if you used a different bucket name.

Brand images (logos, divider photos, favicon) were never part of the Lovable code export.
Pull them from the old app while it's still up:

```bash
./scripts/fetch-brand-assets.sh https://YOUR-OLD-APP.lovable.app
```

If any fail, save them by hand into `public/brand/` using the names in `scripts/brand-assets.txt`.

## 6. Security rules (this app's database + bucket only) + CORS

```bash
npx firebase-tools@latest deploy --only firestore:rules,storage
gcloud storage buckets update gs://$BUCKET --cors-file=cors.json
```

`firebase.json` limits the Firestore rules to database `wwle-initiatives` and the Storage rules to
target `wwle` (= `automation-dev-wwle`). The CLI output names what it deployed to; it should list
only those two.

## 7. Create the App Hosting backend, grant permissions, deploy

```bash
npx firebase-tools@latest init apphosting      # existing project; NEW backend "wwle-initiatives"; region us-central1; root "/"

SA=firebase-app-hosting-compute@$PROJECT_ID.iam.gserviceaccount.com
for ROLE in roles/datastore.user roles/firebaseauth.admin roles/aiplatform.user; do
  gcloud projects add-iam-policy-binding $PROJECT_ID --member=serviceAccount:$SA --role=$ROLE --condition=None -q >/dev/null
done
gcloud storage buckets add-iam-policy-binding gs://$BUCKET --member=serviceAccount:$SA --role=roles/storage.objectAdmin -q >/dev/null
gcloud iam service-accounts add-iam-policy-binding $SA --member=serviceAccount:$SA \
  --role=roles/iam.serviceAccountTokenCreator -q >/dev/null   # signed-URL fallback for exports

npx firebase-tools@latest deploy --only apphosting
```

Storage access is granted on this app's bucket only. The service account is shared by all App
Hosting backends in the project; if that's a concern, ask the owner to give this backend its own
service account. If `$SA` is "not found", check the real one in Cloud Run > (backend service) > Security.

First build takes ~5-8 min. The CLI prints the URL: `https://wwle-initiatives--automation-dev.<region>.hosted.app`.

## 8. Create the first Site Admin + starting quarter

```bash
gcloud auth application-default login            # follow the link once
gcloud auth application-default set-quota-project $PROJECT_ID
GOOGLE_CLOUD_PROJECT=$PROJECT_ID FIRESTORE_DATABASE_ID=$DB_ID FIREBASE_STORAGE_BUCKET=$BUCKET \
  npx tsx scripts/bootstrap-admin.ts --email you@wonderful.com --password 'Temp#Pass2026' --quarter 4 --year 2026
```

Sign in at the hosted URL. Add everyone else in **Site Admin > Users**.

## 9. Smoke test

- [ ] Sign in works; wrong password shows "Invalid email or password"
- [ ] Home shows the right quarter
- [ ] Site Admin > Users: create a normal user and an admin
- [ ] Normal user: edit + save an initiative; upload a KPI chart
- [ ] Normal user: no Initiative Builder / Lock & Advance
- [ ] Admin: Builder photo upload + "extract" (Vertex AI)
- [ ] Present mode: pillar summary text generates; KPI "stylize" works
- [ ] Export PDF + template downloads

AI errors: confirm the model IDs are enabled for your project in Vertex AI Studio
(defaults: `gemini-3.5-flash`, image `gemini-3.1-flash-image`). Change them in
`apphosting.yaml` (`AI_MODEL_*`) and redeploy, no code change.

---

## 10. Bring over the existing data (optional)

The code export contains no data. If you can get it out of Lovable:

**Tables.** Export each table to CSV (header row) from the Lovable project's Cloud/database
view, named `<table>.csv`, into a folder, upload to Cloud Shell, then:

```bash
export GOOGLE_CLOUD_PROJECT=$PROJECT_ID FIRESTORE_DATABASE_ID=$DB_ID FIREBASE_STORAGE_BUCKET=$BUCKET
npx tsx scripts/import-csv.ts ./export --dry-run   # check first
npx tsx scripts/import-csv.ts ./export
```

Handles Postgres booleans, timestamps, arrays and JSON columns. Skips `user_roles` on purpose
(accounts are new). Re-running replaces those tables.

**Files.** Download the old `kpi-images` and `initiative-intake` buckets into
`./old-files/kpi-images/...` and `./old-files/initiative-intake/...` (same folder structure), then:

```bash
npx tsx scripts/upload-files.ts ./old-files      # same exports as above
```

Passwords never carry over: admins set new ones.

---

## How the code changed (for whoever maintains it)

- `src/integrations/firebase/`: Firebase client (`client.ts`), Admin SDK (`admin.server.ts`),
  token check (`auth.server.ts`, `auth-middleware.ts`), and `db.ts`, a small Postgres-style
  query layer over Firestore so the existing business logic (lock quarter, revert, publish
  drafts) runs unchanged. One collection per old table; doc ID = the old primary/unique key.
  JSON columns are stored as strings; anything near Firestore's 1 MB doc limit spills to
  `_db/` in Storage automatically.
- Old database rules (Supabase RLS) are now enforced in server code: every server function
  requires a signed-in user with a role; admin actions check the admin role.
- Browser reads/writes that used to hit the database directly now go through
  `src/lib/data.functions.ts`.
- `src/lib/ai.server.ts`: Gemini via Vertex AI (`@google/genai`); images are read straight
  from Storage.
- Tests: `npm test` (190), including the quarter lock/revert flow on the Firestore layer.
- Offline dev without Google: `USE_MEMORY_DB=1` + Firebase Auth emulator (see `.env.example`).
