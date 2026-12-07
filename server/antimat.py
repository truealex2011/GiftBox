"""Fuzzy profanity roots: every Russian letter is matched together with the latin letters, digits and symbols
that imitate it (look-alikes and transliteration), letters may be stretched (хууууй) and split by punctuation
(х.у-й, х..у....-й). Roots are matched as substrings of one whitespace-delimited chunk, so "заlupа",
"нaхyй", "xuyня", "п!зда" and "пи3дец" are all caught, while ordinary words are protected by boundaries."""
from __future__ import annotations

import re
import unicodedata

# regex fragments for every letter: cyrillic + imitations
LETTER = {
    "а": r"[аa@4]", "б": r"[б6b]", "в": r"[вbv]", "г": r"[гgr]", "д": r"[дd]", "е": r"[еёe3]", "ё": r"[ёеe3]",
    "ж": r"(?:ж|zh)", "з": r"[зz3]", "и": r"[иiu1!|]", "й": r"[йиjyi1]", "к": r"[кk]", "л": r"[лl]", "м": r"[мm]",
    "н": r"[нnh]", "о": r"[оo0]", "п": r"[пpn]", "р": r"[рpr]", "с": r"[сcs$]", "т": r"[тt]", "у": r"[уyu]",
    "ф": r"[фf]", "х": r"[хxh]", "ц": r"(?:ц|c|ts)", "ч": r"(?:ч|4|ch)", "ш": r"(?:ш|w|sh)", "щ": r"(?:щ|sch|shch)",
    "я": r"(?:я|ya)", "ю": r"(?:ю|yu)", "э": r"[эe3]",
}
SOFT = r"[ьъ'`’b]*"  # soft/hard sign, optional everywhere
# punctuation that people stick between letters; whitespace is deliberately NOT here
FILL = r"[.\-_*·•,'\"`~^/\\:;+=<>()\[\]{}]*"
LEFT = r"(?<![a-zа-яё])"
RIGHT = r"(?![a-zа-яё])"
# prefixes in front of "ебать"-type roots (cyrillic and the way they are typed in latin)
PREFIX = (
    r"(?:за|вы|у|по|на|от|до|пере|съ|объ|об|раз|рас|про|при|под|вз|ис|из|с|во|"
    r"za|vy|u|po|na|ot|do|pere|ob|raz|ras|pro|pri|pod|vz|is|iz|s|vo)?"
)


def fuzzy(root: str, *, fill: bool = True) -> str:
    """Build a pattern for a cyrillic root that tolerates imitations, repeats and punctuation."""
    out = []
    for ch in root:
        if ch in "ьъ":
            out.append(SOFT)
            continue
        piece = LETTER.get(ch, re.escape(ch))
        out.append(f"{piece}+" + (FILL if fill else ""))
    return "".join(out)


F = fuzzy
# final vowel of хуй-type words: latin e is excluded on purpose (hue, huge, Hugh)
HUY_END = r"(?:[йиеёяю]|[jyi1u]|ya|yu)"

STRONG = [
    # хуй and relatives (хуй, хуя, хуе, хую, хуи, хуйня, нахуй, похуй, дохуя, хуёвый)
    F("х") + F("у") + HUY_END,
    # пизда: пизда, пиздец, пиздеть, пезда, распиздяй
    F("п") + r"(?:[иеё1!|iu3e]+" + FILL + r")" + F("з") + F("д"),
    # охуел, хуевый, huel, huev (latin "hue" alone stays legal)
    F("ху") + r"[еёe3]+" + FILL + r"[lvnлвн]",
    # залупа
    F("залуп"),
    # блядь, блять, блядина, блядство
    F("бл") + r"(?:я|ya|y[a@4]|ea|еа|э|e)+" + FILL + r"[дтdt]+" + SOFT,
    # мудак, мудила, мудозвон, мудень
    F("муд") + r"(?:а[кx]|и[лl]|о[зz]|е[нn]ь|л[оо])",
    # пидор, пидар, пидрила, педик, педераст
    F("п") + r"[иеё]+" + FILL + F("д") + r"(?:[оа]+" + FILL + F("р") + r"|" + F("р") + r"|и" + FILL + F("к") + r"|е" + FILL + F("раст") + r")",
    # гандон
    F("г") + r"[ао]+" + FILL + F("ндон"),
    # шлюха
    F("шлюх"),
    # дрочить
    F("дроч") + r"[иуеёьiuey]",
    # еблан, ебло, ебучий
    F("еб") + r"(?:[лl]+" + FILL + r"[аоuyи]|[уu]+" + FILL + F("ч")+ r")",
]

# roots that need a word start (optionally after a prefix): еб-, ёб- family
ЕБ = (
    LEFT + PREFIX + FILL + r"[еёe3]+" + FILL + r"[бb6]+" + FILL
    + r"(?:[аa@4]+" + FILL + r"[нnтtлl]|[уyu]+" + FILL + r"[чнnтt]|[ёеe3]+" + FILL + r"[тtш]|[иiu1]+" + FILL + r"[тtсs]|[нnн]+" + FILL + r"[уyuыиi]|[иi1]+" + FILL + r"щ|[лl]+" + FILL + r"[аa@4оo0уyиi]|[ыy]+" + FILL + r"[рrнn])"
)

# short words, only as whole chunks (with the usual endings)
WHOLE = [
    F("сук") + r"(?:а+|и+|у+|е+|ой|ам|ами|ах)" + FILL,
    F("сучк") + r"[аиуе]" + FILL,
    F("жоп") + r"(?:а+|ы+|у+|е+|ой|ами|ах)" + FILL,
    F("манд") + r"(?:а+|ы+|у+|е+|ой|ов|ищ[а-я]*|авошк[а-я]*)" + FILL,
    F("долбо") + r"[еёe3]+" + FILL + F("б"),
    F("уеб") + r"(?:ок|ищ|ан)",
    F("мраз") + r"(?:ь|и+|ота)",
    F("ублюд") + r"(?:ок|к[аи])",
    F("гнид") + r"[аыу]",
    F("бл") + r"(?:я+|ya+|y[a@4]+|э+)" + FILL,
    r"(?:на|по|за|ни|от|до)?х[её]р(?:а|у|ом|ы|ам|ь|ня|ов[а-я]*)?",  # cyrillic only: latin "her" is an english word
]

_strong = re.compile("|".join(f"(?:{p})" for p in STRONG))
_eb = re.compile(ЕБ)
_whole = re.compile(LEFT + "(?:" + "|".join(f"(?:{p})" for p in WHOLE) + ")" + RIGHT)

# words that contain a root by accident
SAFE = re.compile(
    r"(?:скипидар|спидран|хлебать|хлебал|хлебан|потребу|потребл|употреб|требу|требл|небанальн|ребят|ребён|ребенок|"
    r"оскорб|мандарин|мандат|мандолин|манделя|кремлёбан|подъезд|съезд|объезд|выезд|"
    r"hugo|hugh|huge|huevo|huevos|hueso|sukkot|skype|therapist|rapist|cockt|shiitake|assist|classic|compass|pass|bass|mass|glass|grass)"
)

# alien scripts that look like cyrillic/latin letters
HOMOGLYPH = str.maketrans({
    "α": "а", "ο": "о", "ε": "е", "ρ": "р", "υ": "у", "ν": "в", "κ": "к", "τ": "т", "ι": "и", "χ": "х", "η": "н", "μ": "м",
    "ο": "о", "і": "и", "ї": "и", "ј": "j", "ѕ": "s", "ў": "у", "ѐ": "е", "ё": "ё", "ӏ": "l", "ɑ": "a", "ǝ": "e",
})
INVISIBLE = re.compile(
    r"[­͏؜ᅟᅠ឴឵᠋-᠎​-‏‪-‮⁠-⁯ㅤ︀-️﻿ﾠ]|[̀-ͯ]"
)


def prepare(text: str) -> str:
    text = unicodedata.normalize("NFKC", text).lower()
    text = INVISIBLE.sub("", text)
    return text.translate(HOMOGLYPH)


def _chunks(text: str):
    """Whitespace-delimited chunks, plus runs of single spaced letters glued together (х у й)."""
    parts = text.split()
    yield from parts
    i = 0
    while i < len(parts):
        j = i
        while j < len(parts) and len(parts[j]) == 1:
            j += 1
        if j - i >= 3:
            yield "".join(parts[i:j])
        i = max(j, i + 1)
    # also pairs like "ху й" / "х уй" where an obvious split sits inside a short chunk
    for a, b in zip(parts, parts[1:]):
        if len(a) + len(b) <= 5 and (len(a) <= 2 or len(b) <= 2):
            yield a + b


def _match(chunk: str) -> bool:
    return bool(_strong.search(chunk) or _eb.search(chunk) or _whole.search(chunk))


def hits(text: str) -> bool:
    for chunk in _chunks(prepare(text)):
        chunk = SAFE.sub(" ", chunk)
        if len(re.sub(r"[\W_]", "", chunk)) < 3:
            continue
        if _match(chunk):
            return True
        if "*" in chunk:  # censored with stars: бл*дь, п*зда, х*й
            for v in "аеёиоуяюйзд":
                if _match(chunk.replace("*", v)):
                    return True
    return False
