# Project Archive STEP converter

This optional API converts STEP/STP CAD files to STL meshes so the static GitHub Pages site can display them with its existing Three.js viewer.

## Deploy as a Docker web service

Deploy this folder as a Docker service on a host such as Render. The service must expose port 8000 and use `cad-converter/Dockerfile`.

Set these environment variables on the service:

| Variable | Value |
|---|---|
| `SUPABASE_URL` | The same Supabase project URL used by `config.js` |
| `SUPABASE_PUBLISHABLE_KEY` | The same public publishable key used by `config.js` |
| `OWNER_USER_ID` | The exact owner UID used in `config.js` and `supabase/schema.sql` |
| `ALLOWED_ORIGINS` | The exact GitHub Pages origin, e.g. `https://aeroudit.github.io` |

The API validates the caller's access token against Supabase Auth and checks the returned user ID against `OWNER_USER_ID`. No service-role key is required or accepted. Keep the service URL private until deployment is complete.

After deployment, verify `https://YOUR-SERVICE-DOMAIN/health` returns JSON with `"ok": true`. Then set `cadConverterUrl` in the site's `config.js` to the service base URL (no trailing slash), and redeploy the website.

## Endpoint

`POST /convert/step-to-stl`

- Multipart form field: `file`
- Header: `Authorization: Bearer <Supabase access token>`
- Accepts STEP/STP up to 30 MB.
- Returns an STL mesh.
- Only the configured owner account can call the conversion endpoint.

The service applies input/output size limits, a conversion timeout, filename checks, CORS origin restrictions, and temporary-file cleanup. It is still important to use a host with request limits and resource monitoring. Do not expose this endpoint as an unrestricted public conversion service.

## Local run

```bash
cd cad-converter
python -m venv .venv
# Activate the environment, then:
pip install -r requirements.txt
export SUPABASE_URL="https://YOUR-PROJECT.supabase.co"
export SUPABASE_PUBLISHABLE_KEY="YOUR-PUBLISHABLE-KEY"
export OWNER_USER_ID="YOUR-OWNER-UUID"
export ALLOWED_ORIGINS="http://localhost:8000,https://aeroudit.github.io"
uvicorn app:app --host 0.0.0.0 --port 8000
```

The converter has not been deployed by this repository workflow. The service must be deployed separately before the browser can use it.
