#!/usr/bin/env python3
"""
scripts/extract-ftm-level-caps.py

Scan every `assets/standalone-games/ftm-lang-<code>.zip`, read the bundled
`lang/<code>/ftm_<code>.json`, and print the `Levels.length` per language.

Output is a JS-object literal you can paste into FTM_TOTAL_LEVELS_BY_LANG in
`lib/ftmLevelCaps.ts`. We don't auto-rewrite the .ts file because Node has no
built-in zip support and we don't want to add a dev dep just for this.

Usage:
    python3 scripts/extract-ftm-level-caps.py
"""
import glob
import json
import os
import sys
import zipfile


def main() -> int:
    root = os.path.abspath(os.path.join(os.path.dirname(__file__), os.pardir))
    pattern = os.path.join(root, "assets", "standalone-games", "ftm-lang-*.zip")
    caps: dict[str, int] = {}
    for zp in sorted(glob.glob(pattern)):
        code = os.path.basename(zp).replace("ftm-lang-", "").replace(".zip", "")
        with zipfile.ZipFile(zp) as z:
            json_name = next(
                (n for n in z.namelist() if n.endswith(f"ftm_{code}.json")),
                None,
            )
            if not json_name:
                print(f"# WARN: {zp} has no ftm_{code}.json", file=sys.stderr)
                continue
            with z.open(json_name) as f:
                data = json.load(f)
        levels = data.get("Levels") if isinstance(data, dict) else None
        if not isinstance(levels, list):
            print(f"# WARN: {zp} has no Levels array", file=sys.stderr)
            continue
        caps[code] = len(levels)

    print("// Paste into FTM_TOTAL_LEVELS_BY_LANG in lib/ftmLevelCaps.ts:")
    print("export const FTM_TOTAL_LEVELS_BY_LANG: Record<string, number> = {")
    for code, n in sorted(caps.items()):
        print(f"  {code}: {n},")
    print("};")
    return 0


if __name__ == "__main__":
    sys.exit(main())
