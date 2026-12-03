"""Production and local uvicorn entrypoint for SortStream AI."""

import os
import sys
from pathlib import Path

# Ensure `backend/` is importable whether invoked from repo root or `backend/`
BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import uvicorn


def main():
    port = int(os.environ.get("PORT", "8000"))
    uvicorn.run("app.main:app", host="0.0.0.0", port=port, log_level="info")


if __name__ == "__main__":
    main()
