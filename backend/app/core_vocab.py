"""
Kotoba Core 1000: a daily-life vocabulary course.

The word lists live in app/data/core_vocab/*.txt (one themed deck per @deck block).
This module parses them, generates Hepburn romaji from the kana, and seeds the
database idempotently. Every course word gets a `core_rank` that defines the order
in which the daily "Learn new words" flow introduces them: all N5 words first, then
N4, interleaving the themed decks so each day's batch mixes topics.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, List, Optional, Tuple

from sqlalchemy.orm import Session

from app.models import Deck, Word

CORE_DIR = Path(__file__).resolve().parent / "data" / "core_vocab"
CORE_DECK_PREFIX = "core-"
CORE_BOOK_TITLE = "Kotoba Core 1000"
CORE_LESSON_NUMBER = 0  # not part of the Minna no Nihongo lesson track


# ==================== ROMAJI (Hepburn) ====================

_KANA_BASE = {
    "あ": "a", "い": "i", "う": "u", "え": "e", "お": "o",
    "か": "ka", "き": "ki", "く": "ku", "け": "ke", "こ": "ko",
    "が": "ga", "ぎ": "gi", "ぐ": "gu", "げ": "ge", "ご": "go",
    "さ": "sa", "し": "shi", "す": "su", "せ": "se", "そ": "so",
    "ざ": "za", "じ": "ji", "ず": "zu", "ぜ": "ze", "ぞ": "zo",
    "た": "ta", "ち": "chi", "つ": "tsu", "て": "te", "と": "to",
    "だ": "da", "ぢ": "ji", "づ": "zu", "で": "de", "ど": "do",
    "な": "na", "に": "ni", "ぬ": "nu", "ね": "ne", "の": "no",
    "は": "ha", "ひ": "hi", "ふ": "fu", "へ": "he", "ほ": "ho",
    "ば": "ba", "び": "bi", "ぶ": "bu", "べ": "be", "ぼ": "bo",
    "ぱ": "pa", "ぴ": "pi", "ぷ": "pu", "ぺ": "pe", "ぽ": "po",
    "ま": "ma", "み": "mi", "む": "mu", "め": "me", "も": "mo",
    "や": "ya", "ゆ": "yu", "よ": "yo",
    "ら": "ra", "り": "ri", "る": "ru", "れ": "re", "ろ": "ro",
    "わ": "wa", "ゐ": "i", "ゑ": "e", "を": "o", "ん": "n",
    "ゔ": "vu",
    "ぁ": "a", "ぃ": "i", "ぅ": "u", "ぇ": "e", "ぉ": "o",
    "ゃ": "ya", "ゅ": "yu", "ょ": "yo", "ゎ": "wa",
}

_DIGRAPHS = {
    "きゃ": "kya", "きゅ": "kyu", "きょ": "kyo",
    "ぎゃ": "gya", "ぎゅ": "gyu", "ぎょ": "gyo",
    "しゃ": "sha", "しゅ": "shu", "しょ": "sho", "しぇ": "she",
    "じゃ": "ja", "じゅ": "ju", "じょ": "jo", "じぇ": "je",
    "ちゃ": "cha", "ちゅ": "chu", "ちょ": "cho", "ちぇ": "che",
    "にゃ": "nya", "にゅ": "nyu", "にょ": "nyo",
    "ひゃ": "hya", "ひゅ": "hyu", "ひょ": "hyo",
    "びゃ": "bya", "びゅ": "byu", "びょ": "byo",
    "ぴゃ": "pya", "ぴゅ": "pyu", "ぴょ": "pyo",
    "みゃ": "mya", "みゅ": "myu", "みょ": "myo",
    "りゃ": "rya", "りゅ": "ryu", "りょ": "ryo",
    "ふぁ": "fa", "ふぃ": "fi", "ふぇ": "fe", "ふぉ": "fo",
    "てぃ": "ti", "でぃ": "di", "とぅ": "tu", "どぅ": "du",
    "うぃ": "wi", "うぇ": "we", "うぉ": "wo",
    "ゔぁ": "va", "ゔぃ": "vi", "ゔぇ": "ve", "ゔぉ": "vo",
}

_PASSTHROUGH = {"～": "~", "〜": "~", "・": " ", "　": " ", "、": ", ", "。": ".", "？": "?", "！": "!"}


def _to_hiragana(text: str) -> str:
    out = []
    for ch in text:
        code = ord(ch)
        if 0x30A1 <= code <= 0x30F6:  # katakana -> hiragana
            out.append(chr(code - 0x60))
        else:
            out.append(ch)
    return "".join(out)


# Set phrases where は/へ are particles and are pronounced "wa"/"e".
_PHRASE_OVERRIDES = {
    "こんにちは": "konnichiwa",
    "こんばんは": "konbanwa",
    "では": "dewa",
    "～とおもう": "~to omou",
}


def kana_to_romaji(kana: str) -> str:
    """Converts hiragana/katakana to Hepburn-style romaji (long vowels written out: kyou, koohii)."""
    if kana in _PHRASE_OVERRIDES:
        return _PHRASE_OVERRIDES[kana]
    text = _to_hiragana(kana)
    result: List[str] = []
    i = 0
    double_next = False
    while i < len(text):
        ch = text[i]
        pair = text[i:i + 2]

        if ch == "っ":
            double_next = True
            i += 1
            continue
        if ch == "ー":
            prev_vowel = next((c for c in reversed("".join(result)) if c in "aeiou"), "")
            result.append(prev_vowel)
            i += 1
            continue

        if pair in _DIGRAPHS:
            syl = _DIGRAPHS[pair]
            i += 2
        elif ch in _KANA_BASE:
            syl = _KANA_BASE[ch]
            i += 1
        else:
            syl = _PASSTHROUGH.get(ch, ch)
            i += 1

        if ch == "ん":
            nxt = text[i] if i < len(text) else ""
            if nxt and (nxt in "あいうえおやゆよ"):
                syl = "n'"

        if double_next:
            if syl.startswith("ch"):
                syl = "t" + syl
            elif syl and syl[0].isalpha() and syl[0] not in "aeiou":
                syl = syl[0] + syl
            double_next = False

        result.append(syl)

    return "".join(result)


# ==================== PARSER ====================

@dataclass
class CoreWord:
    kanji: Optional[str]
    kana: str
    meaning: str
    pos: str
    level: str
    example_ja: Optional[str]
    example_en: Optional[str]

    @property
    def romaji(self) -> str:
        return kana_to_romaji(self.kana)


@dataclass
class CoreDeck:
    slug: str
    name: str
    name_ja: str
    icon: str
    level: str
    description: str
    sort_order: int
    words: List[CoreWord] = field(default_factory=list)


def load_core_decks(directory: Path = CORE_DIR) -> List[CoreDeck]:
    decks: List[CoreDeck] = []
    current: Optional[CoreDeck] = None
    for path in sorted(directory.glob("*.txt")):
        for line_no, raw in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
            line = raw.strip()
            if not line or line.startswith("#"):
                continue
            if line.startswith("@deck"):
                parts = [p.strip() for p in line[len("@deck"):].split("|")]
                if len(parts) != 6:
                    raise ValueError(f"{path.name}:{line_no}: @deck needs 6 fields, got {len(parts)}")
                slug, name, name_ja, icon, level, desc = parts
                current = CoreDeck(slug, name, name_ja, icon, level, desc, sort_order=100 + len(decks))
                decks.append(current)
                continue
            if current is None:
                raise ValueError(f"{path.name}:{line_no}: word before any @deck")
            body = line[1:] if line.startswith("|") else line
            fields = [f.strip() for f in body.split("|")]
            if len(fields) != 7:
                raise ValueError(f"{path.name}:{line_no}: expected 7 fields, got {len(fields)}")
            kanji, kana, meaning, pos, level, ex_ja, ex_en = fields
            if not kana or not meaning:
                raise ValueError(f"{path.name}:{line_no}: kana and meaning are required")
            current.words.append(CoreWord(
                kanji=kanji or None, kana=kana, meaning=meaning, pos=pos or "noun",
                level=level or current.level, example_ja=ex_ja or None, example_en=ex_en or None
            ))
    return decks


def _same_word(kanji_a: Optional[str], kana_a: str, meaning_a: str,
               kanji_b: Optional[str], kana_b: str, meaning_b: str) -> bool:
    """Two entries are the same word if the reading matches and the spelling (or meaning) agrees."""
    if kana_a != kana_b:
        return False
    if kanji_a and kanji_b and kanji_a != kana_a and kanji_b != kana_b:
        return kanji_a == kanji_b
    first = lambda m: re.split(r"[;,(]", m.lower())[0].strip()
    return (not kanji_a or not kanji_b or kanji_a == kanji_b or first(meaning_a) == first(meaning_b))


def unique_course(decks: List[CoreDeck]) -> List[Tuple[CoreDeck, CoreWord]]:
    """Removes duplicates across decks (first occurrence wins), keeping deck order."""
    seen: Dict[str, List[CoreWord]] = {}
    out: List[Tuple[CoreDeck, CoreWord]] = []
    for deck in decks:
        for w in deck.words:
            bucket = seen.setdefault(w.kana, [])
            if any(_same_word(o.kanji, o.kana, o.meaning, w.kanji, w.kana, w.meaning) for o in bucket):
                continue
            bucket.append(w)
            out.append((deck, w))
    return out


def course_order(entries: List[Tuple[CoreDeck, CoreWord]]) -> List[Tuple[CoreDeck, CoreWord]]:
    """N5 before N4; within a level, round-robin across decks so each day mixes topics."""
    ordered: List[Tuple[CoreDeck, CoreWord]] = []
    for level in ("N5", "N4"):
        per_deck: Dict[str, List[Tuple[CoreDeck, CoreWord]]] = {}
        deck_order: List[str] = []
        for deck, w in entries:
            if w.level != level:
                continue
            if deck.slug not in per_deck:
                per_deck[deck.slug] = []
                deck_order.append(deck.slug)
            per_deck[deck.slug].append((deck, w))
        idx = 0
        while any(per_deck.values()):
            for slug in deck_order:
                if idx < len(per_deck[slug]):
                    ordered.append(per_deck[slug][idx])
            idx += 1
            if all(idx >= len(v) for v in per_deck.values()):
                break
    leftovers = [e for e in entries if e[1].level not in ("N5", "N4")]
    return ordered + leftovers


# ==================== SEEDER ====================

def seed_core_vocab(db: Session) -> Dict[str, int]:
    """Creates the Core decks and words (idempotent). Returns counts for logging."""
    decks = load_core_decks()
    entries = course_order(unique_course(decks))

    # Deck rows
    deck_ids: Dict[str, int] = {}
    for d in decks:
        row = db.query(Deck).filter_by(slug=d.slug).first()
        if not row:
            row = Deck(slug=d.slug)
            db.add(row)
        row.name, row.name_ja, row.icon = d.name, d.name_ja, d.icon
        row.description, row.jlpt_level, row.sort_order = d.description, d.level, d.sort_order
        db.flush()
        deck_ids[d.slug] = row.id

    # Index existing words by kana for duplicate detection
    existing: Dict[str, List[Word]] = {}
    for w in db.query(Word).all():
        existing.setdefault(w.kana, []).append(w)

    created = linked = 0
    for rank, (deck, cw) in enumerate(entries, start=1):
        match = next(
            (w for w in existing.get(cw.kana, [])
             if _same_word(w.kanji, w.kana, w.meaning, cw.kanji, cw.kana, cw.meaning)),
            None
        )
        if match:
            match.core_rank = rank
            if match.deck_id is None:
                match.deck_id = deck_ids[deck.slug]
            if not match.example_ja and cw.example_ja:
                match.example_ja, match.example_en = cw.example_ja, cw.example_en
            linked += 1
            continue

        word = Word(
            deck_id=deck_ids[deck.slug],
            lesson_number=CORE_LESSON_NUMBER,
            book_title=CORE_BOOK_TITLE,
            kanji=cw.kanji,
            kana=cw.kana,
            romaji=cw.romaji,
            meaning=cw.meaning,
            jlpt_level=cw.level,
            part_of_speech=cw.pos,
            example_ja=cw.example_ja,
            example_en=cw.example_en,
            core_rank=rank,
        )
        db.add(word)
        existing.setdefault(cw.kana, []).append(word)
        created += 1

    db.commit()
    return {"decks": len(decks), "course_words": len(entries), "created": created, "linked_existing": linked}
