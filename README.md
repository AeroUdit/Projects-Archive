# Project Archive — GitHub Pages + Supabase

A static engineering portfolio with public project browsing, browser-side code execution, 3D CAD viewing, and owner-only publishing.

## Architecture

- **GitHub Pages** hosts the static website.
- **Supabase Auth** authenticates the one owner account.
- **Supabase Postgres** stores project metadata.
- **Supabase Storage** stores project files.
- **RLS policies** enforce owner-only insert/update/delete and file uploads. Public visitors can read project metadata and download files from the public bucket.
- Python/JavaScript/HTML demonstrations execute in the visitor's browser, not on a server.

The public Supabase URL and publishable key in `config.js` are expected to be visible. Never put a Supabase `sb_secret_` key or `service_role` key in the website.

---

# Setup — do these in order

## 1. Create the Supabase project

1. Open https://supabase.com/dashboard.
2. Create a new project and save its database password securely.
3. Wait until the project is ready.

## 2. Create the owner account directly (no invitation email)

This build uses a direct email/password account. You do **not** need to edit Supabase email templates or use an invitation link.

1. In your project, open **Authentication → Users**.
2. Click **Add user**.
3. Select **Create new user** (not **Send invitation**).
4. Enter your owner email and a strong password you choose.
5. Enable **Auto Confirm User** if the dashboard offers that checkbox.
6. Create the user.
7. Copy the user's **UID** from the Users table/details. Keep it for the next steps.

If you already have a confirmed owner account and know its password, keep it and copy its UID. If you have an old unconfirmed invitation account and your dashboard offers **Create new user**, remove only that old portfolio user and create the replacement with **Auto Confirm User** enabled. Do not delete any other user.

If your dashboard only offers **Send invitation**, keep the existing account or resend its invitation after you finish Step 9 (the GitHub Pages URL must be in Supabase's allowed redirect URLs). The updated callback handler supports Supabase's standard invitation link; you do not need to customise the email template.

## 3. Get the Supabase URL and publishable key

1. Open your project dashboard.
2. Click **Connect** near the top, or open **Project Settings → API Keys**.
3. Copy the **Project URL**.
4. Copy the **Publishable key** (usually begins `sb_publishable_`). A legacy `anon` public key is also accepted by Supabase, but use the publishable key when available.
5. Do not use a Secret key or `service_role` key.

## 4. Fill in `config.js`

Open `config.js` in the project folder and replace the empty strings:

```js
window.PORTFOLIO_CONFIG = {
  supabaseUrl: "https://YOUR-PROJECT-REF.supabase.co",
  supabasePublishableKey: "YOUR_SUPABASE_PUBLISHABLE_KEY",
  ownerUserId: "YOUR-OWNER-USER-UUID"
};
```

Use the exact Project URL, Publishable key and UID copied from your own Supabase project. Do not add extra quotation marks or remove the commas.

## 5. Create the database table and storage policies

1. Open **SQL Editor** in Supabase.
2. Open `supabase/schema.sql` from this project in a text editor.
3. Find every occurrence of `YOUR_OWNER_USER_UUID` and replace it with your exact owner UID. Keep the surrounding single quotes in SQL.
4. Copy the entire edited SQL file into a new Supabase SQL query.
5. Click **Run**. Confirm the query completes without errors.

The script creates the `public.projects` table, a public `project-files` storage bucket with a 30 MB per-file limit, public read access to project metadata, and owner-only write policies. It is safe to run again after replacing the owner UID if you need to update the policies.

## 6. Disable public account registration

1. Open **Authentication → Sign In / Providers** or **Authentication → Settings** (the label varies with the dashboard version).
2. Open the Email provider / user sign-up settings.
3. Turn **Allow new users to sign up** OFF.
4. Turn anonymous sign-ins OFF if enabled.
5. Save.

The owner account you created in the dashboard remains able to sign in. Visitors can browse without accounts.

## 7. Upload the complete website to GitHub

1. Create a GitHub repository named `project-archive`.
2. Extract this ZIP file on your computer.
3. Open the extracted `project_archive_rebuild` folder.
4. Upload **all contents inside that folder** to the root of the repository. Do not upload only `index.html`, and do not put the contents inside another nested folder.
5. Make sure `index.html`, `app.js`, `cad-viewer.js`, `python-worker.js`, `config.js`, `styles.css`, `.nojekyll` and the `supabase` folder are all in the repository root (the SQL file is inside `supabase/`).
6. Commit the upload.

## 8. Enable GitHub Pages

1. Open your repository **Settings → Pages**.
2. Under **Build and deployment**, choose **Deploy from a branch**.
3. Choose branch `main` and folder `/ (root)`.
4. Save and wait for the deployment to complete.
5. Open the GitHub Pages URL shown on that page.

GitHub Pages requires `index.html` at the top level of the selected publishing source. The published site is public; do not put private documents in the repository.

## 9. Set the Supabase site URL

In Supabase, open **Authentication → URL Configuration**.

- **Site URL:** your exact GitHub Pages URL, including the repository path and trailing slash, for example `https://YOUR-NAME.github.io/project-archive/`.
- **Redirect URLs:** add that same URL. If the dashboard accepts wildcards and your project uses nested routes, you may also add `https://YOUR-NAME.github.io/project-archive/**`.

Save the settings. Password reset links use the current page URL as their redirect destination.

## 10. Test the owner sign-in

1. Open the published GitHub Pages URL.
2. Click **Owner sign in**. The sign-in dialog must open even if Supabase is not configured; in that case it displays a helpful setup message.
3. Enter the email and password you created directly in Supabase.
4. Click **Sign in**.
5. On success, the button changes to **Sign out** and **Add project** appears.
6. Sign out and open the page in an incognito window. Visitors should not see **Add project**.
7. Sign in again and upload a small test project with a text file. Confirm it appears in an incognito window.

If sign-in fails, check in this order:

- Does `config.js` on GitHub contain the three correct values? You can inspect `https://YOUR-NAME.github.io/project-archive/config.js` in a browser. This file contains only public configuration.
- Does `ownerUserId` exactly match Authentication → Users → UID?
- Does the owner user have a confirmed email and a password?
- Did the SQL run after replacing the UID in every policy?
- Is the Supabase project active and does the browser have network access?
- Open browser developer tools (F12) → Console and note the exact error. Never share passwords, auth tokens, or secret keys.

---

# File support

- Run in browser: `.py`, `.js`, `.mjs`, `.html` (sandboxed). Python uses Pyodide in a browser worker; the first run may take longer.
- CAD view: `.stl`, `.obj`, `.ply`, `.3mf`, `.glb`, `.gltf`.
- STEP/STP files should be exported to STL or GLB before uploading.
- Documents/data can be attached and downloaded; some file types are previewed as text.
- Maximum file size: 30 MB each.

## Security notes

- All project metadata and files in the public bucket are publicly readable by design. Upload only items you intend to publish.
- Only the exact owner UID is permitted to insert/update/delete project records and upload/update/delete stored files. This is enforced by Supabase RLS, not just by hiding buttons.
- The owner UID and publishable key are public identifiers, not passwords. The password stays with Supabase Auth.
- Do not store private data, credentials, or API keys in project source files.
