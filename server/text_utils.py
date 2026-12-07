import re
import unicodedata

from .antimat import hits as fuzzy_hits

CENSORED = "[цензура Деда Мороза]"

LEET = str.maketrans({
    "a": "а", "e": "е", "o": "о", "p": "р", "c": "с", "x": "х", "y": "у", "k": "к", "m": "м", "t": "т",
    "h": "н", "b": "в", "u": "и", "i": "и", "w": "ш", "r": "г", "n": "н", "d": "д", "l": "л", "s": "с",
    "z": "з", "g": "г", "f": "ф", "v": "в", "q": "к", "j": "й",
    "3": "з", "0": "о", "4": "ч", "6": "б", "@": "а", "$": "с", "1": "и", "9": "д",
})

# russian mat (supplied by the game owner)
RU_MAT = re.compile(
    r"(?iu)(?<![а-яё])(?:(?:(?:у|[нз]а|(?:хитро|не)?вз?[ыьъ]|с[ьъ]|(?:и|ра)[зс]ъ?|(?:о[тб]|п[оа]д)[ьъ]?|(?:\S(?=[а-яё]))+?[оаеи-])-?)?(?:[её](?:б(?!о[рй]|рач)|п[уа](?:ц|тс))|и[пб][ае][тцд][ьъ]).*?|(?:(?:н[иеа]|(?:ра|и)[зс]|[зд]?[ао](?:т|дн[оа])?|с(?:м[еи])?|а[пб]ч|в[ъы]?|пр[еи])-?)?ху(?:[яйиеёю]|л+и(?!ган)).*?|бл(?:[эя]|еа?)(?:[дт][ьъ]?)?|\S*?(?:п(?:[иеё]зд|ид[аое]?р|ед(?:р(?!о)|[аое]р|ик)|охую)|бля(?:[дбц]|тс)|[ое]ху[яйиеё]|хуйн).*?|(?:о[тб]?|про|на|вы)?м(?:анд(?:[ауеыи](?:л(?:и[сзщ])?[ауеиы])?|ой|[ао]в.*?|юк(?:ов|[ауи])?|е[нт]ь|ища)|уд(?:[яаиое].+?|е?н(?:[ьюия]|ей))|[ао]л[ао]ф[ьъ](?:[яиюе]|[еёо]й))|елд[ауые].*?|ля[тд]ь|(?:[нз]а|по)х)(?![а-яё])"
)

# english obscenities plus russian ones typed in translit
LATIN = re.compile(
    r"(fuck|fuk|fck|phuck|shit|sh1t|bitch|biatch|cunt|cock(?!tail|roach|pit|atoo)|dick(?!ens)|pussy|whore|slut|bastard"
    r"|asshole|arsehole|motherf|wank|twat|nigg|faggot|retard|dildo|porn"
    r"|huy|hui|xuy|xui|hyi|pizd|pezd|pidor|pidar|pidr|blyad|blyat|bliat|ebat|eban|ebal|yeban|suka|sucka|zaleb|gandon|mudak|zalup|shluh|eblan)"
)

# extra words the owner list lacks
RU_EXTRA = re.compile(
    r"(?iu)(?<![а-яё])(?:сук(?:а|и|у|е|ой|ам|ами|ах)|сучк[а-яё]*|гандон[а-яё]*|шлюх[а-яё]*|жоп(?:а|ы|у|е|ой|ами|ах)|долбо[её]б[а-яё]*|мразь|мрази)(?![а-яё])"
)

# innocent words the mat regex would otherwise flag
RU_SAFE = re.compile(r"(?<![а-яё])(?:скипидар|спидран)[а-яё]*")

# harmless english words that read like russian mat after transliteration
LAT_SAFE = re.compile(r"(?<![a-z])(?:hue|hues|hugo|hugh|huge|debate[sd]?|debating|debater|rebate[sd]?|hui min)(?![a-z])")

ALLOWED_NAME = re.compile(r"^[A-Za-zА-Яа-яЁё0-9 _.\-]+$")
ALLOWED_TEXT = re.compile(r"^[A-Za-zА-Яа-яЁё0-9 .,!?:;'\"«»()%+№&/\-–—]+$")

def norm(s: str) -> str:
    s = s.lower().replace("ё", "е")
    return re.sub(r"[\W_]+", "", s)


def lev(a: str, b: str) -> int:
    if a == b:
        return 0
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]


def too_close(lie: str, truth: str) -> bool:
    a, b = norm(lie), norm(truth)
    if not a:
        return False
    if a == b:
        return True
    limit = min(2, len(b) // 3)
    return limit > 0 and lev(a, b) <= limit


# latin look-alikes typed instead of cyrillic letters: xуй, 3ае6ал
# (latin letter -> cyrillic letter that looks like it or is read the same)
# phonetic transliteration: huy, pizdec
TRANSLIT = str.maketrans({
    "a": "а", "b": "б", "v": "в", "g": "г", "d": "д", "e": "е", "z": "з", "i": "и", "j": "й", "k": "к", "l": "л",
    "m": "м", "n": "н", "o": "о", "p": "п", "r": "р", "s": "с", "t": "т", "u": "у", "f": "ф", "h": "х", "c": "ц",
    "x": "х", "y": "й", "w": "в", "q": "к",
    "3": "з", "0": "о", "4": "ч", "6": "б", "1": "и", "@": "а", "$": "с",
})
TRANSLIT_Y_U = {**TRANSLIT, ord("y"): "у"}
TRANSLIT_Y_I = {**TRANSLIT, ord("y"): "ы"}
TRANSLIT_DIGRAPHS = (("shch", "щ"), ("sch", "щ"), ("zh", "ж"), ("kh", "х"), ("ch", "ч"), ("sh", "ш"), ("ts", "ц"),
                     ("ya", "я"), ("yu", "ю"), ("yo", "ё"), ("ye", "е"), ("ju", "ю"), ("ja", "я"))
# cyrillic letters typed instead of latin ones: fуck, shіt, fuсk
CYR_TO_LAT = str.maketrans({
    "а": "a", "в": "b", "е": "e", "ё": "e", "к": "k", "м": "m", "н": "h", "о": "o", "р": "p", "с": "c", "т": "t",
    "у": "y", "х": "x", "і": "i", "ј": "j", "ѕ": "s", "ь": "b", "и": "u", "з": "3", "ч": "4", "б": "6", "г": "r",
    "д": "d", "л": "l", "п": "n", "ф": "f", "ш": "w", "я": "r",
})
# invisible characters and combining marks used to break words apart
INVISIBLE = re.compile(r"[\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0]|[\u0300-\u036f]")
# punctuation stuck between letters of one word: х.у.й, х-у-й, х_у*й
INNER_PUNCT = re.compile(r"(?<=[a-zа-яё0-9@$])(?:[^\w\s@$]|_)+(?=[a-zа-яё0-9@$])")


def _squash(raw: str) -> str:
    """Remove punctuation/whitespace between single letters (х . у - й -> хуй) and inside words."""
    # runs of single letters separated by anything: "х у й", "х..у....-й", "x.y.u"
    def join_singles(m: re.Match) -> str:
        return re.sub(r"[\W_]+", "", m.group(0))

    out = re.sub(r"(?<![a-zа-яё0-9@$])[a-zа-яё0-9@$](?:[\W_]+[a-zа-яё0-9@$](?![a-zа-яё0-9@$])){2,}", join_singles, raw)
    return out


def _translit_ru(word: str, table) -> str:
    for lat, cyr in TRANSLIT_DIGRAPHS:
        word = word.replace(lat, cyr)
    return word.translate(table)


def _latin_words_to_ru(raw: str, variant: int) -> str:
    """Turn latin letters inside mixed-script words into the cyrillic they imitate (заlupа -> залупа).
    Purely latin words are left to the dedicated latin rules: transliterating every english word
    would flag "spider" or "oliebollen"."""
    def conv(m: re.Match) -> str:
        w = m.group(0)
        if variant == 0:  # look-alike letters
            return w.translate(LEET)
        return _translit_ru(w, TRANSLIT_Y_U if variant == 1 else TRANSLIT_Y_I if variant == 2 else TRANSLIT)

    def token(t: re.Match) -> str:
        tok = t.group(0)
        if not re.search(r"[а-яё]", tok):
            return tok
        return re.sub(r"[a-z0-9@$]+", conv, tok)

    return re.sub(r"\S+", token, raw)


def _ru_forms(raw: str):
    raw = INVISIBLE.sub("", raw)
    raw = RU_SAFE.sub(" ", raw)
    bases = {raw, INNER_PUNCT.sub("", raw), _squash(raw)}
    if "*" in raw:  # censored with an asterisk: х*й, пи*дец
        bases |= {raw.replace("*", c) for c in "уйиезд"}
    for base in bases:
        yield base
        collapsed = re.sub(r"([а-яёa-z])\1{2,}", r"\1", base)
        yield collapsed
        # look-alike latin letters / digits inside cyrillic words (xуй, 3ае6ал)
        yield re.sub(r"\S+", lambda m: m.group(0).translate(LEET) if re.search(r"[а-яё]", m.group(0)) else m.group(0), collapsed)
        # purely latin words that read as russian mat: xyu, hui, pizdec, ebat
        for variant in range(4):
            yield _latin_words_to_ru(collapsed, variant)


def _latin_forms(raw: str):
    """Forms for the english/translit blacklist; also undoes cyrillic look-alikes in latin words (fуck)."""
    raw = INVISIBLE.sub("", raw)
    for base in {raw, INNER_PUNCT.sub("", raw), _squash(raw)}:
        base = base.replace("0", "o").replace("1", "i").replace("@", "a").replace("$", "s").replace("3", "e").replace("4", "a").replace("5", "s").replace("7", "t")
        yield base
        yield re.sub(r"(.)\1{2,}", r"\1", base)
        # words that mix scripts: map the cyrillic letters back to latin
        yield re.sub(r"\S+", lambda m: m.group(0).translate(CYR_TO_LAT) if re.search(r"[a-z]", m.group(0)) else m.group(0), base)


def is_profane(text: str) -> bool:
    if fuzzy_hits(text):
        return True
    text = LAT_SAFE.sub(" ", text.lower())
    raw = unicodedata.normalize("NFKC", text).lower().replace("ў", "у").replace("ѐ", "е")
    for base in _latin_forms(raw):
        if any(LATIN.search(w) for w in re.findall(r"[a-z]+", base)):
            return True
        if LATIN.search(re.sub(r"[^a-z]", "", base)):
            return True
    return any(RU_MAT.search(f) or RU_EXTRA.search(f) for f in _ru_forms(raw))


def check_text(text: str, kind: str, profanity: bool = True) -> str | None:
    """None if the text is acceptable, otherwise an error message for the player."""
    if kind == "name":
        if not ALLOWED_NAME.match(text):
            return "В нике можно только русские или английские буквы, цифры, пробел, точку, дефис"
    elif not ALLOWED_TEXT.match(text):
        return "Можно только русские или английские буквы, цифры и знаки препинания"
    if profanity and is_profane(text):
        return "Без мата, пожалуйста. Придумай по-другому" if kind != "name" else "Ник с матом не пройдёт. Выбери другой"
    return None


def censor(text: str) -> tuple[str, bool]:
    if is_profane(text):
        return CENSORED, True
    return text, False
