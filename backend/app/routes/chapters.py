from typing import List, Optional, Dict
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from sqlalchemy import func
from app.database import get_db
from app.models import Word, UserProgress, ChapterProgress, User
from app.auth import get_current_user_optional
from app.schemas import ChapterOut, WordOut, ProgressOut, ToggleReviewRequest, ToggleReviewResponse
from app.routes.auth import init_user_chapters
from app.algorithm import compute_mastery_percentage

router = APIRouter(prefix="/chapters", tags=["Chapters & Lessons"])

MASTERY_THRESHOLD_PERCENT = 50.0  # Previous lesson must average ~3★ (Solidifying) to unlock the next


def calculate_chapter_mastery(db: Session, lesson_number: int, user_id: int = 1) -> float:
    """
    Chapter mastery for one user: each word counts 0% at 1★ (or never studied)
    up to 100% at 5★, averaged over every word in the lesson.
    """
    word_ids = [w[0] for w in db.query(Word.id).filter(Word.lesson_number == lesson_number).all()]
    if not word_ids:
        return 0.0
    stars = [
        r[0] for r in db.query(UserProgress.star_rating).filter(
            UserProgress.user_id == user_id,
            UserProgress.word_id.in_(word_ids)
        ).all()
    ]
    return compute_mastery_percentage(stars, len(word_ids))


def compute_lesson_states(db: Session, user_id: int) -> Dict[int, dict]:
    """
    Walks the 25 lessons in order and decides which are unlocked.

    Rules:
      - Lesson 1 is always unlocked.
      - Lesson N unlocks once the closest earlier lesson *that has words* reaches the
        mastery threshold. Lessons without vocabulary yet never block progression.
      - Once unlocked, a lesson stays unlocked (stored in chapter_progress).
    """
    chapters = db.query(ChapterProgress).filter_by(user_id=user_id).order_by(ChapterProgress.lesson_number).all()
    if not chapters:
        init_user_chapters(db, user_id)
        chapters = db.query(ChapterProgress).filter_by(user_id=user_id).order_by(ChapterProgress.lesson_number).all()

    word_counts = dict(
        db.query(Word.lesson_number, func.count(Word.id)).group_by(Word.lesson_number).all()
    )

    states: Dict[int, dict] = {}
    gate_open = True           # whether the next lesson is allowed to unlock
    prereq_lesson = None       # closest earlier lesson with words
    prereq_mastery = None
    now = datetime.now(timezone.utc)
    changed = False

    for chap in chapters:
        n = chap.lesson_number
        total = word_counts.get(n, 0)
        mastery = calculate_chapter_mastery(db, n, user_id) if total else 0.0
        can_unlock = (n == 1) or gate_open

        if can_unlock and not chap.is_unlocked:
            chap.is_unlocked = True
            chap.unlocked_at = now
            changed = True

        states[n] = {
            "chapter": chap,
            "total_words": total,
            "mastery": mastery,
            "can_unlock": can_unlock,
            "prereq_lesson": prereq_lesson,
            "prereq_mastery": prereq_mastery,
        }

        if total > 0:
            gate_open = chap.is_unlocked and mastery >= MASTERY_THRESHOLD_PERCENT
            prereq_lesson = n
            prereq_mastery = mastery
        else:
            # Empty lessons pass the gate through unchanged
            gate_open = gate_open and chap.is_unlocked

    if changed:
        db.commit()
    return states


def ensure_lesson_unlocked(db: Session, user_id: int, lesson_number: int) -> ChapterProgress:
    states = compute_lesson_states(db, user_id)
    st = states.get(lesson_number)
    if not st:
        raise HTTPException(status_code=404, detail="Chapter not found.")
    chap = st["chapter"]
    if not chap.is_unlocked:
        prereq = st["prereq_lesson"] or (lesson_number - 1)
        current = st["prereq_mastery"] or 0.0
        raise HTTPException(
            status_code=403,
            detail=f"Lesson {lesson_number} is locked! Bring Lesson {prereq} to at least {int(MASTERY_THRESHOLD_PERCENT)}% mastery first (current: {current}%)."
        )
    return chap


@router.get("", response_model=List[ChapterOut])
def list_chapters(
    user: User = Depends(get_current_user_optional),
    db: Session = Depends(get_db)
):
    """
    Lists all 25 Minna no Nihongo chapters with progression state.
    """
    states = compute_lesson_states(db, user.id)

    in_review_counts = dict(
        db.query(Word.lesson_number, func.count(UserProgress.id)).join(
            UserProgress, UserProgress.word_id == Word.id
        ).filter(
            UserProgress.user_id == user.id,
            UserProgress.is_in_review == True
        ).group_by(Word.lesson_number).all()
    )

    out = []
    for n, st in states.items():
        chap = st["chapter"]
        out.append(ChapterOut(
            lesson_number=n,
            title=chap.title,
            description=chap.description,
            is_unlocked=chap.is_unlocked,
            total_words=st["total_words"],
            words_in_review=in_review_counts.get(n, 0),
            mastery_percentage=st["mastery"],
            can_unlock=st["can_unlock"],
            required_mastery=MASTERY_THRESHOLD_PERCENT,
            prev_lesson_mastery=st["prereq_mastery"],
            prerequisite_lesson=st["prereq_lesson"]
        ))
    return out


@router.get("/{lesson_number}/words", response_model=List[WordOut])
def get_chapter_words(
    lesson_number: int,
    user: User = Depends(get_current_user_optional),
    db: Session = Depends(get_db)
):
    """
    Returns all vocabulary words for a given lesson, populated with the current user's progress.
    """
    ensure_lesson_unlocked(db, user.id, lesson_number)

    words = db.query(Word).filter(Word.lesson_number == lesson_number).order_by(Word.id).all()
    out = []
    for w in words:
        up = db.query(UserProgress).filter_by(user_id=user.id, word_id=w.id).first()
        if not up:
            up = UserProgress(user_id=user.id, word_id=w.id, star_rating=1, is_in_review=False)
            db.add(up)
            db.flush()

        word_dict = {
            "id": w.id,
            "lesson_number": w.lesson_number,
            "book_title": w.book_title,
            "kanji": w.kanji,
            "kana": w.kana,
            "romaji": w.romaji,
            "meaning": w.meaning,
            "jlpt_level": w.jlpt_level,
            "level": w.jlpt_level,
            "part_of_speech": w.part_of_speech,
            "example_ja": w.example_ja,
            "example_en": w.example_en,
            "example_sentence": w.example_ja,
            "example_translation": w.example_en,
            "mnemonic": w.mnemonic,
            "stars": up.star_rating if up else 1,
            "is_in_review": up.is_in_review if up else False,
            "user_notes": up.user_notes if up else "",
            "progress": ProgressOut.model_validate(up)
        }
        out.append(WordOut.model_validate(word_dict))

    db.commit()
    return out


@router.post("/{lesson_number}/add-all-to-review")
def add_all_chapter_words_to_review(
    lesson_number: int,
    user: User = Depends(get_current_user_optional),
    db: Session = Depends(get_db)
):
    """
    Batch adds all words from this chapter into the active review queue for this user.
    """
    ensure_lesson_unlocked(db, user.id, lesson_number)
    now = datetime.now(timezone.utc)

    words = db.query(Word.id).filter(Word.lesson_number == lesson_number).all()
    word_ids = [w[0] for w in words]
    if not word_ids:
        return {"status": "ok", "lesson_number": lesson_number, "added_count": 0,
                "message": f"Lesson {lesson_number} has no vocabulary yet."}

    added_count = 0
    for wid in word_ids:
        up = db.query(UserProgress).filter_by(user_id=user.id, word_id=wid).first()
        if not up:
            up = UserProgress(user_id=user.id, word_id=wid, star_rating=1, is_in_review=True, learned_at=now, next_review_due=now)
            db.add(up)
            added_count += 1
        elif not up.is_in_review:
            up.is_in_review = True
            if not up.learned_at:
                up.learned_at = now
            if not up.next_review_due:
                up.next_review_due = now
            added_count += 1

    db.commit()
    return {
        "status": "ok",
        "lesson_number": lesson_number,
        "added_count": added_count,
        "message": f"Added {added_count} new words from Lesson {lesson_number} to your review queue!"
    }


@router.post("/toggle-review", response_model=ToggleReviewResponse)
def toggle_word_review(
    payload: ToggleReviewRequest,
    user: User = Depends(get_current_user_optional),
    db: Session = Depends(get_db)
):
    """
    Toggles an individual vocabulary word in/out of the active review queue for this user.
    """
    progress = db.query(UserProgress).filter_by(user_id=user.id, word_id=payload.word_id).first()
    if not progress:
        progress = UserProgress(
            user_id=user.id,
            word_id=payload.word_id,
            star_rating=1,
            is_in_review=payload.is_in_review,
            learned_at=datetime.now(timezone.utc) if payload.is_in_review else None,
            next_review_due=datetime.now(timezone.utc) if payload.is_in_review else None
        )
        db.add(progress)
    else:
        progress.is_in_review = payload.is_in_review
        if payload.is_in_review and not progress.learned_at:
            progress.learned_at = datetime.now(timezone.utc)
        if payload.is_in_review and progress.next_review_due is None:
            progress.next_review_due = datetime.now(timezone.utc)

    db.commit()
    status_str = "added to review" if payload.is_in_review else "removed from review"
    return ToggleReviewResponse(
        word_id=payload.word_id,
        is_in_review=payload.is_in_review,
        message=f"Word successfully {status_str}."
    )


@router.post("/{lesson_number}/check-unlock")
def check_and_unlock_next_chapter(
    lesson_number: int,
    user: User = Depends(get_current_user_optional),
    db: Session = Depends(get_db)
):
    """
    Checks if chapter has met the mastery threshold and unlocks the next chapter for this user.
    """
    before = {
        c.lesson_number: c.is_unlocked
        for c in db.query(ChapterProgress).filter_by(user_id=user.id).all()
    }
    states = compute_lesson_states(db, user.id)
    mastery_pct = calculate_chapter_mastery(db, lesson_number, user_id=user.id)
    next_state = states.get(lesson_number + 1)
    if not next_state:
        return {"status": "no_next_chapter", "current_lesson": lesson_number, "mastery_percentage": mastery_pct}

    next_unlocked = next_state["chapter"].is_unlocked
    return {
        "current_lesson": lesson_number,
        "mastery_percentage": mastery_pct,
        "threshold_required": MASTERY_THRESHOLD_PERCENT,
        "next_lesson_unlocked": next_unlocked,
        "newly_unlocked": next_unlocked and not before.get(lesson_number + 1, False)
    }
