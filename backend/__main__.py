"""python -m backend  →  http://127.0.0.1:8000 (workspace + API)."""
import os

import uvicorn

if __name__ == "__main__":
    uvicorn.run("backend.main:app", host=os.environ.get("ATLAS_HOST", "127.0.0.1"), port=int(os.environ.get("ATLAS_PORT", "8000")), log_level="info")
