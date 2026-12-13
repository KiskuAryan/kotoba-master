import secrets
from datetime import datetime, timezone, timedelta
from typing import List, Dict, Any, Optional
from fastapi import APIRouter, Depends, HTTPException, status, Request, Header
from sqlalchemy.orm import Session
from sqlalchemy import or_
from app.database import get_db
from app.models import User, UserSettings, ChapterProgress
from app.schemas import (
    UserRegister,
    UserLogin,
    UserOut,
    TokenResponse,
    ForgotPasswordRequest,
    ResetPasswordRequest,
    VerifyEmailRequest,
    MessageResponse
)
from app.auth import (
    hash_password,
    verify_password,
    create_access_token,
    decode_access_token,
    get_current_user_required,
    get_current_user_optional
)
from app.seed import CHAPTER_METADATA
from app.mail_service import (
    send_welcome_email,
    send_login_notification,
    send_password_reset_email,
    get_dev_emails
)
from app.config import settings

router = APIRouter(prefix="/auth", tags=["Authentication"])

def init_user_chapters(db: Session, user_id: int):
    """Initializes the 25 Minna no Nihongo curriculum chapters for a newly registered user."""
    for lesson_num, title, desc in CHAPTER_METADATA:
        existing = db.query(ChapterProgress).filter_by(user_id=user_id, lesson_number=lesson_num).first()
        if not existing:
            chap = ChapterProgress(
                user_id=user_id,
                lesson_number=lesson_num,
                title=title,
                description=desc,
                is_unlocked=(lesson_num == 1),
                unlocked_at=datetime.now(timezone.utc) if lesson_num == 1 else None
            )
            db.add(chap)
    db.commit()


@router.post("/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def register_user(
    payload: UserRegister,
    authorization: Optional[str] = Header(None),
    db: Session = Depends(get_db)
):
    """
    Registers a new user, sends a welcome/confirmation email, and returns their JWT access token.

    If the request comes from a signed-in *guest*, the guest account is upgraded in place
    so every review, star and note they earned as a guest is kept.
    """
    username = payload.username.strip().lower()
    email = payload.email.strip().lower()

    if "@" not in email or "." not in email.split("@")[-1]:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Please enter a valid email address.")

    if db.query(User).filter(User.username == username).first():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Username is already taken. Please choose another."
        )

    if db.query(User).filter(User.email == email).first():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Email address is already registered. Please sign in."
        )

    # Detect a signed-in guest who wants to keep their progress
    guest_user = None
    if authorization and authorization.startswith("Bearer "):
        claims = decode_access_token(authorization.split("Bearer ", 1)[1].strip())
        if claims and "sub" in claims:
            try:
                candidate = db.query(User).filter(User.id == int(claims["sub"])).first()
                if candidate and candidate.is_guest:
                    guest_user = candidate
            except (ValueError, TypeError):
                pass

    verification_token = secrets.token_urlsafe(32)
    if guest_user:
        user = guest_user
        user.username = username
        user.email = email
        user.hashed_password = hash_password(payload.password)
        user.is_guest = False
        user.is_verified = False
        user.verification_token = verification_token
        db.commit()
        db.refresh(user)
    else:
        user = User(
            username=username,
            email=email,
            hashed_password=hash_password(payload.password),
            verification_token=verification_token,
            is_verified=False
        )
        db.add(user)
        db.flush()

        # Create default user settings
        user_settings = UserSettings(user_id=user.id, daily_goal=20, furigana_mode="always")
        db.add(user_settings)
        db.commit()
        db.refresh(user)

    # Initialize this user's 25 chapters (no-op for existing rows)
    init_user_chapters(db, user.id)

    # Send welcome / confirmation email
    try:
        send_welcome_email(user.email, user.username, verification_token)
    except Exception:
        pass  # Never let email delivery failure block registration

    token = create_access_token(user.id, user.username)
    return TokenResponse(
        access_token=token,
        token_type="bearer",
        user=UserOut.model_validate(user)
    )


@router.post("/guest", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def login_as_guest(db: Session = Depends(get_db)):
    """
    Creates an anonymous guest session with isolated progress and full study capabilities.
    Users can instantly study without a signup barrier.
    """
    from app.auth import create_guest_user
    guest = create_guest_user(db)
    init_user_chapters(db, guest.id)
    token = create_access_token(guest.id, guest.username)
    return TokenResponse(
        access_token=token,
        token_type="bearer",
        user=UserOut.model_validate(guest)
    )


@router.post("/login", response_model=TokenResponse)
def login_user(payload: UserLogin, request: Request, db: Session = Depends(get_db)):
    """Logs in an existing user, sends a login confirmation email, and returns their JWT access token."""
    identifier = payload.username_or_email.strip().lower()

    user = db.query(User).filter(
        or_(User.username == identifier, User.email == identifier)
    ).first()

    if not user or not verify_password(payload.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid credentials. Please check your username/email and password."
        )

    # Update last login timestamp
    user.last_login_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(user)

    # Send login confirmation / security notification email
    client_ip = request.client.host if request.client else "Unknown IP"
    user_agent = request.headers.get("user-agent", "Unknown Client")
    try:
        send_login_notification(user.email, user.username, client_ip, user_agent)
    except Exception:
        pass  # Do not block login if mail dispatch fails

    token = create_access_token(user.id, user.username)
    return TokenResponse(
        access_token=token,
        token_type="bearer",
        user=UserOut.model_validate(user)
    )


@router.post("/forgot-password", response_model=MessageResponse)
def forgot_password(payload: ForgotPasswordRequest, db: Session = Depends(get_db)):
    """
    Initiates password reset by generating a secure time-limited token
    and sending reset instructions to the requested email.
    """
    email = payload.email.strip().lower()
    user = db.query(User).filter(User.email == email).first()

    dev_token = None
    if user:
        reset_token = secrets.token_urlsafe(32)
        user.reset_token = reset_token
        user.reset_token_expires_at = datetime.now(timezone.utc) + timedelta(hours=1)
        db.commit()

        try:
            send_password_reset_email(user.email, user.username, reset_token)
        except Exception:
            pass

        # If running in local dev mode without live SMTP, supply token for instant developer convenience
        if not settings.SMTP_HOST:
            dev_token = reset_token

    return MessageResponse(
        message="If an account with that email exists, password reset instructions have been sent to your inbox.",
        success=True,
        dev_token=dev_token
    )


@router.post("/reset-password", response_model=MessageResponse)
def reset_password(payload: ResetPasswordRequest, db: Session = Depends(get_db)):
    """Resets the user's password using the one-time token."""
    user = db.query(User).filter(User.reset_token == payload.token).first()

    if not user:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired password reset token."
        )

    # Check token expiration (1 hour)
    expires_at = user.reset_token_expires_at
    if expires_at and expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)

    if not expires_at or expires_at < datetime.now(timezone.utc):
        user.reset_token = None
        user.reset_token_expires_at = None
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This password reset token has expired. Please request a new one."
        )

    # Set new password and invalidate token
    user.hashed_password = hash_password(payload.new_password)
    user.reset_token = None
    user.reset_token_expires_at = None
    db.commit()

    return MessageResponse(
        message="Your password has been successfully reset. You can now sign in with your new password.",
        success=True
    )


@router.post("/verify-email", response_model=MessageResponse)
def verify_email(payload: VerifyEmailRequest, db: Session = Depends(get_db)):
    """Verifies a user's email address using the verification token."""
    user = db.query(User).filter(User.verification_token == payload.token).first()

    if not user:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired verification token."
        )

    user.is_verified = True
    user.verification_token = None
    db.commit()

    return MessageResponse(
        message="Your email address has been verified successfully! ようこそ！",
        success=True
    )


@router.get("/me", response_model=UserOut)
def get_current_user_profile(user: User = Depends(get_current_user_required)):
    """Returns the authenticated user's profile."""
    return UserOut.model_validate(user)


@router.get("/dev-emails", response_model=List[Dict[str, Any]])
def list_dev_emails():
    """Returns recent development emails for local testing and inspection."""
    return get_dev_emails()
