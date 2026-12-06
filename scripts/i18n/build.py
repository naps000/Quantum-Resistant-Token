"""Write site/i18n/<lang>.json from translations.py. English stays in the HTML."""
import json, os, sys, opencc
sys.path.insert(0, os.path.dirname(__file__))
from translations import LANGS, SAME
out = os.path.join(os.path.dirname(__file__), "..", "..", "site", "i18n")
langs = dict(LANGS)
t2 = opencc.OpenCC("s2twp")
langs["zh-Hant"] = {k: t2.convert(v).replace("計算機", "電腦") for k, v in LANGS["zh-Hans"].items()}
for code, d in langs.items():
    d = dict(d)
    for k, src in SAME.items():
        d.setdefault(k, d[src])
    json.dump(d, open(os.path.join(out, f"{code}.json"), "w"), ensure_ascii=False, indent=0, sort_keys=True)
    print(code, len(d))
