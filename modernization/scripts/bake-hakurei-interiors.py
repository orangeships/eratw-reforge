"""Bake the approved DOM-based ASCII construction into Node-safe art sources.

Run from the repository root with Python Playwright installed. This only reads
the creator preview and writes its registered background.source.html files.
Then run build-ascii-scene-art.mjs --only shrine-storehouse shrine-hondou.
"""
import argparse
import json
from pathlib import Path

from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--browser", help="Optional Chromium/Edge executable path")
parser.add_argument("--source", default="ascii-scenes/hakurei-storehouse-hondou.html", help="Creator HTML path relative to the repository root")
args = parser.parse_args()
source = (root / args.source).resolve()
source.relative_to(root)
with sync_playwright() as playwright:
    browser = playwright.chromium.launch(
        headless=True, **({"executable_path": args.browser} if args.browser else {})
    )
    page = browser.new_page()
    page.goto(source.as_uri())
    art = page.evaluate("""() => SCENES.map(def => {
      const g = new Grid(def.cols, def.rows), L = new Light(), extra = def.build(g,L) || {};
      return {id:def.id,title:def.title,sub:def.sub,alt:def.alt,
        cols:g.W,rows:g.H,chars:g.c.join(''),colors:g.f,tags:g.t,light:L,weatherWindows:extra.weatherWindows};
    })""")
    browser.close()

engine = source.read_text(encoding="utf-8").split("// Geometry follows", 1)[0]
for scene in art:
    if scene["id"] not in ("shrine-storehouse", "shrine-hondou", "shrine-roka"):
        raise ValueError("Unexpected creator scene")
    palette, lookup, indexes = [], {}, []
    for color in scene.pop("colors"):
        key = json.dumps(color)
        if key not in lookup:
            lookup[key] = len(palette)
            palette.append(color)
        indexes.append(lookup[key])
    scene.update(palette=palette, indexes=indexes)
    payload = json.dumps(scene, ensure_ascii=False, separators=(",", ":"))
    script = """// Offline grid snapshot from SOURCE.
// Regenerate with modernization/scripts/bake-hakurei-interiors.py.
const ART=PAYLOAD;
scene({...ART,build(g,L){
 g.c=Array.from(ART.chars);g.f=ART.indexes.map(i=>ART.palette[i]);g.t=ART.tags.slice();g.weatherWindows=ART.weatherWindows;
 L.bg=ART.light.bg;L.areas=ART.light.areas;L.glows=ART.light.glows;
 return {fx:[],weatherWindows:ART.weatherWindows};
}});
mount();
</script></body></html>
""".replace("PAYLOAD", payload).replace("SOURCE", source.relative_to(root).as_posix())
    target = root / "modernization/scenes" / scene["id"] / "background.source.html"
    target.write_text(engine + script, encoding="utf-8")
    print(f"Baked {scene['id']} ({scene['cols']}x{scene['rows']})")
