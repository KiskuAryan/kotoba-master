"""Tests for the Kotoba Core 1000 daily-life course and the daily study endpoints."""
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.auth import ensure_demo_user
from app.core_vocab import course_order, kana_to_romaji, load_core_decks, seed_core_vocab, unique_course
from app.database import Base, get_db
from app.main import app
from app.models import Deck, Word
from app.seed import seed_chapters


@pytest.mark.parametrize("kana,expected", [
    ("きっぷ", "kippu"),
    ("がっこう", "gakkou"),
    ("コーヒー", "koohii"),
    ("ちょっと", "chotto"),
    ("まっちゃ", "matcha"),
    ("ぎゅうにゅう", "gyuunyuu"),
    ("きんえん", "kin'en"),
    ("パーティー", "paatii"),
    ("こんにちは", "konnichiwa"),
    ("～ほん", "~hon"),
])
def test_kana_to_romaji(kana, expected):
    assert kana_to_romaji(kana) == expected


def test_course_data_is_complete_and_well_formed():
    decks = load_core_decks()
    course = unique_course(decks)
    assert len(decks) == 20
    assert len(course) >= 1000
    assert len({d.slug for d in decks}) == len(decks)
    for deck, w in course:
        assert deck.slug.startswith("core-")
        assert w.level in ("N5", "N4")
        assert w.example_ja and w.example_en, f"{w.kana} is missing an example sentence"


def test_course_order_puts_n5_first_and_mixes_decks():
    ordered = course_order(unique_course(load_core_decks()))
    levels = [w.level for _, w in ordered]
    first_n4 = levels.index("N4")
    assert all(lv == "N5" for lv in levels[:first_n4])
    assert all(lv == "N4" for lv in levels[first_n4:])
    first_ten_decks = {deck.slug for deck, _ in ordered[:10]}
    assert len(first_ten_decks) == 10


@pytest.fixture
def session_factory():
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(bind=engine)
    return sessionmaker(bind=engine)


def test_seed_is_idempotent_and_links_existing_words(session_factory):
    db = session_factory()
    deck = Deck(slug="n5-old", name="Old", name_ja="古", jlpt_level="N5")
    db.add(deck)
    db.flush()
    existing = Word(deck_id=deck.id, lesson_number=1, kanji="私", kana="わたし", romaji="watashi",
                    meaning="I", jlpt_level="N5", part_of_speech="pronoun")
    db.add(existing)
    db.commit()

    first = seed_core_vocab(db)
    assert first["linked_existing"] == 1
    total_after_first = db.query(Word).count()
    second = seed_core_vocab(db)
    assert second["created"] == 0
    assert db.query(Word).count() == total_after_first

    db.refresh(existing)
    assert existing.core_rank is not None
    assert existing.lesson_number == 1  # Minna lesson data untouched
    new_word = db.query(Word).filter(Word.core_rank.isnot(None), Word.id != existing.id).first()
    assert new_word.lesson_number == 0
    db.close()


@pytest.fixture
def client(session_factory):
    def override_get_db():
        session = session_factory()
        try:
            yield session
        finally:
            session.close()

    app.dependency_overrides[get_db] = override_get_db
    db = session_factory()
    ensure_demo_user(db)
    seed_chapters(db, user_id=1)
    seed_core_vocab(db)
    db.close()
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


def _guest_headers(client):
    token = client.post("/api/auth/guest").json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_daily_plan_and_learning_flow(client):
    h = _guest_headers(client)
    client.put("/api/settings", json={"daily_new_words": 5}, headers=h)

    plan = client.get("/api/study/today", headers=h).json()
    assert plan["new_limit"] == 5
    assert plan["new_today"] == 0
    assert plan["core_total"] >= 1000
    assert len(plan["next_words"]) == 5
    assert plan["next_words"][0]["core_rank"] == 1

    ids = [w["id"] for w in plan["next_words"]]
    res = client.post("/api/study/add-new", json={"word_ids": ids}, headers=h)
    assert res.status_code == 200
    assert res.json()["added_count"] == 5

    plan = client.get("/api/study/today", headers=h).json()
    assert plan["new_today"] == 5
    assert plan["new_remaining_today"] == 0
    assert plan["core_introduced"] == 5
    assert plan["due_count"] == 5
    # Quota met: the next batch is still offered as optional extra practice, without repeats
    assert len(plan["next_words"]) == 5
    assert not set(ids) & {w["id"] for w in plan["next_words"]}

    again = client.post("/api/study/add-new", json={"word_ids": ids}, headers=h).json()
    assert again["added_count"] == 0

    summary = client.get("/api/stats/summary", headers=h).json()
    assert summary["due_count"] == 5


def test_add_new_rejects_non_course_words(client, session_factory):
    db = session_factory()
    w = Word(lesson_number=1, kana="テスト", romaji="tesuto", meaning="test", jlpt_level="N5", part_of_speech="noun")
    db.add(w)
    db.commit()
    wid = w.id
    db.close()
    h = _guest_headers(client)
    res = client.post("/api/study/add-new", json={"word_ids": [wid]}, headers=h)
    assert res.status_code == 400


def test_core_words_do_not_appear_in_minna_lessons(client):
    h = _guest_headers(client)
    chapters = client.get("/api/chapters", headers=h).json()
    assert all(c["lesson_number"] >= 1 for c in chapters)
    assert sum(c["total_words"] for c in chapters) == 0  # only core words were seeded here


def test_core_decks_listed_in_library(client):
    h = _guest_headers(client)
    decks = client.get("/api/decks", headers=h).json()
    core = [d for d in decks if d["slug"].startswith("core-")]
    assert len(core) == 20
    assert sum(d["total_words"] for d in core) >= 1000
