# Project Archive

A public engineering and research portfolio with project browsing, owner publishing, browser-based Python execution, HTML simulation previews, and interactive 3D CAD viewing.

## Current architecture

- **GitHub Pages** hosts the static website. The workflow in `.github/workflows/pages.yml` publishes the repository root after each push to `main`.
- **Supabase Auth** supports member accounts and the configured owner account. Only the owner can publish projects.
- **Supabase Postgres** stores project metadata.
- **Supabase Storage** stores project files.
- **Supabase Row Level Security (RLS)** allows public reads and restricts project/file writes to the configured owner UID.
- **Pyodide** runs supported Python scripts in a browser Web Worker. The user's browser does the computation; no Python server is required.
- **Three.js** renders supported mesh/CAD formats in the browser. **Open CASCADE WebAssembly (`occt-import-js`)** parses STEP/STP files locally in the visitor's browser; no separate STEP-conversion service is required for viewing. The site also provides a separate CSV trajectory viewer.

The Supabase URL, publishable key, and owner UID in `config.js` are public client configuration. Never put a Supabase `sb_secret_` key or `service_role` key in this repository.

---

## 1. Verify the Supabase project

The current `config.js` already contains a Supabase project URL, publishable key, and configured owner UID.

In Supabase Dashboard:

1. Open **Authentication → Users**.
2. Confirm the intended owner account is `aeroudit@gmail.com`.
3. Confirm its UID exactly matches `ownerUserId` in `config.js`.
4. Confirm the account is enabled and has a password.
5. Do not send the password, access token, or any secret key to anyone.

If the account is missing, create it in Supabase Authentication and update `ownerUserId` in `config.js` and the owner UID in `supabase/schema.sql` to the same UID. The website does not create or reveal passwords.

## 2. Apply the database and storage policies

The SQL file `supabase/schema.sql` has been updated to use the owner UID currently configured in `config.js`.

1. Open **SQL Editor** in the matching Supabase project.
2. Open `supabase/schema.sql` in this repository.
3. Confirm the UID in the SQL file matches the intended owner account in **Authentication → Users**.
4. Run the entire SQL script.
5. Confirm it completes without errors and that the `projects` table and `project-files` bucket exist.

Do not run this SQL against a different Supabase project without first replacing the owner UID and checking the configuration.

## 3. Configure Supabase Auth URLs

In Supabase, open **Authentication → URL Configuration**.

- Set **Site URL** to the deployed GitHub Pages URL.
- Add the same URL to **Redirect URLs**.
- If wildcard redirects are supported and needed, add the repository's nested path wildcard.

The owner password-recovery flow redirects back to the current site URL.

## 4. Deploy the website

A GitHub Actions workflow is included at `.github/workflows/pages.yml`.

1. Open this repository's **Settings → Pages**.
2. Under **Build and deployment**, set **Source** to **GitHub Actions**.
3. Open the **Actions** tab and confirm the workflow named **Deploy Project Archive to GitHub Pages** completes successfully.
4. Open **Settings → Pages** and use the published URL shown there.

Every subsequent push to `main` triggers a new deployment. The repository must remain public for the current GitHub Pages setup. The deployment workflow validates the required entry files and publishes the repository root.

## 5. Enable member registration and deploy account administration

1. In Supabase, open **Authentication → Sign In / Providers → Email**.
2. Enable email sign-ups if you want visitors to create accounts. Keep email confirmation enabled where practical. Configure a custom SMTP provider if you want reliable invitation delivery to arbitrary email addresses.
3. Keep anonymous sign-ins disabled.
4. Install the Supabase CLI and link it to this project.
5. Set the Edge Function secrets from your own terminal (never paste the service-role key into GitHub or the website):

```bash
supabase secrets set SUPABASE_URL="https://YOUR-PROJECT.supabase.co" SUPABASE_ANON_KEY="YOUR-PUBLISHABLE-OR-ANON-KEY" SUPABASE_SERVICE_ROLE_KEY="YOUR-SERVICE-ROLE-KEY" OWNER_USER_ID="YOUR-OWNER-UUID" ALLOWED_ORIGIN="https://aeroudit.github.io" SITE_URL="https://aeroudit.github.io/Projects-Archive/"
supabase functions deploy admin-users --project-ref YOUR-PROJECT-REF
```

The service-role key is stored only as a Supabase Edge Function secret. The function validates the caller's Supabase session and permits account listing, invitation, suspension, restoration, and deletion only for the configured owner. It explicitly protects the owner account.

## 6. Test owner access and publishing

1. Open the published website.
2. Click **Account sign in**.
3. Sign in using the confirmed Supabase owner account.
4. Confirm **Add project** appears.
5. Upload a small test project containing a text file and an image.
6. Open the site in a private/incognito browser window and confirm the project and files are publicly visible.
7. Sign out and confirm the publishing controls disappear.

If owner sign-in or publishing fails, check:

- The Supabase URL and publishable key in `config.js`.
- The owner UID in `config.js` and every owner policy in `supabase/schema.sql`.
- Whether the SQL script ran successfully in the same Supabase project.
- Whether the owner account is confirmed and enabled.
- The browser console for the exact error.

Never share passwords, access tokens, or secret keys when asking for help.

---

## File and simulation support

| File type | Current behavior |
|---|---|
| `.py` | Runs in a browser Web Worker using Pyodide; supports Python modules and companion text/data files uploaded with the project |
| `.html` | Runs in a sandboxed browser preview |
| CSV trajectory exports | Open `trajectory-viewer.html` to inspect one or two CSV paths, ignition markers and telemetry. This is a data viewer, not the ESPDI solver or optimizer. |
| `.js`, `.mjs` | Source preview; can be launched as part of an uploaded HTML simulation |
| `.stl`, `.obj`, `.ply`, `.3mf`, `.glb`, `.gltf` | Interactive browser 3D preview |
| `.step`, `.stp` | Stored and downloadable; when the secured converter is deployed and configured, an STL preview copy is generated automatically |
| Images, PDFs, audio, video | Previewed in the browser where supported |
| `.ipynb` | Download and open in Google Colab or Jupyter; notebooks are not executed by the site |

The trajectory viewer expects `x,y,z` columns; optional columns are `time`, `vx`, `vy`, `vz`, `mass`, `thrust`, and `phase`. It maps CSV z to vertical altitude and draws the landing-pad cross at the origin. The viewer does not calculate guidance or generate optimizer results.

The upload limit is 30 MB per file. The browser Python runner has a 15 MB combined limit for companion text/data files. Browser-side Python performance and available packages depend on the visitor's device and on Pyodide package support.

## Security model

- Project metadata and files in the public bucket are publicly readable. Upload only material intended for public release.
- Only the configured owner UID can create, update, or delete project records and upload/update/delete project files. Supabase RLS enforces these rules independently of the user interface.
- The publishable key and owner UID are not passwords. Never put a service-role or secret key in `config.js`.
- The site includes member registration/sign-in UI and an owner account-management panel. These require email sign-ups to be enabled and the `admin-users` Edge Function to be deployed with the secrets above.
- STEP/STP viewing uses the browser-side Open CASCADE WebAssembly importer. The optional Docker converter in `cad-converter/` is not required for viewing.

## Known remaining deployment tasks

- Verify the Supabase owner account and apply `supabase/schema.sql`.
- Set the GitHub Pages source to **GitHub Actions**, then verify the published URL.
- Test sign-in, file upload, Python execution, and CAD viewing in a real browser.
- Deploy the Docker service in `cad-converter/`, set its environment variables, and configure `cadConverterUrl` before advertising automatic STEP/STP preview.
- Deploy the `admin-users` Edge Function and verify member sign-up, invitation, suspension, restoration, and deletion using test accounts.
