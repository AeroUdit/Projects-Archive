# AeroUdit Project Archive

A public engineering and research portfolio hosted on GitHub Pages. Visitors can browse projects, run browser-native HTML simulations, inspect source code and documents, and view supported 3D CAD formats. The owner publishes projects through the website itself.

## Architecture

- **GitHub Pages** hosts the static portfolio.
- **GitHub Actions** assembles the deployment artifact and self-hosts the browser libraries under `vendor/`. Three.js, Open CASCADE WebAssembly and the Supabase JavaScript client are not fetched from jsDelivr when the deployed site is running.
- **Supabase Auth** authenticates the owner.
- **Supabase Postgres** stores project metadata.
- **Supabase Storage** stores uploaded project files.
- **Row Level Security (RLS)** allows public reads and restricts project and storage writes to the configured owner UID.
- **HTML/CSS/JavaScript simulations** run inside a sandboxed iframe on each visitor's device. No Python server or Pyodide worker is required.
- **Python (.py) and Jupyter (.ipynb)** files are displayed as source and can be downloaded for Colab/Jupyter. They are not executed by this static website.
- **Three.js** renders mesh formats. **Open CASCADE WebAssembly** parses STEP/STP, IGES/IGS and BREP files locally in the visitor's browser.
- The ESPDI project includes a self-contained browser simulation for ESPDI-T and ESPDI-A, with independent random-seed inputs, 3D point-mass trajectories and live telemetry.

The Supabase URL, publishable key and owner UID in `config.js` are public client configuration. Never put an `sb_secret_` key or `service_role` key in this repository.

## Owner configuration

The current `config.js` preserves the existing Supabase project URL, publishable key and owner UID. The owner email is set to `aeroudit@gmail.com`.

The owner check requires both the configured Supabase user UID and, when configured, the matching email address. Confirm the account in Supabase **Authentication → Users** before changing the owner UID. The password is managed only by Supabase Auth and must never be written into website source.

## Database and Storage

The owner-only policies are in `supabase/schema.sql`. They allow public project reads and restrict insert/update/delete operations to the configured owner UID.

If the schema has not already been applied to the current Supabase project:

1. Open the matching Supabase project.
2. Open **SQL Editor**.
3. Review `supabase/schema.sql` and confirm the owner UID matches `config.js`.
4. Run the SQL script.
5. Confirm that the `projects` table and public `project-files` bucket exist.

Do not run this script against a different Supabase project without reviewing the configured owner UID.

## GitHub Pages deployment

The workflow at `.github/workflows/pages.yml`:

1. Validates the source files and JavaScript syntax.
2. Creates a clean `_site` folder.
3. Installs pinned versions of Three.js, Open CASCADE and Supabase JS in the GitHub Actions build environment.
4. Copies the required runtime files into `_site/vendor/`.
5. Verifies the browser libraries and WebAssembly binary exist.
6. Publishes `_site` to GitHub Pages.

In the repository, open **Settings → Pages** and set the deployment source to **GitHub Actions**. Pushes to `main` start a deployment. The site is published at:

https://aeroudit.github.io/Projects-Archive/

No local Node.js installation is required just to deploy or use the website; GitHub Actions builds the static vendor files.

## Uploading projects from the website

1. Open the published website and select **Account sign in**.
2. Sign in using the configured owner account.
3. Select **Add project**.
4. Enter the project title, category, summary, description and tags.
5. Select the project files and publish.

Only the owner account sees the publishing controls, and RLS independently protects the database and storage operations. Visitors do not need an account to browse public projects or run HTML simulations.

The current upload limit is 30 MB per file. Project files in the public bucket are publicly downloadable, so upload only work intended for public release.

## Supported project files

| File type | Visitor experience |
|---|---|
| `.html` | Run directly in an isolated browser frame; open full screen |
| `.js`, `.mjs` | Source preview; launch through the project's HTML entry file |
| `.py` | Source preview and download; open Google Colab separately to execute |
| `.ipynb` | Download for Colab or Jupyter |
| `.step`, `.stp` | Interactive 3D viewing through Open CASCADE WebAssembly |
| `.iges`, `.igs` | Interactive 3D viewing through Open CASCADE WebAssembly |
| `.brep`, `.brp` | Interactive 3D viewing when the file contains supported BREP geometry |
| `.stl`, `.obj`, `.ply`, `.3mf`, `.glb`, `.gltf` | Interactive 3D viewing through Three.js |
| `.png`, `.jpg`, `.webp`, `.svg`, etc. | Image preview |
| `.pdf` | In-browser PDF preview |
| `.mp4`, `.webm`, `.mp3`, `.wav`, etc. | Browser media playback |
| `.csv`, `.tsv`, `.json`, `.md`, `.txt` | Text/data preview and download |

### Making a simulation runnable

For the most reliable visitor experience, package each simulation as an HTML entry file with its JavaScript, CSS and any supporting assets. Select the entry HTML file and its companion files together when uploading the project.

Use simple filenames and keep references relative. The runner sets the HTML file's public URL as the base URL so sibling files in the same project can be loaded. The simulation runs on the visitor's computer, not on a server. Do not upload code that contains private credentials or destructive actions.

Python scripts are retained as research source; they are not automatically executed by this site. Use a browser-native HTML/JavaScript simulation for the one-click visitor experience, or provide a Google Colab notebook/link for Python.

### CAD viewing

Upload the original STEP/STP or IGES/IGS file. The visitor's browser loads the self-hosted Open CASCADE WebAssembly parser and generates display geometry locally. STL or GLB is a useful optional fallback for very large or complex assemblies. Parametric feature history is not preserved in the mesh preview; visitors can rotate, pan and zoom the displayed geometry.

OBJ materials and glTF external sidecar assets may require their companion files and matching relative filenames. GLB is the more portable glTF upload option.

## Trajectory viewer

Open `trajectory-viewer.html` to inspect CSV trajectory exports. It accepts columns `x,y,z`; optional columns include `time`, `vx`, `vy`, `vz`, `mass`, `thrust` and `phase`. It can display two datasets, a landing target at the origin, and sampled telemetry. This page visualizes exported data; it is not a guidance solver.

## Account administration

The website includes an owner-only account management panel that calls the Supabase Edge Function `admin-users`. To use invitation, listing, suspension, restoration and deletion:

1. Install and link the Supabase CLI to the existing project.
2. Set the Edge Function secrets from your own terminal. Keep the service-role key out of the GitHub repository and website:
   ```bash
   supabase secrets set SUPABASE_URL="https://YOUR-PROJECT.supabase.co" SUPABASE_ANON_KEY="YOUR-PUBLISHABLE-OR-ANON-KEY" SUPABASE_SERVICE_ROLE_KEY="YOUR-SERVICE-ROLE-KEY" OWNER_USER_ID="YOUR-OWNER-UUID" ALLOWED_ORIGIN="https://aeroudit.github.io" SITE_URL="https://aeroudit.github.io/Projects-Archive/"
   ```
3. Deploy the function:
   ```bash
   supabase functions deploy admin-users --project-ref YOUR-PROJECT-REF
   ```

This optional account-administration function is separate from public browsing, owner sign-in and project uploads.

## Security notes

- Public visitors can read project metadata and download public project files.
- Only the configured owner UID can create, update or delete projects and upload/update/delete stored project files.
- The browser configuration contains only the Supabase project URL, publishable key, owner UID and owner email.
- Never commit a Supabase service-role/secret key, owner password, access token, or private credentials.
- Uploaded HTML simulation code is untrusted code. It runs in a sandboxed iframe with scripts enabled but without same-origin access to the parent portfolio.
