import logging
from typing import Optional
from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.core.supabase_client import get_supabase_client

logger = logging.getLogger("siloter.routes_auth")

router = APIRouter(prefix="/api/auth", tags=["Auth"])


class ResolveIdentifierPayload(BaseModel):
    identifier: str = Field(..., min_length=1)


class ResolveIdentifierResponse(BaseModel):
    exists: bool
    email: Optional[str] = None
    full_name: Optional[str] = None
    role: Optional[str] = None
    offline_mode: bool = False


OFFLINE_ACCOUNTS = {
    "admin": {
        "email": "admin@siloter.bogor.go.id",
        "full_name": "Administrator Dishub Kota Bogor",
        "role": "admin",
    },
    "admin@siloter.bogor.go.id": {
        "email": "admin@siloter.bogor.go.id",
        "full_name": "Administrator Dishub Kota Bogor",
        "role": "admin",
    },
    "operator": {
        "email": "operator@siloter.bogor.go.id",
        "full_name": "Petugas Operator TMC Dishub",
        "role": "operator",
    },
    "operator@siloter.bogor.go.id": {
        "email": "operator@siloter.bogor.go.id",
        "full_name": "Petugas Operator TMC Dishub",
        "role": "operator",
    },
}


@router.post("/resolve-identifier", response_model=ResolveIdentifierResponse)
def resolve_identifier(payload: ResolveIdentifierPayload) -> ResolveIdentifierResponse:
    """
    Checks whether a username or email exists in Supabase Auth / users_profile
    so the frontend can distinguish between an unknown account and a wrong password.
    """
    ident = payload.identifier.strip().lower()
    if not ident:
        return ResolveIdentifierResponse(exists=False)

    supabase = get_supabase_client()
    if supabase:
        try:
            # 1. Check public.users_profile by username or email (if columns exist)
            try:
                col = "email" if "@" in ident else "username"
                prof_res = (
                    supabase.table("users_profile")
                    .select("id, email, username, full_name, role")
                    .eq(col, ident)
                    .limit(1)
                    .execute()
                )
                if prof_res.data:
                    row = prof_res.data[0]
                    if row.get("email"):
                        return ResolveIdentifierResponse(
                            exists=True,
                            email=row["email"],
                            full_name=row.get("full_name"),
                            role=row.get("role"),
                            offline_mode=False,
                        )
            except Exception:
                # Column username/email may not exist yet before SQL migration; proceed to auth.admin
                pass

            # 2. Check auth.users via Admin API
            users_res = supabase.auth.admin.list_users()
            user_list = (
                users_res.users
                if hasattr(users_res, "users")
                else (users_res if isinstance(users_res, list) else getattr(users_res, "data", []))
            )

            for u in user_list or []:
                u_email = (getattr(u, "email", None) or (u.get("email") if isinstance(u, dict) else "") or "").lower()
                u_meta = getattr(u, "user_metadata", None) or (u.get("user_metadata") if isinstance(u, dict) else {}) or {}
                u_username = str(u_meta.get("username") or "").lower()

                matched = (
                    u_email == ident
                    or (u_username and u_username == ident)
                    or ("@" not in ident and u_email and u_email.split("@")[0] == ident)
                )
                if matched:
                    return ResolveIdentifierResponse(
                        exists=True,
                        email=u_email,
                        full_name=u_meta.get("full_name"),
                        role=u_meta.get("role"),
                        offline_mode=False,
                    )

            return ResolveIdentifierResponse(exists=False, offline_mode=False)
        except Exception as e:
            logger.warning(f"Supabase identifier check failed ({e}). Checking offline fallback.")

    # Offline fallback
    if ident in OFFLINE_ACCOUNTS:
        acc = OFFLINE_ACCOUNTS[ident]
        return ResolveIdentifierResponse(
            exists=True,
            email=acc["email"],
            full_name=acc["full_name"],
            role=acc["role"],
            offline_mode=True,
        )

    return ResolveIdentifierResponse(exists=False, offline_mode=True)
