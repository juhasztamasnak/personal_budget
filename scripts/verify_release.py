"""Validate tracked inputs. Build a local candidate only on explicit request."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
import zipfile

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


def release_files():
    tracked = set(git('-c','core.quotePath=false','ls-files','-z').split('\0'))
    files = {ENTRY,'README.md','CHANGELOG.md','ROADMAP.md','docs/testing.md','docs/architecture.md','docs/release.md'}
    page = required(ENTRY).read_text(encoding='utf-8')
    for src in re.findall(r"""<(?:script|link)\b[^>]*?\b(?:src|href)=["']([^"']+)""", page,re.I):
        if not src.startswith(('http:', 'https:', 'data:', '//', '#')):
            files.add(Path(src.split('?')[0].lstrip('/')).as_posix())
    files.update('Start.bat categories.py cib_import.py config.py database.py db_backup.py recovery.py http_api.py market_prices.py row_store.py row_schema.py server.py splitwise_import.py validation.py schema.sql'.split())
    files.update(p for p in tracked if p.startswith('vendor/') and (p.endswith('.py') or Path(p).name.upper().startswith(('LICENSE','COPYING'))))
    files.add('vendor/xlrd/__init__.py')
    missing = files - tracked
    if missing:
        raise ValueError(f'Untracked or missing inputs: {sorted(missing)[:10]}')
    for path in files:
        p = Path(path)
        if p.is_absolute() or any(x.startswith('.') or x.lower() in {'data','backups','secrets','private'} for x in p.parts):
            raise ValueError(f'Unexpected path: {path}')
        if p.suffix.lower() in {'.p12','.jks','.pem','.key','.sqlite','.db'} and path not in ('BuzzQuiz.db','BuzzQuiz.en.db'):
            raise ValueError(f'Private input: {path}')
    return sorted(files)


def package(version, actual):
    if not re.fullmatch(r'v\d+\.\d+\.\d+',version) or actual and version != 'v'+actual:
        raise ValueError('Expected vMAJOR.MINOR.PATCH matching the application')
    if git('status','--porcelain','--untracked-files=no'):
        raise ValueError('Commit tracked changes before packaging')
    files = release_files()
    archive = ROOT / 'dist' / f'{NAME}-{version}-app.zip'
    archive.parent.mkdir(exist_ok=True)
    records = {}
    for path in files:
        body = required(path).read_bytes()
        if re.search(rb'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\bsk-[a-zA-Z0-9_-]{32,}',body):
            raise ValueError('Review credential marker in '+path)
        records[path] = hashlib.sha256(body).hexdigest()
    notes = required('CHANGELOG.md').read_text(encoding='utf-8').split('## Kiindulási állapot')[0]
    with zipfile.ZipFile(archive,'x',zipfile.ZIP_DEFLATED) as out:
        for path in files:
            out.write(ROOT / path,path)
        out.writestr('MANIFEST.json',json.dumps(dict(version=version,commit=git('rev-parse','HEAD'),sha256=records),indent=2))
        out.writestr('RELEASE-NOTES.md', f'# {NAME} {version}\n\n{notes}\n')
    with zipfile.ZipFile(archive) as check_zip:
        for path, digest in records.items():
            if hashlib.sha256(check_zip.read(path)).hexdigest() != digest:
                raise ValueError('Package integrity error: '+path)
    print(archive)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--package', metavar='vX.Y.Z')
    args = parser.parse_args()
    detected = check()
    if args.package:
        package(args.package,detected)
    print(NAME, detected or 'manual version', 'OK')
