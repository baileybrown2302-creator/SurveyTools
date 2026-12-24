#!/usr/bin/env python3
"""Rebuild desktop/app/ from the main app (run from the repo root: python3 tools/build_desktop.py).

The Office desktop version (/desktop/) is the main app inside an office shell (desktop/index.html:
sidebar, project setup dashboard, send-to-crew). desktop/app/ is a generated copy of main with:
  * the SAME databases as main (FieldToolsDB / FieldToolsStationPhotos): projects set up here are the same
    projects the main app sees on this computer, and every export / import is main's own code, so files
    move between the phone app and the desktop app unchanged
  * no service worker of its own (an office computer is online; main's worker still covers it if installed)
  * the desktop layout always on (lib/desktop.js), even when the shell's sidebar makes the page narrower than 1024px
  * the home page's Office-version link goes to the shell (../index.html)
  * Project Manager's "Open in Beta" link pointed at /beta/ (two folders up)
  * desktop_frame.js (hand-written, in desktop/) loaded on every page: when a page is shown inside the
    shell it hides the "Menu" links and sends "go home" back to the shell
  * the Office-only pages in desktop/pages/ added (they use main's lib/ files; the phone app doesn't have them)
Nothing else may differ from main; the build checks that before it finishes. Never edit desktop/app/ by hand.
"""
import filecmp, os, re, shutil, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'desktop', 'app')
PAGES = os.path.join(ROOT, 'desktop', 'pages')     # hand-written pages only the Office version has
SKIP = {'sw.js', 'README.md', 'CLAUDE.md'}
TAG = '<script src="../desktop_frame.js"></script>'
# Files that are allowed to differ from main (and exactly how) - everything else must be a byte copy
PATCHED = {'db.js', 'lib/desktop.js', 'project_manager.html', 'index.html'}


def edit(text, old, new, path, count=1):
    if text.count(old) != count:
        sys.exit(f'build_desktop: expected {count}x {old!r} in {path}, found {text.count(old)}')
    return text.replace(old, new)


def main():
    if os.path.isdir(OUT):
        shutil.rmtree(OUT)
    os.makedirs(OUT)
    for name in sorted(os.listdir(ROOT)):
        src = os.path.join(ROOT, name)
        if name in SKIP or name.startswith('.') or not os.path.isfile(src):
            continue
        if name.endswith(('.html', '.js', '.png', '.json')):
            shutil.copy2(src, os.path.join(OUT, name))
    own = sorted(n for n in os.listdir(PAGES) if n.endswith('.html'))
    for name in own:
        if os.path.exists(os.path.join(ROOT, name)):
            sys.exit(f'build_desktop: desktop/pages/{name} has the same name as a page of main')
        shutil.copy2(os.path.join(PAGES, name), os.path.join(OUT, name))
    shutil.copytree(os.path.join(ROOT, 'lib'), os.path.join(OUT, 'lib'))

    def patch(rel, fn):
        p = os.path.join(OUT, rel)
        with open(p, encoding='utf-8') as f:
            t = f.read()
        t = fn(t, rel)
        with open(p, 'w', encoding='utf-8') as f:
            f.write(t)

    patch('db.js', lambda t, p: edit(t,
        "if ('serviceWorker' in navigator && location.protocol !== 'file:') {", "if (false) { // desktop: no service worker of its own", p))
    patch('lib/desktop.js', lambda t, p: edit(t,
        "var mq = window.matchMedia ? window.matchMedia('(min-width: 1024px)') : { matches: false };",
        "var mq = { matches: true }; // Office desktop version: always the desktop layout", p))

    # The app's home page (only seen when a page is opened outside the shell) links back to the shell
    patch('index.html', lambda t, p: edit(t, '<a href="desktop/index.html"', '<a href="../index.html"', p))

    for name in os.listdir(OUT):
        if name.endswith('.html'):
            patch(name, lambda t, p: re.sub(r'<head>', '<head>\n' + TAG, t, count=1))

    # Sanity: everything except the two patched files is main's code with only the frame tag added,
    # so the desktop app saves, exports and imports exactly what the phone app does.
    for dp, _, files in os.walk(OUT):
        for f in files:
            out = os.path.join(dp, f)
            rel = os.path.relpath(out, OUT).replace(os.sep, '/')
            src = os.path.join(PAGES if rel in own else ROOT, rel)
            if rel in PATCHED:
                continue
            if f.endswith('.html'):
                a = open(out, encoding='utf-8').read().replace('<head>\n' + TAG, '<head>', 1)
                if a != open(src, encoding='utf-8').read():
                    sys.exit(f'build_desktop: {rel} differs from main')
            elif not filecmp.cmp(out, src, shallow=False):
                sys.exit(f'build_desktop: {rel} differs from main')
    db = open(os.path.join(OUT, 'db.js'), encoding='utf-8').read()
    for need in ("'FieldToolsDB'", "'FieldToolsStationPhotos'"):
        if need not in db:
            sys.exit(f'build_desktop: desktop db.js must use the main database {need}')
    print('desktop/app rebuilt:', len(os.listdir(OUT)), 'entries')


if __name__ == '__main__':
    main()
