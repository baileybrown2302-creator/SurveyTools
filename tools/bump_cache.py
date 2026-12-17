#!/usr/bin/env python3
"""Bump the service-worker cache versions when app files changed (run from anywhere).

    python3 tools/bump_cache.py [REF]          # compare with REF (default origin/main) and bump what is needed
    python3 tools/bump_cache.py REF --check    # only report; exit 1 if a bump is missing

Main files changed  -> sw.js       'survey-tool-vN'      becomes main's N + 1
Beta files changed  -> beta/sw.js  'survey-tool-beta-vN' becomes beta's N + 1
"Changed" ignores tests/, tools/, demo/, desktop/, manual/pages/, dot-files and *.md. The new number is always
REF's number + 1 (or kept if the file already has a higher one), so running it again after a merge is safe.

GitHub runs this on every push to main (.github/workflows/bump-cache.yml), so work branches don't bump versions.
"""
import os, re, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(ROOT)
FILES = (('sw.js', 'survey-tool', lambda p: not p.startswith('beta/')),
         ('beta/sw.js', 'survey-tool-beta', lambda p: p.startswith('beta/')))


def git(*args):
    return subprocess.run(['git', *args], capture_output=True, text=True)


def app_file(p):
    return not p.startswith(('tests/', 'tools/', 'demo/', 'desktop/', 'manual/pages/', '.')) and not p.endswith('.md')


def ver(text, name):
    m = re.search(re.escape(name) + r'-v(\d+)\b', text or '')
    return int(m.group(1)) if m else None


def run(ref, check_only=False):
    """Returns a list of problems (check_only) or of changes made."""
    r = git('diff', '--name-only', ref, '--', '.')
    if r.returncode:
        return [f'could not diff against {ref}: {r.stderr.strip()}'] if check_only else []
    changed = r.stdout.split() + git('ls-files', '--others', '--exclude-standard').stdout.split()
    changed = [p for p in changed if app_file(p)]
    out = []
    for path, name, mine in FILES:
        if not any(mine(p) for p in changed if p != path):
            continue
        old = ver(git('show', f'{ref}:{path}').stdout, name) or 0
        text = open(path, encoding='utf-8').read()
        cur = ver(text, name)
        if cur is not None and cur > old:
            continue
        if check_only:
            out.append(f"{path}: app files changed but '{name}-vN' is still v{cur}"); continue
        new = re.sub(re.escape(name) + r'-v\d+\b', f'{name}-v{old + 1}', text, count=1)
        open(path, 'w', encoding='utf-8').write(new)
        out.append(f'{path}: {name}-v{cur} -> v{old + 1}')
    return out


if __name__ == '__main__':
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    check = '--check' in sys.argv
    res = run(args[0] if args else 'origin/main', check)
    print('\n'.join(res) if res else 'Cache versions: nothing to bump.')
    sys.exit(1 if check and res else 0)
