"""Regression tests for the logic fixes made in the revised project."""
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool
from app.database import Base, get_db
from app.main import app
from app.seed import seed_chapters
from app.auth import ensure_demo_user
from app.algorithm import compute_mastery_percentage
from app.models import Deck, Word, UserProgress


@pytest.fixture
def client():
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool
    )
    Base.metadata.create_all(bind=engine)
    TestingSessionLocal = sessionmaker(bind=engine)

    def override_get_db():
        session = TestingSessionLocal()
        try:
            yield session
        finally:
            session.close()

    app.dependency_overrides[get_db] = override_get_db

    db = TestingSessionLocal()
    ensure_demo_user(db)
    seed_chapters(db, user_id=1)
    deck = Deck(slug="n5-test", name="Test Deck", name_ja="テスト", jlpt_level="N5", sort_order=1)
    db.add(deck)
    db.flush()
    # Lesson 1 has words, lesson 2 is empty, lesson 3 has words
    words = [
        Word(deck_id=deck.id, lesson_number=1, kana="わたし", romaji="watashi", meaning="I; me", jlpt_level="N5", part_of_speech="pronoun"),
        Word(deck_id=deck.id, lesson_number=1, kana="あなた", romaji="anata", meaning="you", jlpt_level="N5", part_of_speech="pronoun"),
        Word(deck_id=deck.id, lesson_number=3, kana="ここ", romaji="koko", meaning="here", jlpt_level="N5", part_of_speech="pronoun"),
        Word(deck_id=deck.id, lesson_number=3, kana="そこ", romaji="soko", meaning="there", jlpt_level="N5", part_of_speech="pronoun"),
    ]
    db.add_all(words)
    db.commit()
    db.close()

    with TestClient(app) as c:
        c.testing_session = TestingSessionLocal
        yield c

    app.dependency_overrides.clear()


def _guest(client):
    res = client.post("/api/auth/guest")
    assert res.status_code == 201
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def test_mastery_percentage_scale():
    assert compute_mastery_percentage([], 4) == 0.0
    assert compute_mastery_percentage([1, 1, 1, 1], 4) == 0.0
    assert compute_mastery_percentage([5, 5], 2) == 100.0
    assert compute_mastery_percentage([3], 2) == 25.0  # unstudied word counts as 0
    assert compute_mastery_percentage([5], 0) == 0.0


def test_deck_summary_route_is_reachable(client):
    headers = _guest(client)
    res = client.get("/api/decks/summary", headers=headers)
    assert res.status_code == 200, res.text
    assert "star_distribution" in res.json()


def test_new_guest_deck_mastery_starts_at_zero(client):
    headers = _guest(client)
    deck_id = client.get("/api/decks", headers=headers).json()[0]["id"]
    client.post(f"/api/decks/{deck_id}/add-to-queue", headers=headers)
    deck = client.get(f"/api/decks/{deck_id}", headers=headers).json()
    assert deck["mastery_percentage"] == 0.0
    assert deck["words_in_review"] == 4


def test_guest_upgrade_keeps_progress(client):
    headers = _guest(client)
    deck_id = client.get("/api/decks", headers=headers).json()[0]["id"]
    client.post(f"/api/decks/{deck_id}/add-to-queue", headers=headers)
    card = client.get("/api/reviews/due", headers=headers).json()["cards"][0]
    client.post("/api/reviews/submit", json={"word_id": card["word_id"], "rating": "good"}, headers=headers)
    guest_id = client.get("/api/auth/me", headers=headers).json()["id"]

    res = client.post("/api/auth/register", json={
        "username": "kotoba_learner", "email": "learner@example.com", "password": "secret123"
    }, headers=headers)
    assert res.status_code == 201, res.text
    body = res.json()
    assert body["user"]["id"] == guest_id
    assert body["user"]["is_guest"] is False

    new_headers = {"Authorization": f"Bearer {body['access_token']}"}
    stats = client.get("/api/stats", headers=new_headers).json()
    assert stats["total_reviews_done"] == 1
    assert stats["words_in_review"] == 4

    login = client.post("/api/auth/login", json={"username_or_email": "kotoba_learner", "password": "secret123"})
    assert login.status_code == 200
    assert login.json()["user"]["id"] == guest_id


def test_register_rejects_invalid_email(client):
    res = client.post("/api/auth/register", json={
        "username": "bad_email", "email": "not-an-email", "password": "secret123"
    })
    assert res.status_code == 400


def test_stats_summary_and_today_counts(client):
    headers = _guest(client)
    summary = client.get("/api/stats/summary", headers=headers).json()
    assert summary == {"due_count": 0, "queue_size": 0, "reviewed_today": 0, "current_streak": 0, "daily_goal": 20}

    deck_id = client.get("/api/decks", headers=headers).json()[0]["id"]
    client.post(f"/api/decks/{deck_id}/add-to-queue", headers=headers)
    cards = client.get("/api/reviews/due", headers=headers).json()["cards"]
    client.post("/api/reviews/submit", json={"word_id": cards[0]["word_id"], "selected_option": cards[0]["meaning"]}, headers=headers)
    client.post("/api/reviews/submit", json={"word_id": cards[1]["word_id"], "selected_option": "wrong answer"}, headers=headers)

    summary = client.get("/api/stats/summary", headers=headers).json()
    assert summary["queue_size"] == 4
    assert summary["reviewed_today"] == 2
    assert summary["current_streak"] == 1
    assert summary["due_count"] == 2  # two answered cards are scheduled ahead

    stats = client.get("/api/stats", headers=headers).json()
    assert stats["reviewed_today"] == 2
    assert stats["overall_accuracy"] == 50.0
    assert stats["star_distribution"]["1"] + stats["star_distribution"]["2"] == 4
    assert stats["due_forecast"][0]["due_count"] == 2  # unanswered cards count toward today


def test_empty_lesson_does_not_block_progression(client):
    headers = _guest(client)
    chapters = {c["lesson_number"]: c for c in client.get("/api/chapters", headers=headers).json()}
    assert chapters[1]["is_unlocked"] is True
    assert chapters[3]["is_unlocked"] is False
    assert chapters[3]["prerequisite_lesson"] == 1

    # Lesson 3 is locked until lesson 1 is mastered
    assert client.get("/api/chapters/3/words", headers=headers).status_code == 403

    # Master lesson 1 directly in the DB
    user_id = client.get("/api/auth/me", headers=headers).json()["id"]
    db = client.testing_session()
    for w in db.query(Word).filter(Word.lesson_number == 1).all():
        db.add(UserProgress(user_id=user_id, word_id=w.id, is_in_review=True, star_rating=4, repetitions=3, interval_days=20))
    db.commit()
    db.close()

    chapters = {c["lesson_number"]: c for c in client.get("/api/chapters", headers=headers).json()}
    assert chapters[1]["mastery_percentage"] == 75.0
    assert chapters[2]["is_unlocked"] is True   # empty lesson
    assert chapters[3]["is_unlocked"] is True   # unlocked through the empty lesson
    assert chapters[4]["is_unlocked"] is False  # lesson 3 not mastered yet
    assert client.get("/api/chapters/3/words", headers=headers).status_code == 200

    added = client.post("/api/chapters/3/add-all-to-review", headers=headers).json()
    assert added["added_count"] == 2
    again = client.post("/api/chapters/3/add-all-to-review", headers=headers).json()
    assert again["added_count"] == 0


def test_settings_furigana_never_maps_to_off(client):
    headers = _guest(client)
    res = client.put("/api/settings", json={"furigana_mode": "never"}, headers=headers)
    assert res.status_code == 200
    assert res.json()["furigana_mode"] == "off"
    assert client.put("/api/settings", json={"furigana_mode": "sometimes"}, headers=headers).status_code == 400


def test_import_skips_unknown_words(client):
    headers = _guest(client)
    word_id = client.get("/api/words", headers=headers).json()[0]["id"]
    res = client.post("/api/settings/import", json={
        "progress": [
            {"word_id": word_id, "is_in_review": True, "star_rating": 3, "interval_days": 7,
             "next_review_due": "2030-01-01T00:00:00"},
            {"word_id": 999999, "star_rating": 5},
            "garbage"
        ]
    }, headers=headers)
    assert res.status_code == 200, res.text
    assert "1 words" in res.json()["message"]
    assert "2 entries skipped" in res.json()["message"]

    word = client.get(f"/api/words/{word_id}", headers=headers).json()
    assert word["stars"] == 3
    assert word["is_in_review"] is True


def test_ai_explain_accepts_kana_only_word(client):
    res = client.post("/api/ai/explain", json={"word": "わたし", "kana": "わたし", "meaning": "I; me"})
    assert res.status_code == 200
    data = res.json()
    assert data["japanese_sentence"]
    assert data["english_translation"]
