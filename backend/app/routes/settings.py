from datetime import datetime, timezone
from typing import Dict, Any
from fastapi import APIRouter, Depends, Body, HTTPException, status
from sqlalchemy.orm import Session
from app.database import get_db
from app.models import User, UserSettings, UserProgress, ReviewLog, Word
from app.auth import get_current_user_optional, get_current_user_required
from app.schemas import UserSettingsOut, UserSettingsUpdate, MessageResponse

router = APIRouter(prefix="/settings", tags=["Settings"])

@router.get("", response_model=UserSettingsOut)
def get_user_settings(
    user: User = Depends(get_current_user_optional),
    db: Session = Depends(get_db)
):
    """Returns the current user's study and display settings."""
    settings = db.query(UserSettings).filter_by(user_id=user.id).first()
    if not settings:
        settings = UserSettings(user_id=user.id, daily_goal=20, furigana_mode="always", onboarding_completed=False, preferred_level="N5")
        db.add(settings)
        db.commit()
        db.refresh(settings)

    return UserSettingsOut.model_validate(settings)


@router.put("", response_model=UserSettingsOut)
def update_user_settings(
    payload: UserSettingsUpdate,
    user: User = Depends(get_current_user_optional),
    db: Session = Depends(get_db)
):
    """Updates the user's daily study goal, furigana display, audio autoplay, theme, or onboarding status."""
    settings = db.query(UserSettings).filter_by(user_id=user.id).first()
    if not settings:
        settings = UserSettings(user_id=user.id)
        db.add(settings)

    if payload.daily_goal is not None:
        settings.daily_goal = payload.daily_goal
    if payload.furigana_mode is not None:
        mode = "off" if payload.furigana_mode == "never" else payload.furigana_mode
        if mode not in ("always", "hover", "off"):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="furigana_mode must be 'always', 'hover' or 'off'.")
        settings.furigana_mode = mode
    if payload.audio_autoplay is not None:
        settings.audio_autoplay = payload.audio_autoplay
    if payload.theme is not None:
        settings.theme = payload.theme
    if payload.onboarding_completed is not None:
        settings.onboarding_completed = payload.onboarding_completed
    if payload.preferred_level is not None:
        level = payload.preferred_level.upper()
        if level not in ("N5", "N4"):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="preferred_level must be 'N5' or 'N4'.")
        settings.preferred_level = level
    if payload.daily_new_words is not None:
        settings.daily_new_words = payload.daily_new_words

    db.commit()
    db.refresh(settings)
    return UserSettingsOut.model_validate(settings)


@router.get("/export")
def export_user_data(
    user: User = Depends(get_current_user_optional),
    db: Session = Depends(get_db)
):
    """
    Exports the user's complete learning profile, settings, vocabulary progress,
    and review logs as a portable JSON backup.
    """
    settings = db.query(UserSettings).filter_by(user_id=user.id).first()
    progs = db.query(UserProgress).filter_by(user_id=user.id).all()
    logs = db.query(ReviewLog).filter_by(user_id=user.id).all()

    progress_data = []
    for p in progs:
        progress_data.append({
            "word_id": p.word_id,
            "is_in_review": p.is_in_review,
            "star_rating": p.star_rating,
            "repetitions": p.repetitions,
            "interval_days": p.interval_days,
            "ease_factor": p.ease_factor,
            "next_review_due": p.next_review_due.isoformat() if p.next_review_due else None,
            "last_reviewed_at": p.last_reviewed_at.isoformat() if p.last_reviewed_at else None,
            "total_attempts": p.total_attempts,
            "correct_attempts": p.correct_attempts,
            "streak": p.streak,
            "user_notes": p.user_notes
        })

    logs_data = []
    for l in logs:
        logs_data.append({
            "word_id": l.word_id,
            "rating": l.rating,
            "grade": l.grade,
            "stars_before": l.stars_before,
            "stars_after": l.stars_after,
            "interval_after": l.interval_after,
            "reviewed_at": l.reviewed_at.isoformat()
        })

    return {
        "version": "1.0",
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "user": {
            "id": user.id,
            "username": user.username,
            "email": user.email,
            "is_guest": user.is_guest
        },
        "settings": {
            "daily_goal": settings.daily_goal if settings else 20,
            "furigana_mode": settings.furigana_mode if settings else "always",
            "audio_autoplay": settings.audio_autoplay if settings else True,
            "theme": settings.theme if settings else "dark",
            "onboarding_completed": settings.onboarding_completed if settings else False,
            "preferred_level": settings.preferred_level if settings else "N5",
            "daily_new_words": settings.daily_new_words if settings else 10
        },
        "progress_count": len(progress_data),
        "review_logs_count": len(logs_data),
        "progress": progress_data,
        "logs": logs_data
    }


@router.post("/import", response_model=MessageResponse)
def import_user_data(
    payload: dict = Body(...),
    user: User = Depends(get_current_user_optional),
    db: Session = Depends(get_db)
):
    """
    Restores learning progress from a valid Kotoba Master JSON backup file.
    """
    if not isinstance(payload, dict) or not isinstance(payload.get("progress", []), list):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="This file is not a Kotoba Master backup.")

    progress_items = payload.get("progress", [])
    valid_word_ids = {row[0] for row in db.query(Word.id).all()}
    imported_count = 0
    skipped_count = 0

    def _parse_dt(value):
        if not value:
            return None
        try:
            dt = datetime.fromisoformat(value)
            return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
        except (TypeError, ValueError):
            return None

    for item in progress_items:
        if not isinstance(item, dict):
            skipped_count += 1
            continue
        word_id = item.get("word_id")
        if word_id not in valid_word_ids:
            skipped_count += 1
            continue

        prog = db.query(UserProgress).filter_by(user_id=user.id, word_id=word_id).first()
        if not prog:
            prog = UserProgress(user_id=user.id, word_id=word_id)
            db.add(prog)

        try:
            prog.is_in_review = bool(item.get("is_in_review", True))
            prog.star_rating = min(5, max(1, int(item.get("star_rating", 1))))
            prog.repetitions = max(0, int(item.get("repetitions", 0)))
            prog.interval_days = max(0.0, float(item.get("interval_days", 0.0)))
            prog.ease_factor = max(1.3, float(item.get("ease_factor", 2.5)))
            prog.streak = max(0, int(item.get("streak", 0)))
            prog.correct_streak = prog.streak
            prog.total_attempts = max(0, int(item.get("total_attempts", 0)))
            prog.correct_attempts = max(0, int(item.get("correct_attempts", 0)))
        except (TypeError, ValueError):
            skipped_count += 1
            continue
        if item.get("user_notes"):
            prog.user_notes = str(item.get("user_notes"))

        due = _parse_dt(item.get("next_review_due"))
        if due:
            prog.next_review_due = due
        last = _parse_dt(item.get("last_reviewed_at"))
        if last:
            prog.last_reviewed_at = last

        imported_count += 1

    # Restore settings if present
    settings_data = payload.get("settings")
    if settings_data:
        st = db.query(UserSettings).filter_by(user_id=user.id).first()
        if not st:
            st = UserSettings(user_id=user.id)
            db.add(st)
        if isinstance(settings_data.get("daily_goal"), int) and 5 <= settings_data["daily_goal"] <= 100:
            st.daily_goal = settings_data["daily_goal"]
        if settings_data.get("furigana_mode") in ("always", "hover", "off"):
            st.furigana_mode = settings_data["furigana_mode"]
        if isinstance(settings_data.get("audio_autoplay"), bool):
            st.audio_autoplay = settings_data["audio_autoplay"]
        if "theme" in settings_data:
            st.theme = settings_data["theme"]
        if "onboarding_completed" in settings_data:
            st.onboarding_completed = settings_data["onboarding_completed"]
        if "preferred_level" in settings_data:
            st.preferred_level = settings_data["preferred_level"]
        if isinstance(settings_data.get("daily_new_words"), int) and 0 <= settings_data["daily_new_words"] <= 50:
            st.daily_new_words = settings_data["daily_new_words"]

    db.commit()
    return MessageResponse(
        message=f"Successfully imported progress for {imported_count} words!"
                + (f" ({skipped_count} entries skipped)" if skipped_count else ""),
        success=True
    )
