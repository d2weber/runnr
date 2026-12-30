#!/bin/sh
# Package dist/ into runlog.xdc and refuse to ship anything that would not run
# inside a webxdc sandbox.
set -eu
cd "$(dirname "$0")"

rm -rf out runlog.xdc
mkdir out
cp manifest.toml out/
cp -r dist/. out/
(cd out && zip -qr -X ../runlog.xdc manifest.toml index.html assets)
rm -rf out

if grep -q 'type="module"' dist/index.html; then
  echo "build: index.html uses a module script — webxdc cannot load it" >&2
  exit 1
fi
if grep -qE '(src|href)="/' dist/index.html; then
  echo "build: index.html has an absolute path" >&2
  exit 1
fi

python3 - <<'PY'
import sys, zipfile
z = zipfile.ZipFile("runlog.xdc")
names = sorted(n for n in z.namelist() if not n.endswith("/"))
js = [n for n in names if n.startswith("assets/") and n.endswith(".js")]
css = [n for n in names if n.startswith("assets/") and n.endswith(".css")]
allowed = {"manifest.toml", "index.html", *js, *css}
bad = [n for n in names if n not in allowed]
errors = []
if bad:
    errors.append(f"unexpected files in the zip: {bad}")
if len(js) != 1:
    errors.append(f"expected exactly one script, found {js}")
if len(css) != 1:
    errors.append(f"expected exactly one stylesheet, found {css}")
if not js:
    errors.append("no script in the zip")
else:
    body = z.read(js[0]).decode("utf-8", "replace")
    for needle in ("webxdc-mock", "node:test", "import.meta.env.DEV"):
        if needle in body:
            errors.append(f"dev code leaked into the build: {needle}")
if errors:
    print("\n".join("build: " + e for e in errors), file=sys.stderr)
    sys.exit(1)
print("runlog.xdc:", " ".join(names))
print("size:", sum(i.file_size for i in z.infolist()), "bytes uncompressed")
PY
