from datetime import datetime, timezone
import logging
from typing import Any, Dict, List, Optional
from uuid import UUID, uuid4
from fastapi import APIRouter, HTTPException, Query, status
from pydantic import BaseModel, EmailStr, Field

from app.core.supabase_client import get_supabase_client

logger = logging.getLogger("siloter.routes_users")

router = APIRouter(prefix="/api/users", tags=["Users"])


# ==============================================================================
# SCHEMAS
# ==============================================================================

class UserPersonnel(BaseModel):
    id: str
    full_name: str
    username: Optional[str] = None
    nip: Optional[str] = None
    email: str
    role: str = Field(..., description="Administrator atau Operator")
    role_key: str = Field("operator", description="admin | operator")
    placement: Optional[str] = Field("Semua Titik CCTV", description="Penempatan opsional")
    status: str = Field("Aktif", description="Aktif | Non-aktif")
    is_online: bool = Field(True)
    last_active: str
    phone: Optional[str] = None
    created_at: Optional[str] = None


class UserCreatePayload(BaseModel):
    full_name: str = Field(..., min_length=3)
    username: Optional[str] = Field(None, min_length=3)
    nip: Optional[str] = None
    email: str
    password: Optional[str] = Field(None, min_length=6)
    role: str = Field(default="Operator")
    placement: Optional[str] = Field(default="Semua Titik CCTV")
    status: str = Field(default="Aktif")
    phone: Optional[str] = None


class UserUpdatePayload(BaseModel):
    full_name: Optional[str] = None
    username: Optional[str] = None
    nip: Optional[str] = None
    email: Optional[str] = None
    password: Optional[str] = None
    role: Optional[str] = None
    placement: Optional[str] = None
    status: Optional[str] = None
    phone: Optional[str] = None


class UserStatsResponse(BaseModel):
    total_personnel: int
    field_officers: int
    admins: int
    verifiers: int
    active_now: int


# ==============================================================================
# INITIAL SEED PERSONNEL DATA (MATCHING MOCKUP DISHUB BOGOR)
# ==============================================================================

DEFAULT_PERSONNEL: List[Dict[str, Any]] = [
    {
        "id": "usr-001",
        "full_name": "Budi Santoso, S.T.",
        "nip": "198205142006041002",
        "email": "budi.dishub@kotabogor.go.id",
        "role": "Admin Utama",
        "role_key": "admin",
        "placement": "Command Center Dishub",
        "status": "Aktif",
        "is_online": True,
        "last_active": "10 menit lalu",
        "phone": "0812-3456-7890",
        "created_at": "2024-01-15T08:00:00Z",
    },
    {
        "id": "usr-002",
        "full_name": "Hendra Santoso, A.Md.",
        "nip": "198903122011011005",
        "email": "hendra.cctv@kotabogor.go.id",
        "role": "Operator CCTV",
        "role_key": "operator",
        "placement": "Pos Empang & Simpang BTM",
        "status": "Aktif",
        "is_online": True,
        "last_active": "Hari ini, 08:30 WIB",
        "phone": "0813-8877-6655",
        "created_at": "2024-02-01T08:00:00Z",
    },
    {
        "id": "usr-003",
        "full_name": "Rahmat Hidayat",
        "nip": "199307222016021008",
        "email": "rahmat.ops@kotabogor.go.id",
        "role": "Verifikator Tiket",
        "role_key": "verifikator",
        "placement": "Unit Reaksi Cepat (URC)",
        "status": "Aktif",
        "is_online": True,
        "last_active": "Hari ini, 07:15 WIB",
        "phone": "0856-1122-3344",
        "created_at": "2024-03-10T08:00:00Z",
    },
    {
        "id": "usr-004",
        "full_name": "Siti Rahmawati, S.Tr.Tra",
        "nip": "199511042019032014",
        "email": "siti.rahma@kotabogor.go.id",
        "role": "Operator CCTV",
        "role_key": "operator",
        "placement": "Pos Suryakencana & Pasar Bogor",
        "status": "Aktif",
        "is_online": True,
        "last_active": "Kemarin, 16:45 WIB",
        "phone": "0878-9900-1122",
        "created_at": "2024-03-15T08:00:00Z",
    },
    {
        "id": "usr-005",
        "full_name": "Dedi Kurniawan",
        "nip": "198701192009011003",
        "email": "dedi.teknis@kotabogor.go.id",
        "role": "Teknisi Lapangan",
        "role_key": "teknisi",
        "placement": "Bidang Lalu Lintas",
        "status": "Non-aktif",
        "is_online": False,
        "last_active": "3 hari yang lalu",
        "phone": "0821-3344-5566",
        "created_at": "2024-01-20T08:00:00Z",
    },
    {
        "id": "usr-006",
        "full_name": "Ahmad Fauzi, A.Md.PKB",
        "nip": "199104082014021006",
        "email": "ahmad.fauzi@kotabogor.go.id",
        "role": "Verifikator Tiket",
        "role_key": "verifikator",
        "placement": "Terminal Baranangsiang",
        "status": "Aktif",
        "is_online": True,
        "last_active": "Hari ini, 09:12 WIB",
        "phone": "0812-9988-7766",
        "created_at": "2024-04-01T08:00:00Z",
    },
    {
        "id": "usr-007",
        "full_name": "Fajar Pratama, S.Si.",
        "nip": "199012052015031004",
        "email": "fajar.pratama@kotabogor.go.id",
        "role": "Admin Sistem",
        "role_key": "admin",
        "placement": "Pusat Data Dishub",
        "status": "Aktif",
        "is_online": True,
        "last_active": "5 menit lalu",
        "phone": "0852-4455-6677",
        "created_at": "2024-01-10T08:00:00Z",
    },
    {
        "id": "usr-008",
        "full_name": "Tri Wahyuni, S.Kom.",
        "nip": "199406182018012003",
        "email": "tri.wahyuni@kotabogor.go.id",
        "role": "Admin Sistem",
        "role_key": "admin",
        "placement": "Pusat Data Dishub",
        "status": "Aktif",
        "is_online": False,
        "last_active": "Kemarin, 18:20 WIB",
        "phone": "0819-3322-1100",
        "created_at": "2024-01-12T08:00:00Z",
    },
    {
        "id": "usr-009",
        "full_name": "Agus Setiawan",
        "nip": "198808202010011007",
        "email": "agus.setiawan@kotabogor.go.id",
        "role": "Operator CCTV",
        "role_key": "operator",
        "placement": "Pos Balaikota Bogor",
        "status": "Aktif",
        "is_online": True,
        "last_active": "Hari ini, 08:45 WIB",
        "phone": "0813-7766-5544",
        "created_at": "2024-02-15T08:00:00Z",
    },
    {
        "id": "usr-010",
        "full_name": "Nurul Hidayati",
        "nip": "199602142020022005",
        "email": "nurul.hidayati@kotabogor.go.id",
        "role": "Verifikator Tiket",
        "role_key": "verifikator",
        "placement": "Pos Simpang BTM",
        "status": "Aktif",
        "is_online": True,
        "last_active": "Hari ini, 09:30 WIB",
        "phone": "0877-6655-4433",
        "created_at": "2024-04-10T08:00:00Z",
    },
    {
        "id": "usr-011",
        "full_name": "Eko Prasetyo",
        "nip": "199203112017011009",
        "email": "eko.prasetyo@kotabogor.go.id",
        "role": "Operator CCTV",
        "role_key": "operator",
        "placement": "Pos Jembatan Merah",
        "status": "Aktif",
        "is_online": True,
        "last_active": "Hari ini, 07:50 WIB",
        "phone": "0812-1100-2233",
        "created_at": "2024-02-20T08:00:00Z",
    },
    {
        "id": "usr-012",
        "full_name": "Bambang Wijaya",
        "nip": "198605092008031002",
        "email": "bambang.wijaya@kotabogor.go.id",
        "role": "Teknisi Lapangan",
        "role_key": "teknisi",
        "placement": "Bidang Rekayasa Lalu Lintas",
        "status": "Aktif",
        "is_online": True,
        "last_active": "Hari ini, 08:10 WIB",
        "phone": "0857-2233-4455",
        "created_at": "2024-03-01T08:00:00Z",
    },
    {
        "id": "usr-013",
        "full_name": "Dewi Anggraini, S.E.",
        "nip": "199310152019022008",
        "email": "dewi.anggraini@kotabogor.go.id",
        "role": "Operator CCTV",
        "role_key": "operator",
        "placement": "Command Center Dishub",
        "status": "Aktif",
        "is_online": False,
        "last_active": "Kemarin, 21:00 WIB",
        "phone": "0818-4455-6677",
        "created_at": "2024-03-25T08:00:00Z",
    },
    {
        "id": "usr-014",
        "full_name": "Rizky Ramadhan",
        "nip": "199708252021011004",
        "email": "rizky.ramadhan@kotabogor.go.id",
        "role": "Operator CCTV",
        "role_key": "operator",
        "placement": "Unit Reaksi Cepat (URC)",
        "status": "Aktif",
        "is_online": True,
        "last_active": "Hari ini, 08:00 WIB",
        "phone": "0896-5566-7788",
        "created_at": "2024-05-01T08:00:00Z",
    },
]

# In-memory storage cache for personnel list
_personnel_store: List[Dict[str, Any]] = [dict(p) for p in DEFAULT_PERSONNEL]


# ==============================================================================
# SUPABASE LIVE INTEGRATION HELPERS
# ==============================================================================

ROLE_KEY_MAP = {
    "Administrator": "admin",
    "Admin Utama": "admin",
    "Admin Sistem": "admin",
    "Operator": "operator",
    "Operator CCTV": "operator",
    "Verifikator Tiket": "operator",
    "Teknisi Lapangan": "operator",
}

ROLE_LABEL_FROM_KEY = {
    "admin": "Administrator",
    "operator": "Operator",
}


def _format_last_active(ts_val: Any) -> str:
    if not ts_val:
        return "Belum pernah login"
    try:
        from datetime import timedelta
        if isinstance(ts_val, datetime):
            dt = ts_val
        else:
            dt = datetime.fromisoformat(str(ts_val).replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        wib = dt.astimezone(timezone(timedelta(hours=7)))
        return wib.strftime("%d %b %Y, %H:%M WIB")
    except Exception:
        return str(ts_val)


def _fetch_supabase_personnel() -> Optional[List[Dict[str, Any]]]:
    """
    Fetches real personnel from Supabase Auth (admin.list_users) + public.users_profile.
    Returns None if Supabase is offline/unavailable so offline tests fall back gracefully.
    """
    supabase = get_supabase_client()
    if not supabase:
        return None

    try:
        # 1. Read public.users_profile
        profiles_map: Dict[str, Dict[str, Any]] = {}
        try:
            prof_res = supabase.table("users_profile").select("*").execute()
            if prof_res.data:
                for p in prof_res.data:
                    profiles_map[str(p["id"])] = p
        except Exception as pe:
            logger.warning(f"Could not query users_profile: {pe}")

        # 2. Read auth.users via Admin API
        auth_res = supabase.auth.admin.list_users()
        if hasattr(auth_res, "users"):
            user_list = auth_res.users
        elif isinstance(auth_res, list):
            user_list = auth_res
        else:
            user_list = getattr(auth_res, "data", []) or []

        personnel: List[Dict[str, Any]] = []
        for u in user_list:
            uid = str(getattr(u, "id", None) or (u.get("id") if isinstance(u, dict) else ""))
            if not uid:
                continue
            email = getattr(u, "email", None) or (u.get("email") if isinstance(u, dict) else "") or ""
            meta = getattr(u, "user_metadata", None) or (u.get("user_metadata") if isinstance(u, dict) else {}) or {}
            last_sign_in = getattr(u, "last_sign_in_at", None) or (u.get("last_sign_in_at") if isinstance(u, dict) else None)
            created_at = getattr(u, "created_at", None) or (u.get("created_at") if isinstance(u, dict) else None)

            prof = profiles_map.get(uid, {})
            db_role = prof.get("role") or meta.get("role") or "operator"
            role_key = "admin" if db_role == "admin" or meta.get("role_key") == "admin" else "operator"
            role_label = "Administrator" if role_key == "admin" else "Operator"
            full_name = prof.get("full_name") or meta.get("full_name") or email.split("@")[0]
            username_val = prof.get("username") or meta.get("username") or (email.split("@")[0] if "@" in email else uid[:8])
            status_val = meta.get("status") or "Aktif"

            personnel.append({
                "id": uid,
                "full_name": full_name,
                "username": username_val,
                "nip": meta.get("nip") or username_val,
                "email": email,
                "role": role_label,
                "role_key": role_key,
                "placement": "Semua Titik CCTV",
                "status": status_val,
                "is_online": bool(status_val == "Aktif" and last_sign_in),
                "last_active": _format_last_active(last_sign_in),
                "phone": meta.get("phone") or "",
                "created_at": str(created_at) if created_at else None,
            })

        return personnel
    except Exception as e:
        logger.warning(f"Supabase auth.admin.list_users failed ({e}). Falling back to local store.")
        return None


# ==============================================================================
# ENDPOINTS
# ==============================================================================

@router.get("/stats", response_model=UserStatsResponse)
def get_user_stats() -> UserStatsResponse:
    """
    Returns aggregated KPI counts from real Supabase users (or local fallback when offline).
    """
    live_users = _fetch_supabase_personnel()
    source = live_users if live_users is not None else _personnel_store

    total = len(source)
    field_officers = sum(1 for p in source if "Operator" in p["role"] or "Teknisi" in p["role"])
    admins = sum(1 for p in source if "Admin" in p["role"])
    verifiers = sum(1 for p in source if "Verifikator" in p["role"])
    active_now = sum(1 for p in source if p.get("is_online", False))

    return UserStatsResponse(
        total_personnel=total,
        field_officers=field_officers,
        admins=admins,
        verifiers=verifiers,
        active_now=active_now,
    )


@router.get("", response_model=List[UserPersonnel])
def get_users(
    query: Optional[str] = Query(None, description="Search query by name, NIP, or email"),
    role: Optional[str] = Query(None, description="Filter by role"),
    status_filter: Optional[str] = Query(None, alias="status", description="Filter by status (Aktif / Non-aktif)"),
    limit: int = Query(50, ge=1, le=100),
    offset: int = Query(0, ge=0),
) -> List[UserPersonnel]:
    """
    Retrieves filtered and paginated list of Dishub personnel from Supabase (or local fallback).
    """
    live_users = _fetch_supabase_personnel()
    source = live_users if live_users is not None else _personnel_store

    results = []
    q_clean = query.strip().lower() if isinstance(query, str) and query else None
    role_clean = role.strip().lower() if isinstance(role, str) and role and role != "Semua Peran" else None
    status_clean = status_filter.strip().lower() if isinstance(status_filter, str) and status_filter and status_filter != "Semua Status" else None

    for p in source:
        if q_clean:
            match_name = q_clean in p["full_name"].lower()
            match_user = q_clean in (p.get("username") or "").lower()
            match_nip = q_clean in (p.get("nip") or "").lower()
            match_email = q_clean in p["email"].lower()
            if not (match_name or match_user or match_nip or match_email):
                continue

        if role_clean:
            p_role = p["role"].lower()
            if role_clean not in p_role and role_clean != p.get("role_key", "").lower():
                continue

        if status_clean:
            if p["status"].lower() != status_clean:
                continue

        results.append(UserPersonnel(**p))

    _limit = limit if isinstance(limit, int) else 50
    _offset = offset if isinstance(offset, int) else 0
    return results[_offset : _offset + _limit]


@router.get("/paginated")
def get_users_paginated(
    query: Optional[str] = None,
    role: Optional[str] = None,
    status_filter: Optional[str] = Query(None, alias="status"),
    limit: int = 10,
    offset: int = 0,
) -> Dict[str, Any]:
    """
    Server-side paginated endpoint returning {items, total, limit, offset}.
    """
    all_users = get_users(
        query=query,
        role=role,
        status_filter=status_filter,
        limit=1000,
        offset=0,
    )
    return {
        "items": all_users[offset : offset + limit],
        "total": len(all_users),
        "limit": limit,
        "offset": offset,
    }


@router.post("", response_model=UserPersonnel, status_code=status.HTTP_201_CREATED)
def create_user(payload: UserCreatePayload) -> UserPersonnel:
    """
    Adds a new personnel to Supabase Auth + users_profile (or local store when offline).
    """
    role_key = ROLE_KEY_MAP.get(payload.role, "operator")
    db_role = "admin" if role_key == "admin" else "operator"
    role_display = "Administrator" if db_role == "admin" else "Operator"
    clean_email = payload.email.strip().lower()
    clean_username = (payload.username or payload.nip or clean_email.split("@")[0]).strip().lower()
    clean_nip = (payload.nip or clean_username).strip()
    effective_password = payload.password or "SiloterDishub2026!"
    effective_placement = payload.placement or "Semua Titik CCTV"

    supabase = get_supabase_client()
    live_users = _fetch_supabase_personnel()

    if supabase and live_users is not None:
        for existing in live_users:
            if (existing.get("username") or "").lower() == clean_username:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Username '{clean_username}' sudah terdaftar.",
                )
            if existing["email"].lower() == clean_email:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Email {payload.email} sudah digunakan.",
                )

        try:
            create_res = supabase.auth.admin.create_user({
                "email": clean_email,
                "password": effective_password,
                "email_confirm": True,
                "user_metadata": {
                    "full_name": payload.full_name.strip(),
                    "username": clean_username,
                    "nip": clean_nip,
                    "role": db_role,
                    "role_key": role_key,
                    "role_label": role_display,
                    "placement": effective_placement,
                    "status": "Aktif",
                    "phone": payload.phone or "",
                },
            })
            created_user = getattr(create_res, "user", None) or create_res
            uid = str(getattr(created_user, "id", None) or (created_user.get("id") if isinstance(created_user, dict) else ""))

            if uid:
                try:
                    supabase.table("users_profile").upsert({
                        "id": uid,
                        "username": clean_username,
                        "email": clean_email,
                        "full_name": payload.full_name.strip(),
                        "role": db_role,
                        "preferred_camera": "empang",
                    }).execute()
                except Exception:
                    supabase.table("users_profile").upsert({
                        "id": uid,
                        "full_name": payload.full_name.strip(),
                        "role": db_role,
                        "preferred_camera": "empang",
                    }).execute()

                return UserPersonnel(
                    id=uid,
                    full_name=payload.full_name.strip(),
                    username=clean_username,
                    nip=clean_nip,
                    email=clean_email,
                    role=role_display,
                    role_key=role_key,
                    placement=effective_placement,
                    status="Aktif",
                    is_online=False,
                    last_active="Baru saja terdaftar",
                    phone=payload.phone,
                    created_at=datetime.now(timezone.utc).isoformat(),
                )
        except HTTPException:
            raise
        except Exception as e:
            logger.error(f"Failed creating user in Supabase: {e}")
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Gagal menyimpan personel ke Supabase: {e}",
            )

    # Offline fallback
    for existing in _personnel_store:
        if (existing.get("username") or existing.get("nip") or "").lower() == clean_username:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Username '{clean_username}' sudah terdaftar.",
            )
        if existing["email"].lower() == clean_email:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Email {payload.email} sudah digunakan.",
            )

    new_id = f"usr-{len(_personnel_store) + 1:03d}"
    new_user = {
        "id": new_id,
        "full_name": payload.full_name.strip(),
        "username": clean_username,
        "nip": clean_nip,
        "email": clean_email,
        "role": role_display,
        "role_key": role_key,
        "placement": effective_placement,
        "status": "Aktif",
        "is_online": True,
        "last_active": "Baru saja terdaftar",
        "phone": payload.phone,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }

    _personnel_store.insert(0, new_user)
    logger.info(f"New user registered: {payload.full_name} ({new_id})")
    return UserPersonnel(**new_user)


@router.patch("/{user_id}", response_model=UserPersonnel)
def update_user(user_id: str, payload: UserUpdatePayload) -> UserPersonnel:
    """
    Updates personnel details in Supabase Auth + users_profile (or local store when offline).
    """
    supabase = get_supabase_client()
    live_users = _fetch_supabase_personnel()

    if supabase and live_users is not None:
        target = next((u for u in live_users if u["id"] == user_id), None)
        if not target:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Personel dengan ID {user_id} tidak ditemukan.",
            )

        new_full_name = payload.full_name.strip() if payload.full_name is not None else target["full_name"]
        new_username = (payload.username or payload.nip or target.get("username") or "").strip().lower()
        new_nip = (payload.nip or new_username or target.get("nip") or "-").strip()
        new_email = payload.email.strip().lower() if payload.email is not None else target["email"]
        new_role_label = payload.role if payload.role is not None else target["role"]
        new_role_key = ROLE_KEY_MAP.get(new_role_label, target.get("role_key", "operator"))
        db_role = "admin" if new_role_key == "admin" else "operator"
        role_display = "Administrator" if db_role == "admin" else "Operator"
        new_placement = payload.placement if payload.placement is not None else target.get("placement", "Semua Titik CCTV")
        new_status = payload.status if payload.status is not None else target["status"]
        new_phone = payload.phone if payload.phone is not None else (target.get("phone") or "")

        try:
            auth_update: Dict[str, Any] = {
                "email": new_email,
                "user_metadata": {
                    "full_name": new_full_name,
                    "username": new_username,
                    "nip": new_nip,
                    "role": db_role,
                    "role_key": new_role_key,
                    "role_label": role_display,
                    "placement": new_placement,
                    "status": new_status,
                    "phone": new_phone,
                },
            }
            if payload.password and len(payload.password.strip()) >= 6:
                auth_update["password"] = payload.password.strip()

            supabase.auth.admin.update_user_by_id(user_id, auth_update)
            try:
                supabase.table("users_profile").upsert({
                    "id": user_id,
                    "username": new_username,
                    "email": new_email,
                    "full_name": new_full_name,
                    "role": db_role,
                }).execute()
            except Exception:
                supabase.table("users_profile").upsert({
                    "id": user_id,
                    "full_name": new_full_name,
                    "role": db_role,
                }).execute()

            return UserPersonnel(
                id=user_id,
                full_name=new_full_name,
                username=new_username,
                nip=new_nip,
                email=new_email,
                role=role_display,
                role_key=new_role_key,
                placement=new_placement,
                status=new_status,
                is_online=bool(new_status == "Aktif"),
                last_active="Baru saja diperbarui",
                phone=new_phone,
                created_at=target.get("created_at"),
            )
        except Exception as e:
            logger.error(f"Failed updating user {user_id} in Supabase: {e}")
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Gagal memperbarui data personel di Supabase: {e}",
            )

    # Offline fallback
    target = None
    for item in _personnel_store:
        if item["id"] == user_id:
            target = item
            break

    if not target:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Personel dengan ID {user_id} tidak ditemukan.",
        )

    if payload.full_name is not None:
        target["full_name"] = payload.full_name.strip()
    if payload.nip is not None:
        target["nip"] = payload.nip.strip()
    if payload.email is not None:
        target["email"] = payload.email.strip().lower()
    if payload.role is not None:
        target["role"] = payload.role
        target["role_key"] = ROLE_KEY_MAP.get(payload.role, "operator")
    if payload.placement is not None:
        target["placement"] = payload.placement
    if payload.status is not None:
        target["status"] = payload.status
        target["is_online"] = True if payload.status == "Aktif" else False
    if payload.phone is not None:
        target["phone"] = payload.phone

    target["last_active"] = "Baru saja diperbarui"
    return UserPersonnel(**target)


@router.delete("/{user_id}")
def delete_user(user_id: str):
    """
    Removes personnel from Supabase Auth (cascades to users_profile) or local store.
    """
    supabase = get_supabase_client()
    live_users = _fetch_supabase_personnel()

    if supabase and live_users is not None:
        target = next((u for u in live_users if u["id"] == user_id), None)
        if not target:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Personel dengan ID {user_id} tidak ditemukan.",
            )
        try:
            supabase.auth.admin.delete_user(user_id)
            return {"status": "success", "message": f"Personel {user_id} berhasil dihapus."}
        except Exception as e:
            logger.error(f"Failed deleting user {user_id} from Supabase: {e}")
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Gagal menghapus personel di Supabase: {e}",
            )

    global _personnel_store
    existing = [p for p in _personnel_store if p["id"] == user_id]
    if not existing:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Personel dengan ID {user_id} tidak ditemukan.",
        )

    _personnel_store = [p for p in _personnel_store if p["id"] != user_id]
    return {"status": "success", "message": f"Personel {user_id} berhasil dihapus."}
