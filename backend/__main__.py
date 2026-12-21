"""python -m backend  →  http://127.0.0.1:8000 (workspace + API).

Public hosting (e.g. Render): set ATLAS_HOST=0.0.0.0 and ATLAS_ACCESS_TOKEN. PORT is honoured when ATLAS_PORT is not set.
A non-loopback host without an access token is refused at start-up, because the server can spend the Claude API key.
"""
import os
import sys

import uvicorn

if __name__ == "__main__":
    host = os.environ.get("ATLAS_HOST", "127.0.0.1")
    port = int(os.environ.get("ATLAS_PORT") or os.environ.get("PORT") or "8000")
    if host not in ("127.0.0.1", "localhost", "::1") and not os.environ.get("ATLAS_ACCESS_TOKEN", "").strip():
        sys.exit("Refusing to listen on %s without ATLAS_ACCESS_TOKEN: set an access code (backend environment variable) before exposing Atlas." % host)
    uvicorn.run("backend.main:app", host=host, port=port, log_level="info")
