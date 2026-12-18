"""Refresh only the install cache and release identifier, never app code."""
from pathlib import Path
import hashlib, json, re, sys
folder = Path(__file__).resolve().parent / ''
sw = folder / 'sw.js'
src = sw.read_text(encoding='utf-8')
files = json.loads(re.search(r'^const FILES = (.*);$',src,re.M)[1])
models = json.loads(re.search(r'^const MODELS = (.*);$',src,re.M)[1])
for name, info in models.items():
    data = (folder / name).read_bytes()
    info.update(bytes=len(data),sha256=hashlib.sha256(data).hexdigest())
src = re.sub(r'^const MODELS = .*;$',lambda _: 'const MODELS = '+json.dumps(models,separators=(',',':'))+';',src,flags=re.M)
masked = re.sub(r'const VERSION = "[^"]+";', 'const VERSION = "";',src,count=1)
digest = hashlib.sha256(masked.encode())
for file in files:
    assert (folder/file).resolve().is_relative_to(folder.resolve())
    digest.update(file.encode())
    digest.update((folder/file).read_bytes())
version = digest.hexdigest()[:16]
updated = masked.replace('const VERSION = "";', 'const VERSION = "'+version+'";',1)
record = folder/'pwa-release.json'
manifest = json.dumps({'revision':version})+'\n'
if '--check' in sys.argv:
    if updated != sw.read_text(encoding='utf-8') or not record.exists() or manifest != record.read_text():
        raise SystemExit('Refresh PWA files before release')
else:
    sw.write_text(updated,encoding='utf-8')
    record.write_text(manifest,encoding='utf-8')
print(version)
