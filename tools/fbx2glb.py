#!/usr/bin/env python3
"""Turn tools/fbx2glb.html's output (saved with headless Chrome's --dump-dom)
into .glb files.

    python3 tools/fbx2glb.py dump.html public/models/monsters [prefix]

Writes <outdir>/<prefix><name lowercased>.glb for each converted model.
"""
import base64
import html
import os
import re
import sys


def main():
    dump, outdir = sys.argv[1], sys.argv[2]
    prefix = sys.argv[3] if len(sys.argv) > 3 else ""
    text = open(dump, encoding="utf-8").read()
    os.makedirs(outdir, exist_ok=True)
    found = re.findall(r'<pre class="glb" data-name="([^"]+)">([^<]*)</pre>', text)
    for name, data in found:
        path = os.path.join(outdir, prefix + html.unescape(name).lower() + ".glb")
        with open(path, "wb") as f:
            f.write(base64.b64decode(data))
        print(f"wrote {path} ({os.path.getsize(path)} bytes)")
    info = re.search(r'<pre id="info">([^<]*)</pre>', text)
    if info:
        print(html.unescape(info.group(1)))
    if not found:
        sys.exit("no models found in the dump")


if __name__ == "__main__":
    main()
