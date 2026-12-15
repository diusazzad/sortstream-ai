import os
from pathlib import Path
from typing import Optional

from pydantic import BaseModel

try:
    from dotenv import load_dotenv

    _BACKEND_ENV = Path(__file__).resolve().parents[1] / ".env"
    if _BACKEND_ENV.is_file():
        load_dotenv(_BACKEND_ENV, override=False)
except ImportError:
    pass


class Settings(BaseModel):
    app_name: str = "SortStream AI API"
    app_version: str = "1.0.0"
    environment: str = "production"
    gemini_primary_model: str = os.getenv("GEMINI_PRIMARY_MODEL", "gemini-3.1-flash-lite")
    gemini_fallback_model: str = os.getenv(
        "GEMINI_FALLBACK_MODEL", "gemini-3.5-flash-lite"
    )
    gemini_timeout_seconds: float = 20.0
    cors_origins: list[str] = [
        "http://localhost:5173",
        "http://localhost:3000",
        "https://*.vercel.app",
        "https://*.onrender.com",
        "*",
    ]

    def get_gemini_api_key(self, override: Optional[str] = None) -> str:
        """Resolves Gemini API key from explicit request header or runtime environment."""
        if override and override.strip():
            return override.strip()
        env_key = os.getenv("GEMINI_API_KEY", "").strip()
        if env_key:
            return env_key
        return os.getenv("GOOGLE_API_KEY", "").strip()


settings = Settings()
