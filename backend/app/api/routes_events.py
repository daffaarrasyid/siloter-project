from datetime import datetime, timezone
import logging
from typing import List, Optional
from uuid import UUID
from fastapi import APIRouter, HTTPException, Query, status

from app.core.supabase_client import get_supabase_client
from app.services.capture_logger import capture_logger
from app.schemas.payload_schemas import (
    ValidationStatus,
    ViolationEventResponse,
    ViolationEventValidateRequest,
)

logger = logging.getLogger("siloter.routes_events")

router = APIRouter(prefix="/api/events", tags=["Events"])


@router.get("", response_model=List[ViolationEventResponse])
def get_violation_events(
    camera_code: Optional[str] = None,
    validation_status: Optional[ValidationStatus] = None,
    session_type: Optional[str] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    limit: int = 50,
    offset: int = 0,
):
    """
    Retrieves history of traffic loitering violations with optional filters.
    Supports Dishub operator review, human-in-the-loop validation, and table pagination.
    """
    supabase = get_supabase_client()
    if supabase:
        try:
            query = supabase.table("violation_events").select(
                "*, camera_configs(camera_code, camera_name)"
            ).order("detected_at", desc=True)

            if validation_status:
                query = query.eq("validation_status", validation_status.value)
            if session_type:
                query = query.eq("session_type", session_type)
            if start_date:
                query = query.gte("detected_at", start_date)
            if end_date:
                query = query.lte("detected_at", end_date)

            query = query.range(offset, offset + limit - 1)
            res = query.execute()

            if res.data is not None:
                results = []
                seen_ids = set()
                for row in res.data:
                    cam_info = row.get("camera_configs") or {}
                    row_code = cam_info.get("camera_code")
                    row_name = cam_info.get("camera_name")

                    # Filter by camera_code if specified
                    if camera_code and row_code != camera_code.strip().lower():
                        continue

                    # Generate public URL if storage path exists
                    evidence_url = row.get("evidence_path")
                    if evidence_url and not evidence_url.startswith("http") and not evidence_url.startswith("/"):
                        bucket = "violation-evidence"
                        evidence_url = supabase.storage.from_(bucket).get_public_url(row["evidence_path"])

                    local_rec = capture_logger._events_by_id.get(str(row["id"]), {})
                    seen_ids.add(str(row["id"]))

                    item = ViolationEventResponse(
                        id=UUID(row["id"]),
                        camera_id=UUID(row["camera_id"]),
                        camera_code=row_code,
                        camera_name=row_name,
                        plate_number=row.get("plate_number") or local_rec.get("plate_number"),
                        reason=row.get("reason") or local_rec.get("reason"),
                        notes=row.get("notes") or local_rec.get("notes"),
                        vehicle_track_id=row["vehicle_track_id"],
                        detected_at=row["detected_at"],
                        duration_seconds=row["duration_seconds"],
                        model_used=row["model_used"],
                        inference_ms=row.get("inference_ms"),
                        evidence_path=row.get("evidence_path"),
                        evidence_image_url=evidence_url,
                        session_type=row.get("session_type"),
                        validation_status=ValidationStatus(row["validation_status"]),
                        validated_by=UUID(row["validated_by"]) if row.get("validated_by") else None,
                        validated_at=row.get("validated_at"),
                        created_at=row.get("created_at"),
                    )
                    results.append(item)

                # Merge unsynced in-memory events (e.g., still uploading in background worker)
                for ev in capture_logger.get_recent_events(limit=50):
                    if str(ev["id"]) in seen_ids:
                        continue
                    if camera_code and ev.get("camera_code") != camera_code.strip().lower():
                        continue
                    if validation_status and ev.get("validation_status") != validation_status.value:
                        continue
                    if session_type and ev.get("session_type") != session_type:
                        continue
                    results.insert(
                        0,
                        ViolationEventResponse(
                            id=UUID(ev["id"]),
                            camera_id=UUID(ev["camera_id"]),
                            camera_code=ev.get("camera_code"),
                            camera_name=ev.get("camera_name"),
                            plate_number=ev.get("plate_number"),
                            reason=ev.get("reason"),
                            notes=ev.get("notes"),
                            vehicle_track_id=ev["vehicle_track_id"],
                            detected_at=ev["detected_at"],
                            duration_seconds=ev["duration_seconds"],
                            model_used=ev["model_used"],
                            inference_ms=ev.get("inference_ms"),
                            evidence_path=ev.get("evidence_path"),
                            evidence_image_url=ev.get("evidence_url"),
                            session_type=ev.get("session_type"),
                            validation_status=ValidationStatus(ev["validation_status"]),
                            validated_by=UUID(ev["validated_by"]) if ev.get("validated_by") else None,
                            validated_at=ev.get("validated_at"),
                        ),
                    )
                return results[:limit]
        except Exception as e:
            logger.warning(f"Could not query events from Supabase ({e}). Using local cache.")

    # Fallback to local memory event log
    local_events = capture_logger.get_recent_events(limit=200)
    filtered = []
    for ev in local_events:
        if camera_code and ev.get("camera_code") != camera_code.strip().lower():
            continue
        if validation_status and ev.get("validation_status") != validation_status.value:
            continue
        if session_type and ev.get("session_type") != session_type:
            continue

        item = ViolationEventResponse(
            id=UUID(ev["id"]),
            camera_id=UUID(ev["camera_id"]),
            camera_code=ev.get("camera_code"),
            camera_name=ev.get("camera_name"),
            vehicle_track_id=ev["vehicle_track_id"],
            detected_at=ev["detected_at"],
            duration_seconds=ev["duration_seconds"],
            model_used=ev["model_used"],
            inference_ms=ev.get("inference_ms"),
            evidence_path=ev.get("evidence_path"),
            evidence_image_url=ev.get("evidence_url"),
            session_type=ev.get("session_type"),
            validation_status=ValidationStatus(ev["validation_status"]),
            validated_by=UUID(ev["validated_by"]) if ev.get("validated_by") else None,
            validated_at=ev.get("validated_at"),
        )
        filtered.append(item)

    return filtered[offset : offset + limit]


@router.get("/paginated")
def get_violation_events_paginated(
    camera_code: Optional[str] = None,
    validation_status: Optional[ValidationStatus] = None,
    session_type: Optional[str] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    limit: int = 10,
    offset: int = 0,
):
    """
    Server-side paginated endpoint returning total count and current page slice
    without capping total database records.
    """
    supabase = get_supabase_client()
    if supabase:
        try:
            # Resolve camera_id if camera_code filter is provided so count="exact" is accurate
            cam_uuid_filter = None
            if camera_code:
                cam_res = (
                    supabase.table("camera_configs")
                    .select("id")
                    .eq("camera_code", camera_code.strip().lower())
                    .limit(1)
                    .execute()
                )
                if cam_res.data and len(cam_res.data) > 0:
                    cam_uuid_filter = cam_res.data[0]["id"]

            query = supabase.table("violation_events").select(
                "*, camera_configs(camera_code, camera_name)",
                count="exact",
            ).order("detected_at", desc=True)

            if cam_uuid_filter:
                query = query.eq("camera_id", cam_uuid_filter)
            if validation_status:
                query = query.eq("validation_status", validation_status.value)
            if session_type:
                query = query.eq("session_type", session_type)
            if start_date:
                query = query.gte("detected_at", start_date)
            if end_date:
                query = query.lte("detected_at", end_date)

            query = query.range(offset, offset + limit - 1)
            res = query.execute()

            if res.data is not None:
                results = []
                for row in res.data:
                    cam_info = row.get("camera_configs") or {}
                    row_code = cam_info.get("camera_code")
                    row_name = cam_info.get("camera_name")

                    evidence_url = row.get("evidence_path")
                    if evidence_url and not evidence_url.startswith("http") and not evidence_url.startswith("/"):
                        evidence_url = supabase.storage.from_("violation-evidence").get_public_url(row["evidence_path"])

                    local_rec = capture_logger._events_by_id.get(str(row["id"]), {})
                    results.append(
                        ViolationEventResponse(
                            id=UUID(row["id"]),
                            camera_id=UUID(row["camera_id"]),
                            camera_code=row_code,
                            camera_name=row_name,
                            plate_number=row.get("plate_number") or local_rec.get("plate_number"),
                            reason=row.get("reason") or local_rec.get("reason"),
                            notes=row.get("notes") or local_rec.get("notes"),
                            vehicle_track_id=row["vehicle_track_id"],
                            detected_at=row["detected_at"],
                            duration_seconds=row["duration_seconds"],
                            model_used=row["model_used"],
                            inference_ms=row.get("inference_ms"),
                            evidence_path=row.get("evidence_path"),
                            evidence_image_url=evidence_url,
                            session_type=row.get("session_type"),
                            validation_status=ValidationStatus(row["validation_status"]),
                            validated_by=UUID(row["validated_by"]) if row.get("validated_by") else None,
                            validated_at=row.get("validated_at"),
                            created_at=row.get("created_at"),
                        )
                    )

                total_count = res.count if res.count is not None else len(results)
                return {
                    "items": results,
                    "total": int(total_count),
                    "limit": limit,
                    "offset": offset,
                }
        except Exception as e:
            logger.warning(f"Could not query paginated events from Supabase ({e}). Using local cache.")

    # Local fallback
    local_events = capture_logger.get_recent_events(limit=1000)
    filtered = []
    for ev in local_events:
        if camera_code and ev.get("camera_code") != camera_code.strip().lower():
            continue
        if validation_status and ev.get("validation_status") != validation_status.value:
            continue
        if session_type and ev.get("session_type") != session_type:
            continue

        filtered.append(
            ViolationEventResponse(
                id=UUID(ev["id"]),
                camera_id=UUID(ev["camera_id"]),
                camera_code=ev.get("camera_code"),
                camera_name=ev.get("camera_name"),
                plate_number=ev.get("plate_number"),
                reason=ev.get("reason"),
                notes=ev.get("notes"),
                vehicle_track_id=ev["vehicle_track_id"],
                detected_at=ev["detected_at"],
                duration_seconds=ev["duration_seconds"],
                model_used=ev["model_used"],
                inference_ms=ev.get("inference_ms"),
                evidence_path=ev.get("evidence_path"),
                evidence_image_url=ev.get("evidence_url"),
                session_type=ev.get("session_type"),
                validation_status=ValidationStatus(ev["validation_status"]),
                validated_by=UUID(ev["validated_by"]) if ev.get("validated_by") else None,
                validated_at=ev.get("validated_at"),
            )
        )

    return {
        "items": filtered[offset : offset + limit],
        "total": len(filtered),
        "limit": limit,
        "offset": offset,
    }


@router.get("/{event_id}", response_model=ViolationEventResponse)
def get_event_detail(event_id: str):
    """Retrieves full details of a single violation incident for validation view (/events/[id])."""
    try:
        ev_uuid = UUID(event_id)
    except ValueError:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid event UUID format.")

    supabase = get_supabase_client()
    if supabase:
        try:
            res = (
                supabase.table("violation_events")
                .select("*, camera_configs(camera_code, camera_name)")
                .eq("id", str(ev_uuid))
                .execute()
            )
            if res.data and len(res.data) > 0:
                row = res.data[0]
                cam_info = row.get("camera_configs") or {}
                evidence_url = row.get("evidence_path")
                if evidence_url and not evidence_url.startswith("http") and not evidence_url.startswith("/"):
                    evidence_url = supabase.storage.from_("violation-evidence").get_public_url(row["evidence_path"])

                local_rec = capture_logger._events_by_id.get(str(row["id"]), {})
                return ViolationEventResponse(
                    id=UUID(row["id"]),
                    camera_id=UUID(row["camera_id"]),
                    camera_code=cam_info.get("camera_code"),
                    camera_name=cam_info.get("camera_name"),
                    plate_number=row.get("plate_number") or local_rec.get("plate_number"),
                    reason=row.get("reason") or local_rec.get("reason"),
                    notes=row.get("notes") or local_rec.get("notes"),
                    vehicle_track_id=row["vehicle_track_id"],
                    detected_at=row["detected_at"],
                    duration_seconds=row["duration_seconds"],
                    model_used=row["model_used"],
                    inference_ms=row.get("inference_ms"),
                    evidence_path=row.get("evidence_path"),
                    evidence_image_url=evidence_url,
                    session_type=row.get("session_type"),
                    validation_status=ValidationStatus(row["validation_status"]),
                    validated_by=UUID(row["validated_by"]) if row.get("validated_by") else None,
                    validated_at=row.get("validated_at"),
                    created_at=row.get("created_at"),
                )
        except Exception as e:
            logger.warning(f"Error fetching event from Supabase: {e}")

    # Search local cache
    for ev in capture_logger._local_event_logs:
        if ev["id"] == str(ev_uuid):
            return ViolationEventResponse(
                id=UUID(ev["id"]),
                camera_id=UUID(ev["camera_id"]),
                camera_code=ev.get("camera_code"),
                camera_name=ev.get("camera_name"),
                vehicle_track_id=ev["vehicle_track_id"],
                detected_at=ev["detected_at"],
                duration_seconds=ev["duration_seconds"],
                model_used=ev["model_used"],
                inference_ms=ev.get("inference_ms"),
                evidence_path=ev.get("evidence_path"),
                evidence_image_url=ev.get("evidence_url"),
                session_type=ev.get("session_type"),
                validation_status=ValidationStatus(ev["validation_status"]),
                validated_by=UUID(ev["validated_by"]) if ev.get("validated_by") else None,
                validated_at=ev.get("validated_at"),
            )

    raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Violation event '{event_id}' not found.")


@router.patch("/{event_id}/validate", response_model=ViolationEventResponse)
def validate_violation_event(event_id: str, payload: ViolationEventValidateRequest):
    """
    Human-in-the-Loop review endpoint.
    Updates event status to 'Valid' (Konfirmasi) or 'Invalid' (Tolak) by Dishub operator.
    """
    try:
        ev_uuid = UUID(event_id)
    except ValueError:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid event UUID format.")

    now_iso = datetime.now(timezone.utc).isoformat()
    validated_by_str = str(payload.validated_by) if payload.validated_by else None

    # Sync in-memory record immediately (preserves plate_number, reason, notes, verifier_name during session)
    if str(ev_uuid) in capture_logger._events_by_id:
        rec = capture_logger._events_by_id[str(ev_uuid)]
        rec["validation_status"] = payload.validation_status.value
        rec["validated_at"] = now_iso
        if validated_by_str:
            rec["validated_by"] = validated_by_str
        if payload.verifier_name is not None:
            rec["verifier_name"] = payload.verifier_name
        if payload.plate_number is not None:
            rec["plate_number"] = payload.plate_number
        if payload.reason is not None:
            rec["reason"] = payload.reason
        if payload.notes is not None:
            rec["notes"] = payload.notes

    for ev in capture_logger._local_event_logs:
        if ev["id"] == str(ev_uuid):
            ev["validation_status"] = payload.validation_status.value
            ev["validated_at"] = now_iso
            if validated_by_str:
                ev["validated_by"] = validated_by_str
            if payload.verifier_name is not None:
                ev["verifier_name"] = payload.verifier_name
            if payload.plate_number is not None:
                ev["plate_number"] = payload.plate_number
            if payload.reason is not None:
                ev["reason"] = payload.reason
            if payload.notes is not None:
                ev["notes"] = payload.notes

    supabase = get_supabase_client()
    if supabase:
        try:
            core_update = {
                "validation_status": payload.validation_status.value,
                "validated_at": now_iso,
            }
            if validated_by_str:
                core_update["validated_by"] = validated_by_str

            extended_update = dict(core_update)
            if payload.verifier_name:
                extended_update["verifier_name"] = payload.verifier_name
            if payload.notes:
                extended_update["notes"] = payload.notes
            if payload.plate_number:
                extended_update["plate_number"] = payload.plate_number
            if payload.reason:
                extended_update["reason"] = payload.reason

            try:
                res = (
                    supabase.table("violation_events")
                    .update(extended_update)
                    .eq("id", str(ev_uuid))
                    .select("*, camera_configs(camera_code, camera_name)")
                    .execute()
                )
            except Exception:
                # Fallback if optional columns (notes, plate_number, reason) are not present in table DDL
                res = (
                    supabase.table("violation_events")
                    .update(core_update)
                    .eq("id", str(ev_uuid))
                    .select("*, camera_configs(camera_code, camera_name)")
                    .execute()
                )
            if res.data and len(res.data) > 0:
                row = res.data[0]
                cam_info = row.get("camera_configs") or {}
                evidence_url = row.get("evidence_path")
                if evidence_url and not evidence_url.startswith("http") and not evidence_url.startswith("/"):
                    evidence_url = supabase.storage.from_("violation-evidence").get_public_url(row["evidence_path"])

                local_rec = capture_logger._events_by_id.get(str(row["id"]), {})
                return ViolationEventResponse(
                    id=UUID(row["id"]),
                    camera_id=UUID(row["camera_id"]),
                    camera_code=cam_info.get("camera_code"),
                    camera_name=cam_info.get("camera_name"),
                    plate_number=row.get("plate_number") or local_rec.get("plate_number"),
                    reason=row.get("reason") or local_rec.get("reason"),
                    notes=row.get("notes") or local_rec.get("notes"),
                    vehicle_track_id=row["vehicle_track_id"],
                    detected_at=row["detected_at"],
                    duration_seconds=row["duration_seconds"],
                    model_used=row["model_used"],
                    inference_ms=row.get("inference_ms"),
                    evidence_path=row.get("evidence_path"),
                    evidence_image_url=evidence_url,
                    session_type=row.get("session_type"),
                    validation_status=ValidationStatus(row["validation_status"]),
                    validated_by=UUID(row["validated_by"]) if row.get("validated_by") else None,
                    validated_at=row.get("validated_at"),
                    created_at=row.get("created_at"),
                )
        except Exception as e:
            logger.error(f"Failed to update validation status in Supabase: {e}")

    # Fallback to local cache update
    for ev in capture_logger._local_event_logs:
        if ev["id"] == str(ev_uuid):
            ev["validation_status"] = payload.validation_status.value
            ev["validated_at"] = now_iso
            ev["validated_by"] = validated_by_str
            if payload.plate_number:
                ev["plate_number"] = payload.plate_number
            if payload.reason:
                ev["reason"] = payload.reason
            if payload.notes:
                ev["notes"] = payload.notes

            return ViolationEventResponse(
                id=UUID(ev["id"]),
                camera_id=UUID(ev["camera_id"]),
                camera_code=ev.get("camera_code"),
                camera_name=ev.get("camera_name"),
                plate_number=ev.get("plate_number"),
                reason=ev.get("reason"),
                notes=ev.get("notes"),
                vehicle_track_id=ev["vehicle_track_id"],
                detected_at=ev["detected_at"],
                duration_seconds=ev["duration_seconds"],
                model_used=ev["model_used"],
                inference_ms=ev.get("inference_ms"),
                evidence_path=ev.get("evidence_path"),
                evidence_image_url=ev.get("evidence_url"),
                session_type=ev.get("session_type"),
                validation_status=payload.validation_status,
                validated_by=payload.validated_by,
                validated_at=now_iso,
            )

    raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Violation event '{event_id}' not found.")


@router.get("/summary/stats", tags=["Events"])
def get_verification_kpi_stats(
    period: str = Query("today", description="Timeframe filter: today | week | month | all"),
    camera_code: Optional[str] = Query(None, description="Optional camera filter: empang | surken | balaikota"),
):
    """
    Returns integrated real-time statistics for Dashboard (/dashboard) and Verification (/events)
    filtered by dynamic timeframe: 'today' (default), 'week', 'month', or 'all'.
    """
    from datetime import datetime, timezone, timedelta
    from app.services.stream_manager import stream_manager

    now_utc = datetime.now(timezone.utc)
    # Operational calendar in Asia/Jakarta (WIB = UTC+7)
    now_wib = now_utc + timedelta(hours=7)

    period_clean = (period or "today").strip().lower()

    if period_clean == "today":
        # 00:00:00 WIB today -> converted to UTC (-7 hours)
        wib_midnight = now_wib.replace(hour=0, minute=0, second=0, microsecond=0)
        start_utc_dt = wib_midnight - timedelta(hours=7)
        period_label = "Hari Ini"
        trend_label = "Pantauan 24 jam terakhir"
    elif period_clean == "week":
        # Monday 00:00:00 WIB of current week
        monday_wib = (now_wib - timedelta(days=now_wib.weekday())).replace(
            hour=0, minute=0, second=0, microsecond=0
        )
        start_utc_dt = monday_wib - timedelta(hours=7)
        period_label = "Minggu Ini"
        trend_label = "Akumulasi 7 hari terakhir"
    elif period_clean == "month":
        # 1st of month 00:00:00 WIB
        first_day_wib = now_wib.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        start_utc_dt = first_day_wib - timedelta(hours=7)
        period_label = "Bulan Ini"
        trend_label = "Akumulasi bulan berjalan"
    else:  # "all"
        start_utc_dt = None
        period_label = "Semua Waktu"
        trend_label = "Total akumulasi riil"

    start_iso = start_utc_dt.isoformat() if start_utc_dt else None

    cam_clean = (camera_code or "").strip().lower()
    if cam_clean in ("", "all", "semua"):
        cam_clean = ""

    # 1. Telemetry from active camera workers
    active_angkot_tracks = 0
    try:
        statuses = stream_manager.get_all_statuses()
        for code_key, cam_info in statuses.items():
            if not cam_clean or code_key == cam_clean:
                active_angkot_tracks += cam_info.get("detected_vehicles_count", 0)
    except Exception:
        pass

    # 2. Local memory fallback events (for offline / test suite)
    local_events = capture_logger._local_event_logs
    if cam_clean:
        local_events = [e for e in local_events if (e.get("camera_code") or "").lower() == cam_clean]
    if start_utc_dt:
        def _is_in_period(ev):
            dt_str = ev.get("detected_at")
            if not dt_str:
                return True
            try:
                ev_dt = datetime.fromisoformat(dt_str.replace("Z", "+00:00"))
                return ev_dt >= start_utc_dt
            except Exception:
                return True
        filtered_local = [e for e in local_events if _is_in_period(e)]
    else:
        filtered_local = local_events

    local_valid = len([e for e in filtered_local if e.get("validation_status") == "Valid"])
    local_pending = len([e for e in filtered_local if e.get("validation_status") == "Pending"])
    durations = [e.get("duration_seconds", 60) for e in filtered_local if e.get("duration_seconds")]

    # Real counts when Supabase is offline (no hardcoded fake baselines)
    valid_count = local_valid
    pending_count = local_pending
    total_detected = len(filtered_local)
    avg_duration = sum(durations) / len(durations) if durations else 0.0

    # Compute average AI confidence from currently tracked vehicles if available
    from app.services.loitering_engine import loitering_engine
    conf_values = []
    for cam_states in loitering_engine.vehicle_timers.values():
        for st in cam_states.values():
            if getattr(st, "confidence", 0.0) > 0:
                conf_values.append(float(st.confidence) * 100.0)
    avg_ai_confidence = round(sum(conf_values) / len(conf_values), 1) if conf_values else 0.0

    # 3. Query Supabase PostgreSQL if online
    supabase = get_supabase_client()
    if supabase:
        try:
            target_camera_id = None
            if cam_clean:
                cam_res = (
                    supabase.table("camera_configs")
                    .select("id")
                    .eq("camera_code", cam_clean)
                    .limit(1)
                    .execute()
                )
                if cam_res.data:
                    target_camera_id = cam_res.data[0]["id"]
                else:
                    target_camera_id = "00000000-0000-0000-0000-000000000000"

            # Query Pending
            q_pending = supabase.table("violation_events").select("id, duration_seconds", count="exact").eq("validation_status", "Pending")
            if target_camera_id:
                q_pending = q_pending.eq("camera_id", target_camera_id)
            if start_iso:
                q_pending = q_pending.gte("detected_at", start_iso)
            res_pending = q_pending.execute()
            if res_pending.count is not None:
                pending_count = res_pending.count

            # Query Valid
            q_valid = supabase.table("violation_events").select("id, duration_seconds", count="exact").eq("validation_status", "Valid")
            if target_camera_id:
                q_valid = q_valid.eq("camera_id", target_camera_id)
            if start_iso:
                q_valid = q_valid.gte("detected_at", start_iso)
            res_valid = q_valid.execute()
            if res_valid.count is not None:
                valid_count = res_valid.count

            # Query All for period
            q_all = supabase.table("violation_events").select("id, duration_seconds", count="exact")
            if target_camera_id:
                q_all = q_all.eq("camera_id", target_camera_id)
            if start_iso:
                q_all = q_all.gte("detected_at", start_iso)
            res_all = q_all.execute()

            period_total_violations = res_all.count if res_all.count is not None else len(res_all.data or [])

            if res_all.data and len(res_all.data) > 0:
                all_durs = [r["duration_seconds"] for r in res_all.data if r.get("duration_seconds") is not None]
                if all_durs:
                    avg_duration = sum(all_durs) / len(all_durs)

            # Real count without hardcoded baseline (only recorded loitering violations)
            total_detected = period_total_violations

            # Real trend comparison vs yesterday for 'today' period
            if period_clean == "today" and start_utc_dt is not None:
                yesterday_start_iso = (start_utc_dt - timedelta(days=1)).isoformat()
                q_yesterday = (
                    supabase.table("violation_events")
                    .select("id", count="exact")
                    .gte("detected_at", yesterday_start_iso)
                    .lt("detected_at", start_iso)
                )
                if target_camera_id:
                    q_yesterday = q_yesterday.eq("camera_id", target_camera_id)
                res_yesterday = q_yesterday.execute()
                yesterday_count = res_yesterday.count if res_yesterday.count is not None else len(res_yesterday.data or [])
                if yesterday_count > 0:
                    diff_pct = round(((period_total_violations - yesterday_count) / yesterday_count) * 100)
                    sign = "+" if diff_pct > 0 else ""
                    trend_label = f"{sign}{diff_pct}% vs kemarin"
                elif period_total_violations > 0:
                    trend_label = f"+{period_total_violations} kasus baru hari ini"
                else:
                    trend_label = "0% vs kemarin"

        except Exception as e:
            logger.warning(f"Error reading stats from Supabase: {e}")

    return {
        "period": period_clean,
        "period_label": period_label,
        "trend_label": trend_label,
        "total_detected_today": int(total_detected),
        "valid_count": int(valid_count),
        "pending_count": int(pending_count),
        "average_duration_seconds": round(float(avg_duration), 1),
        "total_today": int(total_detected),
        "pending_today": int(pending_count),
        "valid_today": int(valid_count),
        "invalid_today": 0,
        "ai_confidence_percent": avg_ai_confidence,
        "confidence_level": "Tinggi" if avg_ai_confidence >= 80 else ("Sedang" if avg_ai_confidence > 0 else "Menunggu Deteksi"),
    }


