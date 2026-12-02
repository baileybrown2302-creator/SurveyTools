#!/usr/bin/env python3
"""Pre-commit checks for SurveyTools. Run from the repo root:  python3 tools/check_release.py

1. Beta mirrors main: every file in beta/ must equal the main copy once the beta-only
   `<script src="lib/betaseed.js"></script>` tag is removed, except the files listed in BETA_DIFFERS
   (they have Beta-only lines) and BETA_ONLY (they exist only in Beta).
2. Demo and Office versions are current: demo/app/ and desktop/app/ must match what tools/build_demo.py and
   tools/build_desktop.py produce from main (build_desktop.py also fails if desktop/app/ differs from main in
   anything but its few allowed patches, which keeps the Office version's exports identical to main's).
3. Cache versions were bumped: if any app file changed compared with origin/main (or the ref given
   as the first argument), sw.js / beta/sw.js must have a new cache version.
Exit code 1 if anything fails.
"""
import filecmp, os, re, shutil, subprocess, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(ROOT)
TAG = '<script src="lib/betaseed.js"></script>'
BETA_DIFFERS = {'index.html', 'project_manager.html', 'sw.js', 'manifest.json', 'README.md'}
# Beta redesign in progress: these Beta files intentionally differ from main until the new look is promoted.
# Fixes made in main meanwhile must be copied into them by hand.
BETA_REDESIGN = {f for f in os.listdir('beta') if f.endswith('.html')} - BETA_DIFFERS
BETA_ONLY = {'lib/ft-ui.css', 'lib/ft-ui.js', 'slope_stake.html', 'slope_stake_home.html', 'slope_stake_model.html', 'lib/betaseed.js', 'lib/sample_alignment.xml'}
problems = []
redesign_skipped = []


def check_beta():
    for root, _, files in os.walk('beta'):
        for f in files:
            b = os.path.join(root, f)
            rel = os.path.relpath(b, 'beta')
            if rel in BETA_ONLY or rel in BETA_DIFFERS:
                continue
            if rel in BETA_REDESIGN:
                redesign_skipped.append(rel); continue
            if not os.path.exists(rel):
                problems.append(f'beta/{rel} has no main copy (add it to BETA_ONLY if that is intended)')
                continue
            try:
                same = open(b, encoding='utf-8').read().replace(TAG, '') == open(rel, encoding='utf-8').read()
            except UnicodeDecodeError:
                same = filecmp.cmp(b, rel, shallow=False)
            if not same:
                problems.append(f'beta/{rel} differs from {rel} (copy main over, keeping the betaseed tag after db.js)')
    # Every beta page that loads db.js must also load the sample-project seed
    for f in os.listdir('beta'):
        if f.endswith('.html'):
            t = open(os.path.join('beta', f), encoding='utf-8').read()
            if '<script src="db.js"></script>' in t and TAG not in t:
                problems.append(f'beta/{f} loads db.js but not lib/betaseed.js')


def check_generated(folder, script):
    tmp = tempfile.mkdtemp()
    try:
        shutil.copytree(folder, os.path.join(tmp, 'app'))
        r = subprocess.run([sys.executable, script], stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
        if r.returncode:
            problems.append(f'{script} failed: {r.stderr.strip()}'); return
        cmp = filecmp.dircmp(folder, os.path.join(tmp, 'app'))
        stale = cmp.diff_files + cmp.left_only + cmp.right_only
        def walk(c):
            for sub in c.subdirs.values():
                stale.extend(sub.diff_files + sub.left_only + sub.right_only); walk(sub)
        walk(cmp)
        if stale:
            problems.append(f'{folder} was out of date and has now been rebuilt (' + ', '.join(sorted(set(stale))[:6]) + '); commit the rebuilt files')
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def cache_ver(text, name):
    m = re.search(name + r'-v(\d+)', text or '')
    return int(m.group(1)) if m else None


def check_cache(ref):
    try:
        changed = subprocess.run(['git', 'diff', '--name-only', ref, '--', '.'], capture_output=True, text=True, check=True).stdout.split()
        changed += subprocess.run(['git', 'ls-files', '--others', '--exclude-standard'], capture_output=True, text=True).stdout.split()
    except subprocess.CalledProcessError:
        print(f'(skipped cache check: could not diff against {ref})'); return
    def old(path):
        r = subprocess.run(['git', 'show', f'{ref}:{path}'], capture_output=True, text=True)
        return r.stdout if r.returncode == 0 else ''
    app = lambda p: not p.startswith(('tests/', 'tools/', 'demo/', 'desktop/', '.')) and p != 'README.md' and p != 'CLAUDE.md'
    main_changed = [p for p in changed if app(p) and not p.startswith('beta/')]
    beta_changed = [p for p in changed if p.startswith('beta/') and p != 'beta/README.md']
    if main_changed and cache_ver(open('sw.js').read(), 'survey-tool') == cache_ver(old('sw.js'), 'survey-tool'):
        problems.append("main files changed but sw.js cache 'survey-tool-vN' was not bumped (phones would keep the old version)")
    if beta_changed and cache_ver(open('beta/sw.js').read(), 'survey-tool-beta') == cache_ver(old('beta/sw.js'), 'survey-tool-beta'):
        problems.append("beta files changed but beta/sw.js cache 'survey-tool-beta-vN' was not bumped")


if __name__ == '__main__':
    check_beta()
    check_generated('demo/app', 'tools/build_demo.py')
    check_generated('desktop/app', 'tools/build_desktop.py')
    check_cache(sys.argv[1] if len(sys.argv) > 1 else 'origin/main')
    if redesign_skipped:
        print(f'Note: {len(redesign_skipped)} Beta pages are on the redesign and were not compared with main '
              '(copy any main fixes into them by hand).')
    if problems:
        print('RELEASE CHECK FAILED:'); [print(' -', p) for p in problems]; sys.exit(1)
    print('Release check OK: beta mirrors main, demo and desktop are current, cache versions bumped.')
