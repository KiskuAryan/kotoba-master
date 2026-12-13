from datetime import datetime, timezone, timedelta, date
from typing import Dict, List, Any, Iterable, Tuple
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from sqlalchemy import func, or_
from app.database import get_db
from app.models import Word, UserProgress, ReviewLog, User, UserSettings
from app.auth import get_current_user_optional
from app.schemas import StatsResponse, HeatmapItem, DueForecastItem, UserSummaryOut

router = APIRouter(prefix="/stats", tags=["Stats"])


def _as_utc(dt: datetime) -> datetime:
    """SQLite returns naive datetimes; everything is stored in UTC."""
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


def compute_streaks(activity_dates: Iterable[date], today: date) -> Tuple[int, int]:
    """
    Returns (current_streak, longest_streak) in days.
    The current streak stays alive if the learner studied today or yesterday.
    """
    dates = set(activity_dates)
    if not dates:
        return 0, 0

    current = 0
    check = today if today in dates else today - timedelta(days=1)
    while check in dates:
        current += 1
        check -= timedelta(days=1)

    ordered = sorted(dates)
    longest = run = 1
    for i in range(1, len(ordered)):
        if ordered[i] == ordered[i - 1] + timedelta(days=1):
            run += 1
            longest = max(longest, run)
        else:
            run = 1
    return current, longest


def _activity_dates(db: Session, user_id: int) -> List[date]:
    rows = db.query(ReviewLog.reviewed_at).filter(ReviewLog.user_id == user_id).all()
    return [_as_utc(r[0]).date() for r in rows if r[0] is not None]


def _due_filter(now: datetime):
    return or_(UserProgress.next_review_due == None, UserProgress.next_review_due <= now)  # noqa: E711


@router.get("/summary", response_model=UserSummaryOut)
def get_user_summary(
    user: User = Depends(get_current_user_optional),
    db: Session = Depends(get_db)
):
    """Lightweight header data: due cards, queue size, today's reviews and current streak."""
    now = datetime.now(timezone.utc)
    today = now.date()
    start_of_today = datetime(today.year, today.month, today.day, tzinfo=timezone.utc)

    queue = db.query(UserProgress).filter(
        UserProgress.user_id == user.id,
        UserProgress.is_in_review == True  # noqa: E712
    )
    queue_size = queue.count()
    due_count = queue.filter(_due_filter(now)).count()
    reviewed_today = db.query(func.count(ReviewLog.id)).filter(
        ReviewLog.user_id == user.id,
        ReviewLog.reviewed_at >= start_of_today
    ).scalar() or 0
    current_streak, _ = compute_streaks(_activity_dates(db, user.id), today)
    st = db.query(UserSettings).filter_by(user_id=user.id).first()

    return UserSummaryOut(
        due_count=due_count,
        queue_size=queue_size,
        reviewed_today=reviewed_today,
        current_streak=current_streak,
        daily_goal=st.daily_goal if st else 20
    )


@router.get("", response_model=StatsResponse)
def get_user_stats(
    user: User = Depends(get_current_user_optional),
    db: Session = Depends(get_db)
):
    """
    Computes learning analytics for the current user:
    - 5-Star mastery breakdown (words in the review queue)
    - Daily activity heatmap (past 365 days)
    - 30-day accuracy trend
    - 14-day upcoming due card forecast
    - Current and longest study day streaks
    """
    now = datetime.now(timezone.utc)
    today = now.date()

    # 1. High-level counts
    total_words = db.query(func.count(Word.id)).scalar() or 0

    user_progs = db.query(UserProgress).filter(UserProgress.user_id == user.id).all()
    studied = [p for p in user_progs if p.is_in_review]
    words_in_review = len(studied)
    mastered_count = sum(1 for p in studied if p.star_rating == 5)

    star_distribution = {1: 0, 2: 0, 3: 0, 4: 0, 5: 0}
    for p in studied:
        star_distribution[p.star_rating] = star_distribution.get(p.star_rating, 0) + 1

    due_now = sum(
        1 for p in studied
        if p.next_review_due is None or _as_utc(p.next_review_due) <= now
    )

    # 2. Review logs analytics
    logs = db.query(ReviewLog).filter(ReviewLog.user_id == user.id).order_by(ReviewLog.reviewed_at.asc()).all()
    total_reviews_done = len(logs)
    correct_reviews = sum(1 for l in logs if l.grade > 1)
    overall_accuracy = round((correct_reviews / total_reviews_done) * 100, 1) if total_reviews_done > 0 else 0.0

    # 3. Heatmap & streaks
    daily_stats: Dict[str, Dict[str, int]] = {}
    activity_dates = set()
    for l in logs:
        d = _as_utc(l.reviewed_at).date()
        activity_dates.add(d)
        bucket = daily_stats.setdefault(d.isoformat(), {"count": 0, "correct": 0})
        bucket["count"] += 1
        if l.grade > 1:
            bucket["correct"] += 1

    heatmap: List[HeatmapItem] = []
    for i in range(365, -1, -1):
        dt = (today - timedelta(days=i)).isoformat()
        st = daily_stats.get(dt)
        if st:
            acc = round((st["correct"] / st["count"]) * 100, 1)
            heatmap.append(HeatmapItem(date=dt, count=st["count"], accuracy=acc))
        else:
            heatmap.append(HeatmapItem(date=dt, count=0, accuracy=0.0))

    current_streak, longest_streak = compute_streaks(activity_dates, today)
    reviewed_today = daily_stats.get(today.isoformat(), {}).get("count", 0)

    # 4. Accuracy Trend (Last 30 days)
    accuracy_trend = []
    for i in range(29, -1, -1):
        dt = (today - timedelta(days=i)).isoformat()
        st = daily_stats.get(dt)
        if st:
            acc = round((st["correct"] / st["count"]) * 100, 1)
            accuracy_trend.append({"date": dt, "accuracy": acc, "reviews": st["count"]})
        else:
            accuracy_trend.append({"date": dt, "accuracy": None, "reviews": 0})

    # 5. Due Forecast (Next 14 Days) — overdue / unscheduled cards count toward today
    due_by_day: Dict[date, int] = {}
    for p in studied:
        due_day = today if p.next_review_due is None else max(today, _as_utc(p.next_review_due).date())
        due_by_day[due_day] = due_by_day.get(due_day, 0) + 1

    due_forecast: List[DueForecastItem] = []
    cumulative = 0
    for i in range(14):
        target_day = today + timedelta(days=i)
        day_due = due_by_day.get(target_day, 0)
        cumulative += day_due
        due_forecast.append(DueForecastItem(date=target_day.isoformat(), due_count=day_due, cumulative_due=cumulative))

    return StatsResponse(
        total_words=total_words,
        words_in_review=words_in_review,
        mastered_count=mastered_count,
        overall_accuracy=overall_accuracy,
        total_reviews_done=total_reviews_done,
        reviewed_today=reviewed_today,
        due_now=due_now,
        current_streak=current_streak,
        longest_streak=longest_streak,
        star_distribution=star_distribution,
        heatmap=heatmap,
        accuracy_trend=accuracy_trend,
        due_forecast=due_forecast
    )
