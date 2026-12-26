#!/usr/bin/env python3
"""The LQ8 Day poster's fonts: docs/day/fonts/<lang>*.woff2, each with only the letters that language's poster uses (a few KB).

Run after changing a POSTER_* text or LIVE_DAY_EVERY, then run build_docs_translations.py (which refuses a letter
that has no font). Needs python3-fonttools + brotli and the two font families (Debian/Ubuntu: fonts-ubuntu, fonts-noto-core,
fonts-noto-extra, fonts-noto-cjk). Ubuntu Sans draws Latin, Cyrillic and Greek; Noto Sans the other scripts.
usage: build_poster_fonts.py [lang ...]"""
import json, os, sys, unicodedata
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fontTools import subset
from fontTools.ttLib import TTFont
from build_docs_translations import SUPPORTED_LANGUAGES, DOCS_DIR, load_translations, poster_chars

OUT = os.path.join(DOCS_DIR, "day", "fonts")
UBUNTU = "/usr/share/fonts/truetype/ubuntu/UbuntuSans[wdth,wght].ttf"
NOTO = "/usr/share/fonts/truetype/noto/NotoSans%s-%s.ttf"
CJK = "/usr/share/fonts/opentype/noto/NotoSansCJK-%s.ttc"
SCRIPT = {'am': 'Ethiopic', 'bn': 'Bengali', 'gu': 'Gujarati', 'he': 'Hebrew', 'hy': 'Armenian', 'ka': 'Georgian', 'kn': 'Kannada', 'ml': 'Malayalam',
          'my': 'Myanmar', 'or': 'Oriya', 'pa': 'Gurmukhi', 'si': 'Sinhala', 'ta': 'Tamil', 'te': 'Telugu', 'th': 'Thai',
          **{l: 'Arabic' for l in ('ar', 'apc', 'apd', 'arq', 'ary', 'arz', 'fa', 'ur')}, **{l: 'Devanagari' for l in ('hi', 'bho', 'mr', 'ne')}}
CJK_FACE = {'ja': 0, 'ko': 1, 'zh': 2, 'wuu': 2, 'zh-hant': 3, 'yue': 4}


def cut(path, chars, out, face=-1):
    o = subset.Options(); o.flavor = "woff2"; o.hinting = False; o.font_number = face; o.notdef_outline = True
    f = subset.load_font(path, o)
    s = subset.Subsetter(o); s.populate(unicodes=[ord(c) for c in chars]); s.subset(f)
    subset.save_font(f, os.path.join(OUT, out), o)
    return os.path.getsize(os.path.join(OUT, out))


def cmap(path, face=-1):
    return set(map(chr, TTFont(path, fontNumber=face).getBestCmap()))


def main():
    idx_path = os.path.join(OUT, "index.json")
    index = json.load(open(idx_path)) if os.path.exists(idx_path) else {}
    ub = cmap(UBUNTU)
    for lang in sys.argv[1:] or SUPPORTED_LANGUAGES:
        text = poster_chars(load_translations(lang))
        # composed letters where they exist, so that no accent is stacked by hand
        rest = {c for c in text if c not in ub and unicodedata.category(c) != 'Cf'}
        fonts, sizes, have = [], [], set()
        if rest:
            if lang in CJK_FACE: src, face = CJK, CJK_FACE[lang]
            else: src, face = NOTO % (SCRIPT.get(lang, ''), '%s'), -1
            both = cmap(src % 'Bold', face) & cmap(src % 'Regular', face)
            if lang not in CJK_FACE and lang not in SCRIPT: rest = (set(text) & both) | rest   # an alphabet: the whole text from one family
            need = {c for c in text if c in rest or (unicodedata.category(c) == 'Cf')}
            need |= set(unicodedata.normalize('NFD', ''.join(need)))   # the two halves some Indian vowel signs are drawn from
            missing = {c for c in rest if c not in both}
            if missing: sys.exit(f"{lang}: no font has {sorted(missing)}")
            for style, w in (('Regular', '100 500'), ('Bold', '600 900')):
                name = f"{lang}-{style[0].lower()}.woff2"
                sizes.append(cut(src % style, need & both, name, face)); fonts.append(["LQT", name, w])
            have |= need & both
        sizes.append(cut(UBUNTU, text & ub, f"{lang}.woff2")); fonts.append(["LQU", f"{lang}.woff2", "100 800", "75% 100%"])
        have |= text & ub
        index[lang] = {"fonts": fonts, "chars": "".join(sorted(have))}
        print(f"{lang}: {sum(sizes) / 1024:.1f} KB in {len(sizes)}")
    with open(idx_path, "w", encoding="utf-8") as f:
        f.write("{\n" + ",\n".join(json.dumps(k) + ": " + json.dumps(index[k], ensure_ascii=False) for k in SUPPORTED_LANGUAGES if k in index) + "\n}\n")


if __name__ == "__main__":
    main()
