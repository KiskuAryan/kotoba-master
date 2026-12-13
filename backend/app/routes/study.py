"""
Daily study plan for the Kotoba Core 1000 course.

GET  /study/today    -> today's plan: new-word quota, reviews due, course progress, next words to learn
POST /study/add-new  -> moves the learned words into the spaced-repetition review queue
"""
from datetime import datetime, timezone
from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.auth import get_current_user_optional
from app.database import get_db
from app.models import Deck, ReviewLog, User, UserProgress, UserSettings, Word
from app.routes.stats import _due_filter
from app.schemas import StudyAddNewIn, StudyAddNewOut, StudyTodayOut, StudyWordOut

router = APIRouter(prefix="/study", tags=["Daily Study"])


def _start_of_today(now: datetime) -> datetime:
    return datetime(now.year, now.month, now.day, tzinfo=timezone.utc)


def _new_limit(db: Session, user_id: int) -> int:
    st = db.query(UserSettings).filter_by(user_id=user_id).first()
    return st.daily_new_words if st and st.daily_new_words is not None else 10


def _introduced_ids_query(db: Session, user_id: int):
    return db.query(UserProgress.word_id).filter(
        UserProgress.user_id == user_id,
        UserProgress.is_in_review == True  # noqa: E712
    )


def _next_core_words(db: Session, user_id: int, limit: int) -> List[Word]:
    if limit <= 0:
        return []
    return (
        db.query(Word)
        .filter(Word.core_rank.isnot(None), ~Word.id.in_(_introduced_ids_query(db, user_id)))
        .order_by(Word.core_rank)
        .limit(limit)
        .all()
    )


def _word_out(w: Word) -> StudyWordOut:
    return StudyWordOut(
        id=w.id, kanji=w.kanji, kana=w.kana, romaji=w.romaji, meaning=w.meaning,
        part_of_speech=w.part_of_speech, jlpt_level=w.jlpt_level,
        example_ja=w.example_ja, example_en=w.example_en, core_rank=w.core_rank,
        deck_name=w.deck.name if w.deck else None, deck_icon=w.deck.icon if w.deck else None,
    )


@router.get("/today", response_model=StudyTodayOut)
def get_today_plan(
    user: User = Depends(get_current_user_optional),
    db: Session = Depends(get_db)
):
    now = datetime.now(timezone.utc)
    start = _start_of_today(now)
    new_limit = _new_limit(db, user.id)

    core_progress = (
        db.query(UserProgress)
        .join(Word, Word.id == UserProgress.word_id)
        .filter(UserProgress.user_id == user.id, Word.core_rank.isnot(None))
    )
    in_review = core_progress.filter(UserProgress.is_in_review == True)  # noqa: E712
    new_today = in_review.filter(UserProgress.learned_at >= start).count()
    core_introduced = in_review.count()
    core_mastered = in_review.filter(UserProgress.star_rating >= 4).count()
    core_total = db.query(func.count(Word.id)).filter(Word.core_rank.isnot(None)).scalar() or 0

    due_count = db.query(UserProgress).filter(
        UserProgress.user_id == user.id,
        UserProgress.is_in_review == True,  # noqa: E712
        _due_filter(now)
    ).count()
    reviewed_today = db.query(func.count(ReviewLog.id)).filter(
        ReviewLog.user_id == user.id, ReviewLog.reviewed_at >= start
    ).scalar() or 0
    st = db.query(UserSettings).filter_by(user_id=user.id).first()

    remaining = max(0, new_limit - new_today)
    # Once today's quota is met, still preview a batch so the learner can choose to keep going.
    batch = remaining if remaining > 0 else new_limit
    next_words = _next_core_words(db, user.id, batch)

    return StudyTodayOut(
        new_limit=new_limit,
        new_today=new_today,
        new_remaining_today=remaining,
        due_count=due_count,
        reviewed_today=reviewed_today,
        daily_goal=st.daily_goal if st else 20,
        core_total=core_total,
        core_introduced=core_introduced,
        core_mastered=core_mastered,
        next_words=[_word_out(w) for w in next_words],
    )


@router.post("/add-new", response_model=StudyAddNewOut)
def add_new_words(
    payload: StudyAddNewIn,
    user: User = Depends(get_current_user_optional),
    db: Session = Depends(get_db)
):
    """Adds learned Core words to the review queue (due immediately, so they are practised today)."""
    if payload.word_ids:
        words = db.query(Word).filter(Word.id.in_(payload.word_ids), Word.core_rank.isnot(None)).all()
        if len(words) != len(set(payload.word_ids)):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST,
                                detail="Some word ids are not part of the Core 1000 course.")
    else:
        count = payload.count or _new_limit(db, user.id) or 10
        words = _next_core_words(db, user.id, count)

    now = datetime.now(timezone.utc)
    added: List[int] = []
    for w in words:
        up = db.query(UserProgress).filter_by(user_id=user.id, word_id=w.id).first()
        if not up:
            db.add(UserProgress(user_id=user.id, word_id=w.id, star_rating=1, is_in_review=True,
                                learned_at=now, next_review_due=now))
            added.append(w.id)
        elif not up.is_in_review:
            up.is_in_review = True
            up.learned_at = now
            up.next_review_due = up.next_review_due or now
            added.append(w.id)
    db.commit()

    msg = (f"Added {len(added)} new word{'s' if len(added) != 1 else ''} to your review queue."
           if added else "These words are already in your review queue.")
    return StudyAddNewOut(added_count=len(added), word_ids=added, message=msg)
