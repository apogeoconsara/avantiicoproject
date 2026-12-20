#!/usr/bin/env python3
"""Inline frontend/css + frontend/js into one self-contained HTML file for easy sharing.
Usage: python3 tools/bundle.py   ->  dist/atlas-workspace-preview.html
"""
import re
from pathlib import Path

root = Path(__file__).resolve().parent.parent
fe = root / "frontend"
html = (fe / "index.html").read_text(encoding="utf-8")

def css(m):
    return "<style>\n" + (fe / m.group(1)).read_text(encoding="utf-8") + "\n</style>"

def js(m):
    code = (fe / m.group(1)).read_text(encoding="utf-8").replace("</script", "<\\/script")
    return "<script>\n/* " + m.group(1) + " */\n" + code + "\n</script>"

html = re.sub(r'<link rel="stylesheet" href="([^"]+)">', css, html)
html = re.sub(r'<script src="([^"]+)"></script>', js, html)
out = root / "dist" / "atlas-workspace-preview.html"
out.parent.mkdir(exist_ok=True)
out.write_text(html, encoding="utf-8")
print(f"wrote {out.relative_to(root)} ({out.stat().st_size / 1024:.0f} KB)")
