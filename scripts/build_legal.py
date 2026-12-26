"""Build the public legal pages (Privacy Policy, Terms of Use, homepage) from legal/*.md into _site/.

Run: pip install markdown && python scripts/build_legal.py
Each .md starts with a small front matter block (title, lang, optional alt = link to the other language).
Write the app's name as {{app}} in the texts; APP_NAME below (or LEGAL_APP_NAME) fills it in.
Refuses to build while any [PLACEHOLDER] in capitals is left, unless LEGAL_ALLOW_PLACEHOLDERS=1.
"""
from __future__ import annotations

import html
import os
import re
import sys
from pathlib import Path

import markdown

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "legal"
OUT = ROOT / "_site"
# The app name is filled in everywhere from here: change it in one place when the app is renamed.
APP_NAME = os.environ.get("LEGAL_APP_NAME", "Hella Sound")
PLACEHOLDER = re.compile(r"\[[A-ZА-ЯЁ][A-ZА-ЯЁ0-9 /,\-]{2,}\]")

PAGE = """<!DOCTYPE html>
<html lang="{lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<style>
:root {{ color-scheme: dark; }}
body {{ margin: 0; background: #0b0b0b; color: #f2efe9; font: 16px/1.6 -apple-system, "Segoe UI", Roboto, sans-serif; }}
main {{ max-width: 760px; margin: 0 auto; padding: 32px 20px 80px; }}
a {{ color: #ff3b30; }}
h1 {{ overflow-wrap: anywhere; hyphens: auto; font-size: clamp(22px, 6vw, 30px); line-height: 1.2; text-transform: uppercase; letter-spacing: .02em; }}
h2 {{ font-size: 20px; margin-top: 36px; border-top: 1px solid #2a2a2a; padding-top: 20px; }}
table {{ width: 100%; border-collapse: collapse; font-size: 14px; display: block; overflow-x: auto; }}
th, td {{ border: 1px solid #2a2a2a; padding: 8px; text-align: left; vertical-align: top; }}
th {{ background: #161616; }}
nav {{ font-size: 14px; margin-bottom: 24px; }}
nav a {{ margin-right: 16px; }}
</style>
</head>
<body><main>
<nav>{nav}</nav>
{body}
</main></body>
</html>
"""


def parse(path: Path) -> tuple[dict[str, str], str]:
    text = path.read_text(encoding="utf-8").replace("{{app}}", APP_NAME)
    meta: dict[str, str] = {}
    if text.startswith("---\n"):
        head, text = text[4:].split("\n---\n", 1)
        for line in head.splitlines():
            key, _, value = line.partition(":")
            meta[key.strip()] = value.strip()
    return meta, text


def main() -> int:
    sources = sorted(SRC.rglob("*.md"))
    left = {str(p.relative_to(ROOT)): sorted(set(PLACEHOLDER.findall(p.read_text(encoding="utf-8")))) for p in sources}
    left = {k: v for k, v in left.items() if v}
    if left and os.environ.get("LEGAL_ALLOW_PLACEHOLDERS") != "1":
        for name, items in left.items():
            print(f"{name}: {', '.join(items)}", file=sys.stderr)
        print("Fill the placeholders above before publishing.", file=sys.stderr)
        return 1
    for path in sources:
        meta, text = parse(path)
        rel = path.relative_to(SRC).with_suffix(".html")
        depth = len(rel.parts) - 1
        up = "../" * depth
        nav = [f'<a href="{up}index.html">{html.escape(APP_NAME)}</a>']
        if rel.name != "docs.html":
            nav.append(f'<a href="{up}docs.html">{"Документы" if meta.get("lang") == "ru" else "Documents"}</a>')
        if meta.get("alt"):
            other = "English" if meta.get("lang") == "ru" else "Русский"
            nav.append(f'<a href="{html.escape(meta["alt"])}">{other}</a>')
        body = markdown.markdown(text, extensions=["tables", "nl2br"])
        target = OUT / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(PAGE.format(lang=meta.get("lang", "en"), title=html.escape(" · ".join(dict.fromkeys([meta.get("title", APP_NAME), APP_NAME]))),
                                      nav=" ".join(nav), body=body), encoding="utf-8")
        print("built", target.relative_to(ROOT))
    # The product site (another workflow step) owns /index.html and /site/.
    # Until it is added (it overwrites this file), the documents list doubles as the homepage.
    (OUT / "index.html").write_text((OUT / "docs.html").read_text(encoding="utf-8"), encoding="utf-8")
    (OUT / ".nojekyll").write_text("")
    return 0


if __name__ == "__main__":
    sys.exit(main())
