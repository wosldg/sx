from __future__ import annotations

import os
import re
from collections.abc import Awaitable, Callable
from typing import Annotated, Literal

import edge_tts
from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field, field_validator


DEFAULT_VOICE = os.getenv("EDGE_TTS_DEFAULT_VOICE", "zh-CN-XiaoxiaoNeural")
MAX_INPUT_CHARS = int(os.getenv("EDGE_TTS_MAX_INPUT_CHARS", "5000"))
OPENAI_VOICES = {
    "alloy",
    "ash",
    "ballad",
    "coral",
    "echo",
    "fable",
    "nova",
    "onyx",
    "sage",
    "shimmer",
    "verse",
}
EDGE_VOICE_PATTERN = re.compile(r"^[a-z]{2,3}-[A-Z]{2}-[A-Za-z]+Neural$")

Synthesizer = Callable[..., Awaitable[bytes]]
app = FastAPI(title="SkillForge Edge TTS Adapter", version="1.0.0")


class SpeechRequest(BaseModel):
    model: str = "edge-tts"
    input: str = Field(min_length=1, max_length=MAX_INPUT_CHARS)
    voice: str = DEFAULT_VOICE
    response_format: Literal["mp3"] = "mp3"
    speed: float = Field(default=1.0, ge=0.5, le=2.0)

    @field_validator("input")
    @classmethod
    def reject_blank_input(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("input must not be blank")
        return value


async def synthesize_mp3(*, text: str, voice: str, rate: str) -> bytes:
    audio = bytearray()
    communicate = edge_tts.Communicate(text=text, voice=voice, rate=rate)
    async for chunk in communicate.stream():
        if chunk.get("type") == "audio":
            audio.extend(chunk["data"])
    if not audio:
        raise RuntimeError("Edge TTS returned no audio")
    return bytes(audio)


def get_synthesizer() -> Synthesizer:
    return synthesize_mp3


def resolve_voice(voice: str) -> str:
    if voice.lower() in OPENAI_VOICES:
        return DEFAULT_VOICE
    if not EDGE_VOICE_PATTERN.fullmatch(voice):
        raise ValueError("voice must be an OpenAI alias or an Edge Neural voice name")
    return voice


def speed_to_rate(speed: float) -> str:
    percent = round((speed - 1.0) * 100)
    return f"{percent:+d}%"


@app.exception_handler(HTTPException)
async def http_exception_handler(
    _request: Request, exc: HTTPException
) -> JSONResponse:
    detail = exc.detail if isinstance(exc.detail, dict) else {"message": str(exc.detail)}
    return JSONResponse(status_code=exc.status_code, content={"error": detail})


@app.get("/health")
async def health() -> dict[str, object]:
    return {
        "status": "ok",
        "provider": "edge-tts",
        "default_voice": DEFAULT_VOICE,
        "formats": ["mp3"],
    }


@app.post("/v1/audio/speech")
async def speech(
    request: SpeechRequest,
    synthesizer: Annotated[Synthesizer, Depends(get_synthesizer)],
) -> Response:
    try:
        voice = resolve_voice(request.voice)
    except ValueError as exc:
        raise HTTPException(
            status_code=422,
            detail={"type": "invalid_request_error", "message": str(exc)},
        ) from exc

    try:
        audio = await synthesizer(
            text=request.input,
            voice=voice,
            rate=speed_to_rate(request.speed),
        )
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail={
                "type": "tts_upstream_error",
                "message": "Edge TTS synthesis failed",
            },
        ) from exc

    return Response(content=audio, media_type="audio/mpeg")
