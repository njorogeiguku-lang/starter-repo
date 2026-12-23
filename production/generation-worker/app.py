import gc
import hashlib
import hmac
import os
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Literal

import torch
from diffusers import DiffusionPipeline
from diffusers.utils import export_to_video
from fastapi import FastAPI, Header, HTTPException, Query
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

IMAGE_MODEL = os.getenv("VEXUSN_IMAGE_MODEL", "stabilityai/stable-diffusion-xl-base-1.0")
VIDEO_MODEL = os.getenv("VEXUSN_VIDEO_MODEL", "Wan-AI/Wan2.2-TI2V-5B-Diffusers")
WORKER_TOKEN = os.getenv("WORKER_BEARER_TOKEN", "")
ASSET_SECRET = os.getenv("ASSET_SIGNING_SECRET", "")
PUBLIC_BASE_URL = os.getenv("PUBLIC_BASE_URL", "").rstrip("/")
MEDIA_ROOT = Path(os.getenv("MEDIA_ROOT", "/data/vexusn-media")).resolve()
MAX_QUEUE = int(os.getenv("MAX_QUEUE", "12"))

app = FastAPI(title="VEXUSN Media Engine", version="0.1.0")
executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="vexusn-gpu")
jobs: dict[str, dict] = {}
idempotency: dict[str, str] = {}
jobs_lock = threading.Lock()
pipeline = None
loaded_model = None


class GenerationRequest(BaseModel):
    task: Literal["text-to-image", "text-to-video"]
    prompt: str = Field(min_length=1, max_length=4000)
    model: str = Field(min_length=3, max_length=200)


def require_configuration() -> None:
    if len(WORKER_TOKEN) < 32 or len(ASSET_SECRET) < 32:
        raise RuntimeError("Set strong WORKER_BEARER_TOKEN and ASSET_SIGNING_SECRET values.")
    if not PUBLIC_BASE_URL.startswith("https://"):
        raise RuntimeError("PUBLIC_BASE_URL must be the worker's HTTPS origin.")
    if MAX_QUEUE < 1 or MAX_QUEUE > 100:
        raise RuntimeError("MAX_QUEUE must be between 1 and 100.")


@app.on_event("startup")
def startup() -> None:
    require_configuration()
    MEDIA_ROOT.mkdir(parents=True, exist_ok=True)


def require_worker_auth(authorization: str | None) -> None:
    expected = "Bearer " + WORKER_TOKEN
    if not authorization or not hmac.compare_digest(authorization, expected):
        raise HTTPException(status_code=401, detail="Worker authentication required.")


def asset_signature(job_id: str, filename: str, expires: int) -> str:
    message = f"{job_id}:{filename}:{expires}".encode("utf-8")
    return hmac.new(ASSET_SECRET.encode("utf-8"), message, hashlib.sha256).hexdigest()


def asset_url(job_id: str, filename: str) -> str:
    expires = int(time.time()) + 3600
    signature = asset_signature(job_id, filename, expires)
    return f"{PUBLIC_BASE_URL}/v1/assets/{job_id}/{filename}?expires={expires}&signature={signature}"


def load_pipeline(kind: str, model_id: str):
    global pipeline, loaded_model
    if pipeline is not None and loaded_model == model_id:
        return pipeline

    if pipeline is not None:
        del pipeline
        pipeline = None
        loaded_model = None
        gc.collect()
        if torch.cuda.is_available():
            torch.cuda.empty_cache()

    if not torch.cuda.is_available():
        raise RuntimeError("A compatible NVIDIA GPU is required for generation.")

    if kind == "image":
        candidate = DiffusionPipeline.from_pretrained(
            model_id,
            torch_dtype=torch.float16,
            variant="fp16",
            use_safetensors=True,
        )
        candidate.enable_model_cpu_offload()
        if hasattr(candidate, "enable_vae_slicing"):
            candidate.enable_vae_slicing()
    else:
        dtype = torch.bfloat16 if torch.cuda.is_bf16_supported() else torch.float16
        candidate = DiffusionPipeline.from_pretrained(
            model_id,
            torch_dtype=dtype,
            device_map="cuda",
        )
    pipeline = candidate
    loaded_model = model_id
    return pipeline


def run_generation(job_id: str, request: GenerationRequest) -> None:
    with jobs_lock:
        jobs[job_id]["status"] = "processing"
    try:
        MEDIA_ROOT.mkdir(parents=True, exist_ok=True)
        output_dir = (MEDIA_ROOT / job_id).resolve()
        output_dir.mkdir(parents=True, exist_ok=False)
        generator = torch.Generator(device="cuda").manual_seed(int.from_bytes(os.urandom(4), "big"))

        if request.task == "text-to-image":
            pipe = load_pipeline("image", request.model)
            result = pipe(
                prompt=request.prompt,
                width=1024,
                height=1024,
                num_inference_steps=25,
                guidance_scale=7.0,
                generator=generator,
            )
            result.images[0].save(output_dir / "image.png", format="PNG")
            completed = {"images": ["image.png"], "video": None}
        else:
            pipe = load_pipeline("video", request.model)
            result = pipe(
                prompt=request.prompt,
                num_frames=49,
                num_inference_steps=30,
                generator=generator,
            )
            export_to_video(result.frames[0], str(output_dir / "video.mp4"), fps=16)
            completed = {"images": [], "video": "video.mp4"}

        with jobs_lock:
            jobs[job_id].update(status="completed", result=completed, completed_at=int(time.time()))
    except Exception as error:
        # Do not expose model paths, host paths, or stack traces to callers.
        with jobs_lock:
            jobs[job_id].update(status="failed", error=type(error).__name__, completed_at=int(time.time()))


@app.get("/health")
def health():
    return {
        "ok": True,
        "gpuAvailable": torch.cuda.is_available(),
        "imageModel": IMAGE_MODEL,
        "videoModel": VIDEO_MODEL,
        "queueDepth": sum(1 for item in jobs.values() if item["status"] in {"queued", "processing"}),
    }


@app.post("/v1/generations", status_code=202)
def create_generation(
    body: GenerationRequest,
    authorization: str | None = Header(default=None),
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
):
    require_worker_auth(authorization)
    expected_model = IMAGE_MODEL if body.task == "text-to-image" else VIDEO_MODEL
    if body.model != expected_model:
        raise HTTPException(status_code=400, detail="The requested model is not enabled for this task.")
    prompt = body.prompt.strip()
    if not prompt:
        raise HTTPException(status_code=400, detail="Enter a prompt.")

    with jobs_lock:
        if idempotency_key:
            if len(idempotency_key) > 200:
                raise HTTPException(status_code=400, detail="Invalid idempotency key.")
            existing_id = idempotency.get(idempotency_key)
            if existing_id and existing_id in jobs:
                return {"id": existing_id, "status": jobs[existing_id]["status"]}
        active = sum(1 for item in jobs.values() if item["status"] in {"queued", "processing"})
        if active >= MAX_QUEUE:
            raise HTTPException(status_code=429, detail="The media queue is full. Try again later.")
        job_id = uuid.uuid4().hex
        jobs[job_id] = {
            "status": "queued",
            "task": body.task,
            "model": body.model,
            "created_at": int(time.time()),
            "result": None,
        }
        if idempotency_key:
            idempotency[idempotency_key] = job_id

    executor.submit(run_generation, job_id, GenerationRequest(task=body.task, prompt=prompt, model=body.model))
    return {"id": job_id, "status": "queued"}


@app.get("/v1/generations/{job_id}")
def generation_status(job_id: str, authorization: str | None = Header(default=None)):
    require_worker_auth(authorization)
    if not job_id.isalnum() or len(job_id) != 32:
        raise HTTPException(status_code=404, detail="Generation job not found.")
    with jobs_lock:
        job = jobs.get(job_id)
        if not job:
            raise HTTPException(status_code=404, detail="Generation job not found.")
        status = job["status"]
        result = job.get("result") or {}
        task = job["task"]

    images = [asset_url(job_id, name) for name in result.get("images", [])]
    video_name = result.get("video")
    video = asset_url(job_id, video_name) if video_name else None
    return {"id": job_id, "status": status, "images": images, "video": video, "task": task}


@app.get("/v1/assets/{job_id}/{filename}")
def read_asset(
    job_id: str,
    filename: str,
    expires: int = Query(...),
    signature: str = Query(...),
):
    if not job_id.isalnum() or len(job_id) != 32 or filename not in {"image.png", "video.mp4"}:
        raise HTTPException(status_code=404, detail="Asset not found.")
    if expires < int(time.time()) or expires > int(time.time()) + 3700:
        raise HTTPException(status_code=403, detail="Asset link expired.")
    expected = asset_signature(job_id, filename, expires)
    if not hmac.compare_digest(signature, expected):
        raise HTTPException(status_code=403, detail="Asset link is invalid.")
    path = (MEDIA_ROOT / job_id / filename).resolve()
    if MEDIA_ROOT not in path.parents or not path.is_file():
        raise HTTPException(status_code=404, detail="Asset not found.")
    media_type = "image/png" if filename.endswith(".png") else "video/mp4"
    return FileResponse(path, media_type=media_type, filename=filename)
