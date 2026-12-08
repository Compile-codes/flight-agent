"""Accounts: scrypt password hashes, signed expiring tokens, and FastAPI dependencies for users and admins.

Standard library only. A token is `base64url(json payload).base64url(hmac-sha256)`, carrying the user id and
an expiry; it is re-checked against the database on every request, so deactivating a user takes effect at once.
"""

import base64
import hashlib
import hmac
import json
import logging
import secrets
import time

from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from .config import get_settings
from .db import User, get_session

log = logging.getLogger(__name__)

_SCRYPT = {"n": 2**14, "r": 8, "p": 1}
_bearer = HTTPBearer(auto_error=False)
_process_secret: bytes | None = None


def _secret() -> bytes:
    global _process_secret
    configured = get_settings().secret_key
    if configured:
        return configured.encode()
    if _process_secret is None:
        log.warning("SECRET_KEY is not set; using a random key, so sign-ins end when the process restarts")
        _process_secret = secrets.token_bytes(32)
    return _process_secret


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def _unb64(data: str) -> bytes:
    return base64.urlsafe_b64decode(data + "=" * (-len(data) % 4))


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, **_SCRYPT)
    return f"scrypt${_b64(salt)}${_b64(digest)}"


def verify_password(password: str, stored: str) -> bool:
    try:
        scheme, salt, digest = stored.split("$")
    except ValueError:
        return False
    if scheme != "scrypt":
        return False
    candidate = hashlib.scrypt(password.encode(), salt=_unb64(salt), **_SCRYPT)
    return hmac.compare_digest(candidate, _unb64(digest))


# A real hash of a random password, verified against when the email is unknown so that a login
# for a missing account takes as long as one with a wrong password.
_DUMMY_HASH = hash_password(secrets.token_urlsafe(16))


def issue_token(user_id: int) -> str:
    payload = _b64(json.dumps({"sub": user_id, "exp": int(time.time()) + get_settings().token_ttl_hours * 3600}).encode())
    sig = _b64(hmac.new(_secret(), payload.encode(), hashlib.sha256).digest())
    return f"{payload}.{sig}"


def read_token(token: str) -> int | None:
    """The user id in a valid, unexpired token, else None."""
    try:
        payload, sig = token.split(".")
        expected = _b64(hmac.new(_secret(), payload.encode(), hashlib.sha256).digest())
        if not hmac.compare_digest(sig, expected):
            return None
        data = json.loads(_unb64(payload))
        if not isinstance(data.get("sub"), int) or data.get("exp", 0) < time.time():
            return None
        return data["sub"]
    except (ValueError, json.JSONDecodeError):
        return None


def optional_user(creds: HTTPAuthorizationCredentials | None = Depends(_bearer),
                  s: Session = Depends(get_session)) -> User | None:
    """The signed-in user, or None when no token is sent. An invalid token is an error, not anonymity."""
    if creds is None:
        return None
    user_id = read_token(creds.credentials)
    user = s.get(User, user_id) if user_id is not None else None
    if user is None or not user.is_active:
        raise HTTPException(401, "Your session has expired. Sign in again.", headers={"WWW-Authenticate": "Bearer"})
    return user


def current_user(user: User | None = Depends(optional_user)) -> User:
    if user is None:
        raise HTTPException(401, "Sign in to do this.", headers={"WWW-Authenticate": "Bearer"})
    return user


def admin_user(user: User = Depends(current_user)) -> User:
    if not user.is_admin:
        raise HTTPException(403, "Admins only.")
    return user


def authenticate(s: Session, email: str, password: str) -> User | None:
    from sqlalchemy import select
    user = s.scalar(select(User).where(User.email == email))
    if user is None:
        verify_password(password, _DUMMY_HASH)
        return None
    return user if verify_password(password, user.password_hash) else None
