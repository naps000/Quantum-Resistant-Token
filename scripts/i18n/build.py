"""Write site/i18n/<lang>.json. English stays in the HTML; run after editing translations."""
import json, os, re, sys, opencc
from bs4 import BeautifulSoup
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from translations import LANGS, SAME
from pages_zh_ja import ZH, JA
from pages_ko import KO
from pages_vi_es import VI, ES
from pages_extra import EXTRA
SITE = os.path.join(HERE, "..", "..", "site")

SAME_PAGES = {
    "devnet.039": "devnet.023", "devnet.070": "devnet.023", "devnet.083": "devnet.023",
    "devnet.040": "devnet.024", "devnet.071": "devnet.024", "devnet.084": "devnet.024",
    "devnet.041": "devnet.025", "devnet.072": "devnet.025", "devnet.085": "devnet.025",
    "devnet.033": "devnet.030", "devnet.086": "devnet.073",
    "learn.036": "learn.033", "learn.037": "learn.034", "learn.040": "learn.034",
}

english = {}
for page in ("index", "learn", "devnet"):
    soup = BeautifulSoup(open(os.path.join(SITE, page + ".html")).read(), "html.parser")
    for el in soup.select("[data-i18n]"):
        english[el["data-i18n"]] = el

def expand(key, text):
    el = english[key]
    anchors, codes = el.find_all("a"), el.find_all("code")
    def a_open(m):
        a = anchors[int(m.group(1)) - 1]
        attrs = "".join(f' {k}="{" ".join(v) if isinstance(v, list) else v}"' for k, v in a.attrs.items())
        return f"<a{attrs}>"
    text = re.sub(r"\[a(\d)\]", a_open, text)
    text = re.sub(r"\[/a\d\]", "</a>", text)
    text = re.sub(r"\[c(\d)\]", lambda m: str(codes[int(m.group(1)) - 1]), text)
    t = el.find("time")
    if t is not None:
        text = text.replace("[t]", f'<time datetime="{t["datetime"]}">').replace("[/t]", "</time>")
    text = text.replace("[s]", "<span>").replace("[/s]", "</span>")
    assert "[" not in re.sub(r"<[^>]+>", "", text) or "[" in el.get_text(), (key, text)
    return text

pages = {"zh-Hans": ZH, "ja": JA, "ko": KO, "vi": VI, "es": ES}
t2 = opencc.OpenCC("s2twp")
built = {}
for code, base in LANGS.items():
    d = dict(base)
    for k, src in SAME.items():
        d.setdefault(k, d[src])
    for k, v in pages[code].items():
        d[k] = expand(k, v)
    for k, v in EXTRA[code].items():
        d[k] = v
    for k, src in SAME_PAGES.items():
        if src in d: d.setdefault(k, d[src])
    built[code] = d
built["zh-Hant"] = {k: t2.convert(v).replace("計算機", "電腦") for k, v in built["zh-Hans"].items()}
for code, d in built.items():
    unknown = set(d) - set(english) - {k for k in d if k.startswith('ui.') and k != 'ui.copy'}
    assert not unknown, (code, unknown)
    json.dump(d, open(os.path.join(SITE, "i18n", f"{code}.json"), "w"), ensure_ascii=False, indent=0, sort_keys=True)
    print(code, len(d), "of", len(english))
