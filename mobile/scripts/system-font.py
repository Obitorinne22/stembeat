#!/usr/bin/env python3
"""Move text styles to the system face (SF Pro on iPhone, Roboto on Android), 2026-12-24.

`fontFamily: brandFont.X` and literal Oswald/Manrope families become `...font.<weight>` spreads,
`font` is added to the '@/theme' import. Run from mobile/: python3 scripts/system-font.py
The wordmark (logo) keeps Oswald and is skipped. JetBrains Mono (DJ readouts) is left as is.
"""
import pathlib, re

SKIP = {'src/components/Wordmark.tsx', 'src/theme/tokens.ts', 'src/theme/index.ts'}
LIT = {
    'Oswald_400Regular': 'semibold', 'Oswald_500Medium': 'semibold', 'Oswald_600SemiBold': 'bold',
    'Oswald_700Bold': 'heavy', 'Manrope_500Medium': 'regular', 'Manrope_600SemiBold': 'semibold',
    'Manrope_700Bold': 'bold',
}
for p in pathlib.Path('src').rglob('*.ts*'):
    rel = str(p)
    if rel in SKIP:
        continue
    s = p.read_text()
    o = s
    s = re.sub(r"fontFamily: brandFont\.(\w+)", r"...font.\1", s)
    s = re.sub(r"fontFamily: '(%s)'" % '|'.join(LIT), lambda m: '...font.' + LIT[m.group(1)], s)
    if s == o:
        continue
    m = re.search(r"import \{([^}]*)\} from '@/theme';", s)
    if m and not re.search(r"\bfont\b", m.group(1)):
        s = s[:m.start(1)] + m.group(1).rstrip() + ', font ' + s[m.end(1):]
    elif not m:
        lines = s.split('\n')
        last = max(i for i, l in enumerate(lines) if l.startswith('import '))
        while not lines[last].rstrip().endswith(';'):
            last += 1
        lines.insert(last + 1, "import { font } from '@/theme';")
        s = '\n'.join(lines)
    p.write_text(s)
    print('updated', rel)

# Drop brandFont from imports where nothing uses it any more.
for p in pathlib.Path('src').rglob('*.ts*'):
    s = p.read_text()
    if str(p) in SKIP or 'brandFont' not in s or re.search(r"brandFont\.", s):
        continue
    s = re.sub(r"\bbrandFont,\s*", "", s, count=1)
    p.write_text(s)
