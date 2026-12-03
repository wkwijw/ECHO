import os
import base64
import binascii
from typing import List, Optional

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from openai import OpenAI

API_KEY = os.getenv("OPENAI_API_KEY")
MODEL = os.getenv("OPENAI_MODEL", "gpt-5.5")

app = FastAPI(
    title="ECHO API",
    description="Backend services for the ECHO intelligent platform",
    version="1.0.0"
)

# Add your actual GitHub Pages origin to this environment variable.
# Example: https://yourusername.github.io
allowed_origins = [
    origin.strip()
    for origin in os.getenv("ALLOWED_ORIGINS", "").split(",")
    if origin.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)

client = OpenAI(api_key=API_KEY) if API_KEY else None


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=3000)
    language: str = Field(default="English", max_length=30)
    history: List[dict] = Field(default_factory=list)


class AnalyzeRequest(BaseModel):
    image_data: str = Field(min_length=1)
    language: str = Field(default="English", max_length=30)
    detected_objects: List[str] = Field(default_factory=list)


def get_client():
    if client is None:
        raise HTTPException(
            status_code=503,
            detail="The AI service is not configured. Add the backend API key."
        )
    return client


def check_image_data(image_data: str) -> str:
    """Validate a base64 image data URL and return its media type."""
    if not image_data.startswith("data:") or ";base64," not in image_data:
        raise HTTPException(status_code=400, detail="Invalid image format.")

    header, encoded = image_data.split(",", 1)
    media_type = header[5:].split(";")[0].lower()

    allowed_types = {"image/jpeg", "image/png", "image/webp"}
    if media_type not in allowed_types:
        raise HTTPException(status_code=400, detail="Use JPEG, PNG or WebP.")

    try:
        decoded = base64.b64decode(encoded, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(status_code=400, detail="Invalid image data.")

    if len(decoded) > 6 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Image is too large.")

    return media_type


@app.get("/")
def home():
    return {
        "name": "ECHO API",
        "status": "running",
        "version": "1.0.0"
    }


@app.get("/health")
def health():
    return {
        "status": "ok",
        "ai_configured": client is not None
    }


@app.post("/api/chat")
def chat(request: ChatRequest):
    ai = get_client()

    safe_history = []
    for item in request.history[-8:]:
        if not isinstance(item, dict):
            continue

        role = item.get("role")
        content = item.get("content")

        if role in {"user", "assistant"} and isinstance(content, str):
            safe_history.append({
                "role": role,
                "content": content[:3000]
            })

    instructions = f"""
You are ECHO, a helpful, accurate and approachable intelligent assistant.

Respond in {request.language}.
Explain technical topics clearly.
Do not pretend to know something when uncertain.
For objects, explain their purpose, common uses, advantages,
limitations, and relevant safety considerations.
Do not provide instructions for dangerous misuse.
Keep answers useful and organised.
"""

    try:
        response = ai.responses.create(
            model=MODEL,
            instructions=instructions,
            input=safe_history + [
                {"role": "user", "content": request.message}
            ],
            max_output_tokens=900
        )

        return {"answer": response.output_text}

    except Exception:
        raise HTTPException(
            status_code=502,
            detail="The AI service could not complete the request. Check the model, API access and billing settings."
        )


@app.post("/api/analyze")
def analyze(request: AnalyzeRequest):
    ai = get_client()
    media_type = check_image_data(request.image_data)

    detected = ", ".join(request.detected_objects[:20]) or "No objects detected by the local detector."

    instructions = f"""
You are ECHO's image-analysis assistant.
Respond in {request.language}.
Describe what is visibly present in the image.
Explain likely purpose and common uses of identified objects.
Mention advantages and limitations where relevant.
Include practical safety considerations when appropriate.
Distinguish visible evidence from guesses.
If uncertain about an object's identity, say so.
Do not claim that the local detector is always correct.
The local detector suggested these labels: {detected}
"""

    try:
        response = ai.responses.create(
            model=MODEL,
            instructions=instructions,
            input=[{
                "role": "user",
                "content": [
                    {
                        "type": "input_text",
                        "text": "Analyse this image for ECHO. Explain the objects and their uses."
                    },
                    {
                        "type": "input_image",
                        "image_url": request.image_data
                    }
                ]
            }],
            max_output_tokens=1000
        )

        return {"answer": response.output_text}

    except Exception:
        raise HTTPException(
            status_code=502,
            detail="Image analysis failed. Check API access and try another image."
        )