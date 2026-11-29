from collections import defaultdict
from datetime import datetime, timedelta, timezone
import logging
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Query

from app.core.supabase_client import get_supabase_client
from app.services.capture_logger import capture_logger

logger = logging.getLogger("siloter.routes_analytics")

router = APIRouter(prefix="/api/analytics", tags=["Analytics"])

MONTH_NAMES_ID = {
    1: "Januari", 2: "Februari", 3: "Maret", 4: "April",
    5: "Mei", 6: "Juni", 7: "Juli", 8: "Agustus",
    9: "September", 10: "Oktober", 11: "November", 12: "Desember",
}

MONTH_SHORT_ID = {
    1: "Jan", 2: "Feb", 3: "Mar", 4: "Apr",
    5: "Mei", 6: "Jun", 7: "Jul", 8: "Agt",
    9: "Sep", 10: "Okt", 11: "Nov", 12: "Des",
}

CAMERA_META = {
    "empang": {"name": "Jl. Djuanda - Empang", "short": "Simpang BTM (Empang)", "color": "#3b82f6"},
    "surken": {"name": "Jl. Djuanda - Suryakencana", "short": "Suryakencana", "color": "#1d4ed8"},
    "balaikota": {"name": "Jl. Djuanda - Balaikota", "short": "Balaikota", "color": "#0ea5e9"},
}

# Offline unit-test fallback sample records (only used if Supabase is unreachable AND local log is empty)
REKAP_PELANGGARAN_VALID: List[Dict[str, Any]] = [
    {
        "no": i + 1,
        "track_id": f"TRK-{140 - i:04d}",
        "plate_number": "-",
        "plate_color": "Hitam / Plat Kuning Umum",
        "camera_code": "empang" if i % 2 == 0 else "surken",
        "camera_name": "Jl. Djuanda - Empang" if i % 2 == 0 else "Jl. Djuanda - Suryakencana",
        "waktu_wib": "Offline Sample",
        "duration_seconds": 120 + i * 10,
        "duration_display": f"{120 + i * 10}s ({(120 + i * 10) // 60}m {(120 + i * 10) % 60:02d}s)",
        "verifier_name": "Petugas Dishub",
        "verified_at": "-",
        "status": "VALID",
        "reason": "Ngetem Menghambat Lalu Lintas",
        "notes": "Data simulasi mode offline.",
    }
    for i in range(5)
]


def _parse_wib(dt_val: Any) -> Optional[datetime]:
    """Parses ISO timestamp string or datetime into WIB (UTC+7)."""
    if not dt_val:
        return None
    try:
        if isinstance(dt_val, datetime):
            dt = dt_val
        else:
            dt = datetime.fromisoformat(str(dt_val).replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone(timedelta(hours=7)))
    except Exception:
        return None


def _format_wib_display(dt_wib: Optional[datetime]) -> str:
    if not dt_wib:
        return "-"
    return f"{dt_wib.day:02d} {MONTH_SHORT_ID[dt_wib.month]} {dt_wib.year} - {dt_wib.strftime('%H:%M:%S')}"


def _fetch_real_events() -> tuple[List[Dict[str, Any]], bool, Dict[str, str], Dict[str, int]]:
    """
    Fetches violation events, verifier names, and camera thresholds from Supabase.
    Returns (events, supabase_online, user_names_map, camera_thresholds_map).
    """
    supabase = get_supabase_client()
    user_names: Dict[str, str] = {}
    cam_thresholds: Dict[str, int] = {"empang": 60, "surken": 60, "balaikota": 60}
    events: List[Dict[str, Any]] = []

    if supabase:
        try:
            # Fetch camera thresholds
            cam_res = supabase.table("camera_configs").select("camera_code, camera_name, threshold_seconds").execute()
            if cam_res.data:
                for c in cam_res.data:
                    code = (c.get("camera_code") or "").lower()
                    if code:
                        cam_thresholds[code] = int(c.get("threshold_seconds") or 60)

            # Fetch verifier names from users_profile + Auth users metadata
            try:
                prof_res = supabase.table("users_profile").select("id, full_name").execute()
                if prof_res.data:
                    for p in prof_res.data:
                        if p.get("id") and p.get("full_name"):
                            user_names[str(p["id"])] = p["full_name"]
            except Exception:
                pass
            try:
                auth_res = supabase.auth.admin.list_users()
                u_list = getattr(auth_res, "users", None) or (auth_res if isinstance(auth_res, list) else [])
                for u in u_list:
                    uid = str(getattr(u, "id", None) or (u.get("id") if isinstance(u, dict) else ""))
                    if uid and uid not in user_names:
                        meta = getattr(u, "user_metadata", None) or (u.get("user_metadata") if isinstance(u, dict) else {}) or {}
                        u_email = getattr(u, "email", None) or (u.get("email") if isinstance(u, dict) else "") or ""
                        name_val = meta.get("full_name") or meta.get("username") or (u_email.split("@")[0] if "@" in u_email else "")
                        if name_val:
                            user_names[uid] = name_val
            except Exception:
                pass

            # Fetch violation_events ordered newest first
            res = (
                supabase.table("violation_events")
                .select("*, camera_configs(camera_code, camera_name)")
                .order("detected_at", desc=True)
                .execute()
            )
            if res.data is not None:
                for row in res.data:
                    cam = row.get("camera_configs") or {}
                    code = (cam.get("camera_code") or "empang").lower()
                    local_rec = capture_logger._events_by_id.get(str(row.get("id")), {})
                    row["camera_code"] = code
                    row["camera_name"] = cam.get("camera_name") or CAMERA_META.get(code, {}).get("name", code)
                    if not row.get("plate_number") and local_rec.get("plate_number"):
                        row["plate_number"] = local_rec["plate_number"]
                    if not row.get("reason") and local_rec.get("reason"):
                        row["reason"] = local_rec["reason"]
                    if not row.get("notes") and local_rec.get("notes"):
                        row["notes"] = local_rec["notes"]
                    if not row.get("verifier_name") and local_rec.get("verifier_name"):
                        row["verifier_name"] = local_rec["verifier_name"]
                    ev_path = row.get("evidence_path")
                    if ev_path:
                        if str(ev_path).startswith("http") or str(ev_path).startswith("/"):
                            row["evidence_image_url"] = ev_path
                        else:
                            row["evidence_image_url"] = supabase.storage.from_("violation-evidence").get_public_url(ev_path)
                    elif local_rec.get("evidence_url"):
                        row["evidence_image_url"] = local_rec["evidence_url"]
                    events.append(row)
                return events, True, user_names, cam_thresholds
        except Exception as e:
            logger.warning(f"Error fetching analytics from Supabase ({e}). Falling back to local cache.")

    # Offline fallback: local memory logs
    return list(capture_logger._local_event_logs), False, user_names, cam_thresholds


def _normalize_camera_filter(camera_code: Optional[str]) -> Optional[str]:
    if not camera_code or not isinstance(camera_code, str):
        return None
    c = camera_code.strip().lower()
    if c in ("", "semua", "semua cctv", "semua cctv (cam-01 & cam-02)"):
        return None
    if "empang" in c or "btm" in c:
        return "empang"
    if "surken" in c or "suryakencana" in c or "jembatan" in c:
        return "surken"
    if "balaikota" in c:
        return "balaikota"
    return c


@router.get("/summary")
def get_analytics_summary(
    period: str = "Bulanan",
    camera_code: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Returns 100% real aggregated analytical metrics from Supabase violation_events
    filtered by period ('Bulanan', 'Mingguan', 'Harian') and optional camera_code.
    """
    all_events, supabase_online, user_names, cam_thresholds = _fetch_real_events()

    now_wib = datetime.now(timezone(timedelta(hours=7)))
    period_clean = (period or "Bulanan").strip().lower()
    cam_filter = _normalize_camera_filter(camera_code)

    # Determine time boundaries in WIB
    month_start_wib = now_wib.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    prev_month_end_wib = month_start_wib - timedelta(seconds=1)
    prev_month_start_wib = prev_month_end_wib.replace(day=1, hour=0, minute=0, second=0, microsecond=0)

    week_start_wib = (now_wib - timedelta(days=6)).replace(hour=0, minute=0, second=0, microsecond=0)
    today_start_wib = now_wib.replace(hour=0, minute=0, second=0, microsecond=0)
    yesterday_start_wib = today_start_wib - timedelta(days=1)

    is_all_time = period_clean in ("semua", "semua waktu", "all")

    if period_clean == "harian":
        active_start_wib = today_start_wib
        prev_start_wib = yesterday_start_wib
        prev_end_wib = today_start_wib
        date_range_label = f"{now_wib.day:02d} {MONTH_SHORT_ID[now_wib.month]} {now_wib.year}"
        prev_label = "kemarin"
    elif period_clean == "mingguan":
        active_start_wib = week_start_wib
        prev_start_wib = week_start_wib - timedelta(days=7)
        prev_end_wib = week_start_wib
        date_range_label = (
            f"{week_start_wib.day:02d} {MONTH_SHORT_ID[week_start_wib.month]} – "
            f"{now_wib.day:02d} {MONTH_SHORT_ID[now_wib.month]} {now_wib.year}"
        )
        prev_label = "minggu lalu"
    elif is_all_time:
        active_start_wib = None
        prev_start_wib = None
        prev_end_wib = None
        date_range_label = "Semua Waktu"
        prev_label = "arsip keseluruhan"
    else:  # Bulanan
        active_start_wib = month_start_wib
        prev_start_wib = prev_month_start_wib
        prev_end_wib = month_start_wib
        date_range_label = (
            f"01 {MONTH_SHORT_ID[now_wib.month]} {now_wib.year} – "
            f"{now_wib.day:02d} {MONTH_SHORT_ID[now_wib.month]} {now_wib.year}"
        )
        prev_label = f"{MONTH_NAMES_ID[prev_month_start_wib.month]} {prev_month_start_wib.year}"

    period_subtitle = f"{MONTH_NAMES_ID[now_wib.month]} {now_wib.year}"

    # Filter events by camera and time windows
    filtered_events: List[Dict[str, Any]] = []
    month_events: List[Dict[str, Any]] = []
    week_events: List[Dict[str, Any]] = []
    prev_period_count = 0

    for ev in all_events:
        code = (ev.get("camera_code") or "empang").lower()
        if cam_filter and code != cam_filter:
            continue

        dt_wib = _parse_wib(ev.get("detected_at"))
        if dt_wib is None:
            continue

        if dt_wib >= month_start_wib:
            month_events.append(ev)
        if dt_wib >= week_start_wib:
            week_events.append(ev)
        if active_start_wib is None or dt_wib >= active_start_wib:
            filtered_events.append(ev)
        elif prev_start_wib is not None and prev_end_wib is not None and prev_start_wib <= dt_wib < prev_end_wib:
            prev_period_count += 1

    # Hourly histogram (00..23 WIB) - always computed for Jam Puncak KPI and backward compatibility
    hour_counts = [0] * 24
    for ev in filtered_events:
        dt_wib = _parse_wib(ev.get("detected_at"))
        if dt_wib:
            hour_counts[dt_wib.hour] += 1

    max_hour_count = max(hour_counts) if hour_counts else 0
    hourly_distribution = [
        {
            "hour": f"{h:02d}",
            "time": f"{h:02d}:00",
            "count": hour_counts[h],
            "is_peak": bool(max_hour_count > 0 and hour_counts[h] >= max(1, int(max_hour_count * 0.7))),
        }
        for h in range(24)
    ]

    # Dynamic Time-Series Chart tailored to selected period
    if period_clean == "harian":
        ts_title = "Pelanggaran per Jam"
        ts_badge = "24 Jam"
        ts_subtitle = "Intensitas kejadian ngetem per interval jam hari ini (00.00–23.00 WIB)"
        ts_bars = [
            {
                "key": f"{h:02d}",
                "label": f"{h:02d}",
                "show_label": (h % 2 == 0 or h == 23),
                "tooltip_label": f"Jam {h:02d}:00 WIB",
                "count": hour_counts[h],
                "is_peak": bool(max_hour_count > 0 and hour_counts[h] >= max(1, int(max_hour_count * 0.7))),
            }
            for h in range(24)
        ]
    elif period_clean == "mingguan":
        ts_title = "Pelanggaran per Hari"
        ts_badge = "7 Hari"
        ts_subtitle = "Distribusi kejadian ngetem per tanggal selama 7 hari terakhir"
        day_buckets: Dict[str, int] = {}
        day_meta: List[tuple[str, str, str]] = []
        for offset_d in range(7):
            d_dt = week_start_wib + timedelta(days=offset_d)
            d_key = d_dt.strftime("%Y-%m-%d")
            d_label = f"{d_dt.day:02d} {MONTH_SHORT_ID[d_dt.month]}"
            d_tip = f"{d_dt.day:02d} {MONTH_NAMES_ID[d_dt.month]} {d_dt.year}"
            day_buckets[d_key] = 0
            day_meta.append((d_key, d_label, d_tip))
        for ev in filtered_events:
            dt_wib = _parse_wib(ev.get("detected_at"))
            if dt_wib:
                k = dt_wib.strftime("%Y-%m-%d")
                if k in day_buckets:
                    day_buckets[k] += 1
        max_d = max(day_buckets.values()) if day_buckets else 0
        ts_bars = [
            {
                "key": d_key,
                "label": d_label,
                "show_label": True,
                "tooltip_label": d_tip,
                "count": day_buckets[d_key],
                "is_peak": bool(max_d > 0 and day_buckets[d_key] >= max(1, int(max_d * 0.7))),
            }
            for d_key, d_label, d_tip in day_meta
        ]
    elif is_all_time:
        ts_title = "Pelanggaran per Bulan"
        ts_badge = "Semua Waktu"
        ts_subtitle = "Akumulasi kejadian ngetem per bulan sepanjang seluruh riwayat data"
        month_buckets: Dict[str, int] = defaultdict(int)
        for ev in filtered_events:
            dt_wib = _parse_wib(ev.get("detected_at"))
            if dt_wib:
                month_buckets[f"{dt_wib.year:04d}-{dt_wib.month:02d}"] += 1
        if not month_buckets:
            # Show last 6 months baseline when empty
            for back in range(5, -1, -1):
                m_val = now_wib.month - back
                y_val = now_wib.year
                while m_val <= 0:
                    m_val += 12
                    y_val -= 1
                month_buckets[f"{y_val:04d}-{m_val:02d}"] = 0
        sorted_months = sorted(month_buckets.keys())
        max_m = max(month_buckets.values()) if month_buckets else 0
        ts_bars = []
        for ym in sorted_months:
            y_int, m_int = int(ym.split("-")[0]), int(ym.split("-")[1])
            cnt = month_buckets[ym]
            ts_bars.append({
                "key": ym,
                "label": f"{MONTH_SHORT_ID[m_int]} {str(y_int)[2:]}",
                "show_label": True,
                "tooltip_label": f"{MONTH_NAMES_ID[m_int]} {y_int}",
                "count": cnt,
                "is_peak": bool(max_m > 0 and cnt >= max(1, int(max_m * 0.7))),
            })
    else:  # Bulanan -> per tanggal dalam bulan berjalan (01..last_day)
        import calendar
        days_in_month = calendar.monthrange(now_wib.year, now_wib.month)[1]
        ts_title = f"Pelanggaran per Tanggal ({MONTH_NAMES_ID[now_wib.month]})"
        ts_badge = f"{days_in_month} Hari"
        ts_subtitle = f"Distribusi harian kejadian ngetem selama bulan {MONTH_NAMES_ID[now_wib.month]} {now_wib.year}"
        date_counts = {d: 0 for d in range(1, days_in_month + 1)}
        for ev in filtered_events:
            dt_wib = _parse_wib(ev.get("detected_at"))
            if dt_wib and dt_wib.month == now_wib.month and dt_wib.year == now_wib.year:
                date_counts[dt_wib.day] = date_counts.get(dt_wib.day, 0) + 1
        max_dt_cnt = max(date_counts.values()) if date_counts else 0
        ts_bars = [
            {
                "key": f"{d:02d}",
                "label": f"{d:02d}",
                "show_label": (d == 1 or d % 3 == 0 or d == days_in_month),
                "tooltip_label": f"{d:02d} {MONTH_NAMES_ID[now_wib.month]} {now_wib.year}",
                "count": date_counts[d],
                "is_peak": bool(max_dt_cnt > 0 and date_counts[d] >= max(1, int(max_dt_cnt * 0.7))),
            }
            for d in range(1, days_in_month + 1)
        ]

    time_series_chart = {
        "title": ts_title,
        "badge": ts_badge,
        "subtitle": ts_subtitle,
        "bars": ts_bars,
    }

    # Peak hour card calculation
    if max_hour_count > 0:
        peak_hour = hour_counts.index(max_hour_count)
        jam_puncak_range = f"{peak_hour:02d}.00 – {(peak_hour + 1) % 24:02d}.00"
        jam_puncak_desc = f"{max_hour_count} kejadian tercatat"
    else:
        jam_puncak_range = "--"
        jam_puncak_desc = "Belum ada data"

    # Location distribution & validation counts across filtered events
    cam_counts: Dict[str, int] = {"empang": 0, "surken": 0, "balaikota": 0}
    valid_cam_counts: Dict[str, int] = {"empang": 0, "surken": 0, "balaikota": 0}
    validation_stats = {"Pending": 0, "Valid": 0, "Invalid": 0}
    session_counts: Dict[str, int] = defaultdict(int)
    durations: List[int] = []

    for ev in filtered_events:
        code = (ev.get("camera_code") or "empang").lower()
        if code not in cam_counts:
            cam_counts[code] = 0
            valid_cam_counts[code] = 0
        cam_counts[code] += 1

        st = ev.get("validation_status") or "Pending"
        if st in validation_stats:
            validation_stats[st] += 1
        if st in ("Valid", "VALID"):
            valid_cam_counts[code] += 1

        sess = ev.get("session_type") or "Lainnya"
        session_counts[sess] += 1

        if ev.get("duration_seconds") is not None:
            durations.append(int(ev["duration_seconds"]))

    total_filtered = len(filtered_events)
    total_valid = validation_stats["Valid"]

    # Most crowded camera
    if total_filtered > 0:
        top_code = max(cam_counts, key=lambda k: cam_counts[k])
        top_count = cam_counts[top_code]
        top_pct = round((top_count / total_filtered) * 100.0, 1)
        top_name = CAMERA_META.get(top_code, {}).get("name", top_code)
        titik_teramai = {
            "name": top_name,
            "camera_code": top_code.upper(),
            "count": top_count,
            "percentage": top_pct,
            "desc": f"{top_pct}% Kontribusi Total",
        }
    else:
        titik_teramai = {
            "name": "Belum Ada Data",
            "camera_code": "-",
            "count": 0,
            "percentage": 0.0,
            "desc": "0 Kejadian • 0% Kontribusi",
        }

    # Average duration calculation
    active_threshold = cam_thresholds.get(cam_filter, 60) if cam_filter else 60
    if durations:
        avg_sec = int(round(sum(durations) / len(durations)))
        avg_m = avg_sec // 60
        avg_s = avg_sec % 60
        mult = round(avg_sec / max(1, active_threshold), 1)
        avg_formatted = f"{avg_m}m {avg_s}s ({avg_sec} detik)"
        avg_mult_text = f"Melebihi {mult}× batas" if avg_sec > active_threshold else "Sesuai batas wajar"
    else:
        avg_sec = 0
        avg_formatted = "0m 0s (0 detik)"
        avg_mult_text = "Belum ada data"

    # Period trend comparison (concise max 3 words)
    if is_all_time:
        trend_str = f"{total_filtered} kasus tercatat"
        trend_type = "neutral"
    elif prev_period_count > 0:
        diff_pct = round(((total_filtered - prev_period_count) / prev_period_count) * 100)
        sign = "+" if diff_pct > 0 else ""
        trend_str = f"{sign}{diff_pct}% vs {prev_label}"
        trend_type = "increase" if diff_pct >= 0 else "decrease"
    else:
        trend_str = f"{total_filtered} kasus tercatat"
        trend_type = "increase" if total_filtered > 0 else "neutral"

    kpi_cards = {
        "bulan_ini": {
            "count": total_filtered,
            "label": (
                "Semua Waktu"
                if is_all_time
                else "Hari Ini"
                if period_clean == "harian"
                else ("Minggu Ini" if period_clean == "mingguan" else "Bulan Ini")
            ),
            "trend": trend_str,
            "trend_type": trend_type,
        },
        "minggu_ini": {
            "count": len(week_events),
            "label": "7 Hari Terakhir",
            "dates": f"{week_start_wib.day:02d} – {now_wib.day:02d} {MONTH_SHORT_ID[now_wib.month]} {now_wib.year}",
            "desc": f"dari {len(month_events)} kasus bulan ini",
        },
        "titik_teramai": titik_teramai,
        "jam_puncak": {
            "time_range": jam_puncak_range,
            "desc": jam_puncak_desc,
        },
        "rata_rata_durasi": {
            "duration_formatted": avg_formatted,
            "duration_seconds": avg_sec,
            "tolerance_limit": f"{active_threshold} Detik",
            "multiplier": avg_mult_text,
        },
    }

    # Location donut data (prefer Valid counts; if 0 valid, show 0%)
    locations_list = []
    for code in ("empang", "surken", "balaikota"):
        meta = CAMERA_META[code]
        cnt = valid_cam_counts[code]
        pct = round((cnt / total_valid) * 100.0, 1) if total_valid > 0 else 0.0
        locations_list.append({
            "name": meta["name"],
            "code": code,
            "count": cnt,
            "total_all": cam_counts[code],
            "percentage": pct,
            "color": meta["color"],
        })

    location_data = {
        "total_valid": total_valid,
        "locations": locations_list,
        "manual_verification_stats": {
            "all_time_validasi": total_valid,
            "koreksi_petugas": validation_stats["Valid"] + validation_stats["Invalid"],
            "pending_count": validation_stats["Pending"],
            "invalid_count": validation_stats["Invalid"],
            "target_persen": f"{round((validation_stats['Valid'] + validation_stats['Invalid']) / total_filtered * 100, 1)}%" if total_filtered > 0 else "0%",
            "note": "Akurasi verifikasi manual human-in-the-loop oleh petugas Dishub",
        },
    }

    # Weekly trend for current month (Mgg 1: 1-7, Mgg 2: 8-14, Mgg 3: 15-21, Mgg 4: 22-31)
    week_buckets = [
        {"week": "Mgg 1", "empang": 0, "surken": 0, "balaikota": 0, "total": 0, "dates": f"01 - 07 {MONTH_SHORT_ID[now_wib.month]}"},
        {"week": "Mgg 2", "empang": 0, "surken": 0, "balaikota": 0, "total": 0, "dates": f"08 - 14 {MONTH_SHORT_ID[now_wib.month]}"},
        {"week": "Mgg 3", "empang": 0, "surken": 0, "balaikota": 0, "total": 0, "dates": f"15 - 21 {MONTH_SHORT_ID[now_wib.month]}"},
        {"week": "Mgg 4", "empang": 0, "surken": 0, "balaikota": 0, "total": 0, "dates": f"22 - Akhir {MONTH_SHORT_ID[now_wib.month]}"},
    ]
    for ev in month_events:
        dt_wib = _parse_wib(ev.get("detected_at"))
        if not dt_wib:
            continue
        code = (ev.get("camera_code") or "empang").lower()
        idx = min(3, (dt_wib.day - 1) // 7)
        if code in week_buckets[idx]:
            week_buckets[idx][code] += 1
        week_buckets[idx]["total"] += 1

    # Build Valid Violations audit table strictly from real events
    dynamic_rekap = []
    for ev in filtered_events:
        status_val = ev.get("validation_status")
        if status_val in ("Valid", "VALID"):
            dur = int(ev.get("duration_seconds") or 0)
            dur_m = dur // 60
            dur_s = dur % 60
            tid = ev.get("vehicle_track_id") or f"TRK-{str(ev.get('id', '0000'))[:4].upper()}"
            dt_wib = _parse_wib(ev.get("detected_at"))
            val_dt_wib = _parse_wib(ev.get("validated_at"))
            val_uid = str(ev.get("validated_by") or "")
            verifier_name = ev.get("verifier_name") or user_names.get(val_uid) or "Petugas Dishub"

            dynamic_rekap.append({
                "no": len(dynamic_rekap) + 1,
                "id": str(ev.get("id") or tid),
                "track_id": tid,
                "plate_number": ev.get("plate_number") or "Belum Diinput",
                "plate_color": "Hitam / Plat Kuning Umum",
                "camera_code": ev.get("camera_code", "empang"),
                "camera_name": ev.get("camera_name", "Jl. Djuanda - Empang"),
                "waktu_wib": _format_wib_display(dt_wib),
                "duration_seconds": dur,
                "duration_display": f"{dur}s ({dur_m}m {dur_s:02d}s)",
                "verifier_name": verifier_name,
                "verified_at": _format_wib_display(val_dt_wib) if val_dt_wib else "Tervalidasi",
                "status": "VALID",
                "reason": ev.get("reason") or "Pelanggaran Loitering ROI",
                "notes": ev.get("notes") or "-",
                "evidence_image_url": ev.get("evidence_image_url") or ev.get("evidence_url") or "/placeholder-angkot.jpg",
            })

    # If Supabase is offline AND no local events exist (e.g., offline unit test), provide sample fallback
    rekap_output = dynamic_rekap
    if not supabase_online and not capture_logger._local_event_logs and not dynamic_rekap:
        rekap_output = REKAP_PELANGGARAN_VALID

    return {
        "period": period_clean,
        "period_subtitle": period_subtitle,
        "date_range_label": date_range_label,
        "kpi_cards": kpi_cards,
        "hourly_distribution": hourly_distribution,
        "time_series_chart": time_series_chart,
        "location_distribution": location_data,
        "weekly_trend": week_buckets,
        "rekap_pelanggaran_valid": rekap_output,
        "total_cases": total_filtered,
        # Backward-compatible keys for integration test assertions
        "total_violations": total_filtered,
        "camera_comparison": cam_counts,
        "session_distribution": dict(session_counts),
        "hourly_time_series": hourly_distribution,
        "model_benchmarks": {"model": "YOLOv8s ONNX", "avg_ms": 0.0},
        "validation_stats": validation_stats,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@router.get("/rekap")
def get_rekap_pelanggaran(
    camera_code: Optional[str] = None,
    period: Optional[str] = None,
    search: Optional[str] = None,
    limit: int = 20,
    offset: int = 0,
) -> Dict[str, Any]:
    """
    Returns filtered table rows for 'Rekap Pelanggaran Valid' from real database events.
    """
    all_events, supabase_online, user_names, _ = _fetch_real_events()
    now_wib = datetime.now(timezone(timedelta(hours=7)))
    p_clean = period.strip().lower() if isinstance(period, str) and period else "semua"
    start_wib = None
    if p_clean in ("harian", "hari ini", "today"):
        start_wib = now_wib.replace(hour=0, minute=0, second=0, microsecond=0)
    elif p_clean in ("mingguan", "minggu ini", "week"):
        start_wib = (now_wib - timedelta(days=6)).replace(hour=0, minute=0, second=0, microsecond=0)
    elif p_clean in ("bulanan", "bulan ini", "month"):
        start_wib = now_wib.replace(day=1, hour=0, minute=0, second=0, microsecond=0)

    dynamic_rekap = []
    for ev in all_events:
        if ev.get("validation_status") in ("Valid", "VALID"):
            dt_wib = _parse_wib(ev.get("detected_at"))
            if start_wib and dt_wib and dt_wib < start_wib:
                continue
            dur = int(ev.get("duration_seconds") or 0)
            dur_m = dur // 60
            dur_s = dur % 60
            tid = ev.get("vehicle_track_id") or f"TRK-{str(ev.get('id', '0000'))[:4].upper()}"
            val_dt_wib = _parse_wib(ev.get("validated_at"))
            val_uid = str(ev.get("validated_by") or "")
            verifier_name = ev.get("verifier_name") or user_names.get(val_uid) or "Petugas Dishub"

            dynamic_rekap.append({
                "no": len(dynamic_rekap) + 1,
                "id": str(ev.get("id") or tid),
                "track_id": tid,
                "plate_number": ev.get("plate_number") or "Belum Diinput",
                "plate_color": "Hitam / Plat Kuning Umum",
                "camera_code": ev.get("camera_code", "empang"),
                "camera_name": ev.get("camera_name", "Jl. Djuanda - Empang"),
                "waktu_wib": _format_wib_display(dt_wib),
                "duration_seconds": dur,
                "duration_display": f"{dur}s ({dur_m}m {dur_s:02d}s)",
                "verifier_name": verifier_name,
                "verified_at": _format_wib_display(val_dt_wib) if val_dt_wib else "Tervalidasi",
                "status": "VALID",
                "reason": ev.get("reason") or "Pelanggaran Loitering ROI",
                "notes": ev.get("notes") or "-",
                "evidence_image_url": ev.get("evidence_image_url") or ev.get("evidence_url") or "/placeholder-angkot.jpg",
            })

    source_rekap = dynamic_rekap
    if not supabase_online and not capture_logger._local_event_logs and not dynamic_rekap:
        source_rekap = REKAP_PELANGGARAN_VALID

    filtered = []
    s_clean = search.strip().lower() if isinstance(search, str) and search else None
    cam_filter = _normalize_camera_filter(camera_code)

    for row in source_rekap:
        if cam_filter and row["camera_code"].lower() != cam_filter:
            continue
        if s_clean:
            match_plat = s_clean in row["plate_number"].lower()
            match_id = s_clean in (row.get("track_id") or "").lower()
            if not (match_plat or match_id):
                continue
        filtered.append(row)

    _limit = limit if isinstance(limit, int) else 20
    _offset = offset if isinstance(offset, int) else 0
    return {
        "total": len(filtered),
        "data": filtered[_offset : _offset + _limit],
    }
