import os
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
os.environ["ATLAS_DB"] = str(Path(tempfile.mkdtemp()) / "test.db")
os.environ["ATLAS_LLM"] = "mock"
os.environ.pop("ANTHROPIC_API_KEY", None)
