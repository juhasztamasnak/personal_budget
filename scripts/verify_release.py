"""Validate tracked inputs. Build a local candidate only on explicit request."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
import zipfile
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
NAME = 'personal_budget'
ENTRY = 'index.html'


def git(*args):
    return subprocess.check_output(['git', *args], cwd=ROOT).decode('utf-8').strip()


def required(path):
    item = ROOT / path
    if not item.is_file() or item.is_symlink() or not item.stat().st_size:
        raise ValueError(f'Missing or invalid resource: {path}')
    return item


def check():
    for path in [ENTRY, 'README.md', 'AGENTS.md', 'ROADMAP.md', 'CHANGELOG.md',
                 'docs/testing.md', 'docs/architecture.md', 'docs/release.md']:
        required(path)
    if ENTRY.endswith('xml'):
        manifest = ET.parse(ROOT / ENTRY).getroot()
        required('build-android.ps1')
        return manifest.attrib['{http://schemas.android.com/apk/res/android}versionName']
    page = (ROOT / ENTRY).read_text(encoding='utf-8')
    for src in re.findall(r"""<(?:script|link)\b[^>]*?\b(?:src|href)=["']([^"']+)""", page, re.I):
        if not src.startswith(('http:', 'https:', 'data:', '//', '#')):
            required(src.split('?')[0].lstrip('/'))
    if (ROOT / 'package.json').exists():
        version = json.loads(required('package.json').read_text(encoding='utf-8'))['version']
        if version not in page or version not in required('sw.js').read_text(encoding='utf-8'):
            raise ValueError('Version mismatch: package.json, index.html, sw.js')
        return version
    return None


def allowed(path):
    parts = path.lower().split('/')
    if any(p.startswith('.') or p in {'data','backups','private','secrets','node_modules','dist','__pycache__'} for p in parts):
        return False
    if NAME == 'BuzzQuiz' and path in ('BuzzQuiz.db','BuzzQuiz.en.db'):
        return True
    if NAME == 'personal_budget' and len(parts) > 1 and parts[0] != 'vendor':
        return False
    return Path(path).suffix.lower() in {
        '.html','.css','.js','.mjs','.py','.sql','.cmd','.bat','.ps1','.md','.webmanifest',
        '.svg','.ico','.png','.jpg','.webp','.avif','.ogg','.mp3','.wav','.woff','.woff2','.wasm'
    }


def package(version, actual):
    if not re.fullmatch(r'v\d+\.\d+\.\d+',version) or actual and version != 'v'+actual:
        raise ValueError('Expected vMAJOR.MINOR.PATCH matching the application')
    if git('status','--porcelain','--untracked-files=no'):
        raise ValueError('Commit tracked changes before packaging')
    if ENTRY.endswith('xml'):
        raise ValueError('Use the native signed APK process in docs/release.md')
    files = [p for p in git('-c','core.quotePath=false','ls-files','-z').split('\0') if p and allowed(p)]
    if NAME == 'BuzzQuiz':
        for db in ('BuzzQuiz.db','BuzzQuiz.en.db'):
            if db not in files:
                raise ValueError('Missing bank: '+db)
    archive = ROOT / 'dist' / f'{NAME}-{version}-app.zip'
    archive.parent.mkdir(exist_ok=True)
    records = {}
    for path in files:
        body = required(path).read_bytes()
        if re.search(rb'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\bsk-[a-zA-Z0-9_-]{32,}',body):
            raise ValueError('Review credential marker in '+path)
        records[path] = hashlib.sha256(body).hexdigest()
    notes = git('log','-10','--pretty=format:- %s')
    with zipfile.ZipFile(archive,'x',zipfile.ZIP_DEFLATED) as out:
        for path in files:
            out.write(ROOT / path,path)
        out.writestr('MANIFEST.json',json.dumps(dict(version=version,commit=git('rev-parse','HEAD'),sha256=records),indent=2))
        out.writestr('RELEASE-NOTES.md', f'# {NAME} {version}\n\n{notes}\n')
    print(archive)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--package', metavar='vX.Y.Z')
    args = parser.parse_args()
    detected = check()
    if args.package:
        package(args.package,detected)
    print(NAME, detected or 'manual version', 'OK')
