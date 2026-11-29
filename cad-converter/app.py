import asyncio
import os
import tempfile
from pathlib import Path
from typing import Annotated

import httpx
import cadquery as cq
from fastapi import FastAPI, File, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response

SUPABASE_URL = os.environ.get("SUPABASE_URL", "").rstrip("/")
SUPABASE_PUBLISHABLE_KEY = os.environ.get("SUPABASE_PUBLISHABLE_KEY", "")
OWNER_USER_ID = os.environ.get("OWNER_USER_ID", "")
MAX_INPUT_BYTES = 30 * 1024 * 1024
MAX_OUTPUT_BYTES = 100 * 1024 * 1024
ALLOWED_ORIGINS = [
    item.strip()
    for item in os.environ.get("ALLOWED_ORIGINS", "").split(",")
    if item.strip()
]

app = FastAPI(title="Project Archive CAD Converter", docs_url=None, redoc_url=None)
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["POST", "GET", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)


async def require_owner(authorization: str | None) -> None:
    if not SUPABASE_URL or not SUPABASE_PUBLISHABLE_KEY or not OWNER_USER_ID:
        raise HTTPException(status_code=503, detail="CAD converter authentication is not configured.")
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Owner sign-in is required.")
    token = authorization.removeprefix("Bearer ").strip()
    if not token:
        raise HTTPException(status_code=401, detail="Missing access token.")
    try:
        async with httpx.AsyncClient(timeout=12) as client:
            response = await client.get(
                f"{SUPABASE_URL}/auth/v1/user",
                headers={
                    "apikey": SUPABASE_PUBLISHABLE_KEY,
                    "Authorization": f"Bearer {token}",
                },
            )
        if response.status_code != 200:
            raise HTTPException(status_code=401, detail="Supabase session is invalid or expired.")
        user = response.json()
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=503, detail="Could not verify the Supabase session.") from exc
    if user.get("id") != OWNER_USER_ID:
        raise HTTPException(status_code=403, detail="Only the configured project owner can convert CAD files.")


def convert_step_to_stl(source: Path, destination: Path) -> None:
    shape = cq.importers.importStep(str(source))
    cq.exporters.export(
        shape,
        str(destination),
        exportType="STL",
        tolerance=0.08,
        angularTolerance=0.08,
    )


@app.get("/health")
async def health():
    return {"ok": True, "service": "project-archive-cad-converter"}


@app.post("/convert/step-to-stl")
async def step_to_stl(
    file: Annotated[UploadFile, File()],
    authorization: Annotated[str | None, Header()] = None,
):
    await require_owner(authorization)
    filename = (file.filename or "").lower()
    if not filename.endswith((".step", ".stp")):
        raise HTTPException(status_code=415, detail="Upload a .step or .stp file.")
    payload = await file.read(MAX_INPUT_BYTES + 1)
    if not payload or len(payload) > MAX_INPUT_BYTES:
        raise HTTPException(status_code=413, detail="STEP files must be between 1 byte and 30 MB.")
    if b"ISO-10303-21" not in payload[:4096]:
        raise HTTPException(status_code=415, detail="The file does not appear to be a valid STEP exchange file.")

    with tempfile.TemporaryDirectory(prefix="archive-cad-") as temp_dir:
        source = Path(temp_dir) / "source.step"
        destination = Path(temp_dir) / "converted.stl"
        source.write_bytes(payload)
        try:
            await asyncio.wait_for(asyncio.to_thread(convert_step_to_stl, source, destination), timeout=150)
        except asyncio.TimeoutError as exc:
            raise HTTPException(status_code=408, detail="CAD conversion exceeded the 150-second limit.") from exc
        except Exception as exc:
            raise HTTPException(status_code=422, detail=f"STEP conversion failed: {str(exc)[:500]}") from exc
        if not destination.is_file():
            raise HTTPException(status_code=422, detail="The converter did not produce an STL mesh.")
        output = destination.read_bytes()
        if not output or len(output) > MAX_OUTPUT_BYTES:
            raise HTTPException(status_code=413, detail="Converted mesh is empty or exceeds the 100 MB output limit.")

    base = Path(file.filename or "model.step").stem
    safe_base = "".join(ch if ch.isalnum() or ch in "-_." else "_" for ch in base)[:100] or "model"
    return Response(
        content=output,
        media_type="model/stl",
        headers={
            "Content-Disposition": f'attachment; filename="{safe_base}.stl"',
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )
