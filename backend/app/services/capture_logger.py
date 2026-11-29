from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import datetime, timezone
from enum import Enum
import logging
from pathlib import Path
import queue
import threading
import time
from typing import Any, Dict, List, Optional, Tuple
import uuid

import cv2
import numpy as np

from app.core.config import settings, BASE_DIR
from app.core.supabase_client import get_supabase_client
from app.api.websocket import connection_manager
from app.schemas.payload_schemas import ValidationStatus

logger = logging.getLogger("siloter.capture_logger")


def determine_session_type(dt: Optional[datetime] = None) -> str:
    """
    Classifies traffic monitoring time into operational analytical sessions:
    - Akhir Pekan: Saturday & Sunday
    - Rush Hour Pagi: Monday - Friday, 06:00 - 09:59
    - Off-Peak Siang: Monday - Friday, 10:00 - 15:59
    - Rush Hour Sore: Monday - Friday, 16:00 - 20:59
    - Off-Peak Malam: Monday - Friday, 21:00 - 05:59
    """
    now = dt or datetime.now(timezone.utc)

    # Check weekday: 5 = Saturday, 6 = Sunday
    if now.weekday() in (5, 6):
        return "Akhir Pekan"

    hour = now.hour
    if 6 <= hour < 10:
        return "Rush Hour Pagi"
    elif 10 <= hour < 16:
        return "Off-Peak Siang"
    elif 16 <= hour < 21:
        return "Rush Hour Sore"
    else:
        return "Off-Peak Malam"


class EventProcessingStatus(str, Enum):
    QUEUED = "queued"
    PROCESSING = "processing"
    COMPLETED = "completed"
    FAILED = "failed"


@dataclass
class EventTask:
    event_id: str
    camera_code: str
    camera_name: str
    camera_uuid: str
    vehicle_track_id: str
    bbox: List[float]
    frame: np.ndarray
    duration_seconds: int
    threshold_seconds: int
    model_used: str
    inference_ms: float
    session_type: str
    timestamp: datetime
    status: EventProcessingStatus = EventProcessingStatus.QUEUED
    evidence_path: str = ""
    evidence_url: str = ""
    retries: int = 0
    completed_event: threading.Event = field(default_factory=threading.Event)
    error_message: Optional[str] = None


class CaptureLoggerService:
    """
    Asynchronous Evidence Capture, Cloud Storage Upload, Database Logging, and Alert Broadcasting Service.
    Enforces Single-Capture locking per loitering cycle (AGENTS.md Rule 11).
    Decouples blocking I/O (CLAHE enhancement, JPEG encoding, Supabase upload, and PostgreSQL inserts)
    into a dedicated background worker queue, guaranteeing sub-5ms return time for the AI inference loop.
    """

    def __init__(self):
        self.captures_dir = BASE_DIR / "static" / "captures"
        self.captures_dir.mkdir(parents=True, exist_ok=True)
        # In-memory event log cache for offline development/testing
        self._local_event_logs: List[Dict[str, Any]] = []
        # Event dictionary index: event_id -> event_record
        self._events_by_id: Dict[str, Dict[str, Any]] = {}
        # Cache camera UUIDs: camera_code -> UUID string
        self._camera_uuid_cache: Dict[str, str] = {}
        # Anti-duplication lock: (camera_code, track_id) -> (monotonic_ts, event_record)
        self._recent_track_captures: Dict[Tuple[str, str], Tuple[float, Dict[str, Any]]] = {}
        self._track_dedup_seconds: float = 120.0
        self._lock = threading.Lock()

        # Thread pool for lightweight async DB updates (e.g. heartbeat durations)
        self._executor = ThreadPoolExecutor(max_workers=2, thread_name_prefix="CaptureLoggerDB")

        # Asynchronous Event Processing Queue
        self._event_queue: queue.Queue = queue.Queue(maxsize=200)
        self._tasks_by_id: Dict[str, EventTask] = {}
        self._stop_event = threading.Event()
        self._worker_thread = threading.Thread(
            target=self._event_worker_loop,
            name="EventProcessingWorker",
            daemon=True,
        )
        self._worker_thread.start()
        logger.info("Asynchronous EventProcessingWorker thread started.")

    def shutdown(self) -> None:
        """Gracefully stops background worker and thread pool."""
        self._stop_event.set()
        self._event_queue.put(None)
        self._worker_thread.join(timeout=3.0)
        self._executor.shutdown(wait=False)
        logger.info("CaptureLoggerService background workers stopped.")

    def get_or_create_camera_uuid(self, camera_code: str) -> str:
        """Retrieves camera UUID from deterministic cache without blocking the AI inference path."""
        code = camera_code.strip().lower()
        if code in self._camera_uuid_cache:
            return self._camera_uuid_cache[code]

        # Deterministic UUID provides 0ms non-blocking camera UUID resolution
        deterministic_uuid = str(uuid.uuid5(uuid.NAMESPACE_DNS, f"siloter.camera.{code}"))
        self._camera_uuid_cache[code] = deterministic_uuid
        return deterministic_uuid

    # ==========================================================================
    # 1. IMAGE ENHANCEMENT & WATERMARKING
    # ==========================================================================

    @staticmethod
    def enhance_crop(crop: np.ndarray) -> np.ndarray:
        """
        Enhances cropped vehicle image using CLAHE on luminance channel,
        bilateral filter for compression noise removal, and subtle unsharp masking for edge crispness.
        """
        if crop.size == 0 or crop.shape[0] < 5 or crop.shape[1] < 5:
            return crop

        try:
            # 1. Bilateral Filter: Smooth HLS compression artifacts while keeping edges sharp
            denoised = cv2.bilateralFilter(crop, d=7, sigmaColor=50, sigmaSpace=50)

            # 2. CLAHE in LAB color space
            lab = cv2.cvtColor(denoised, cv2.COLOR_BGR2LAB)
            l_channel, a_channel, b_channel = cv2.split(lab)
            clahe = cv2.createCLAHE(clipLimit=2.2, tileGridSize=(8, 8))
            enhanced_l = clahe.apply(l_channel)
            merged_lab = cv2.merge((enhanced_l, a_channel, b_channel))
            enhanced_bgr = cv2.cvtColor(merged_lab, cv2.COLOR_LAB2BGR)

            # 3. Subtle Unsharp Masking for crisp stickers, lettering, and plate contours
            gaussian = cv2.GaussianBlur(enhanced_bgr, (0, 0), 2.0)
            sharpened = cv2.addWeighted(enhanced_bgr, 1.25, gaussian, -0.25, 0)
            return sharpened
        except Exception:
            return crop

    def apply_picture_in_picture_zoom(
        self,
        frame: np.ndarray,
        bbox: List[float],
        track_id: str = "",
    ) -> np.ndarray:
        """
        Overlays an enhanced zoomed-in Picture-in-Picture (PIP) inset of the target vehicle
        in the top-right corner of the full frame to maintain legal spatial context and high-res vehicle detail.
        """
        if not bbox or len(bbox) < 4:
            return frame

        canvas = frame.copy()
        h, w = canvas.shape[:2]

        x1, y1, x2, y2 = bbox
        bw = max(10.0, x2 - x1)
        bh = max(10.0, y2 - y1)

        # Pad 20% on all sides for vehicle visual breathing room
        pad_x = int(bw * 0.20)
        pad_y = int(bh * 0.20)
        crop_x1 = max(0, int(x1 - pad_x))
        crop_y1 = max(0, int(y1 - pad_y))
        crop_x2 = min(w, int(x2 + pad_x))
        crop_y2 = min(h, int(y2 + pad_y))

        crop = canvas[crop_y1:crop_y2, crop_x1:crop_x2]
        if crop.size == 0 or crop.shape[0] < 10 or crop.shape[1] < 10:
            return canvas

        # Enhance vehicle crop with CLAHE + Bilateral + Sharpen
        enhanced_crop = self.enhance_crop(crop)

        # Calculate inset box dimensions (~24% of frame width, keeping aspect ratio)
        target_w = max(240, min(int(w * 0.24), 420))
        crop_aspect = enhanced_crop.shape[0] / max(1, enhanced_crop.shape[1])
        target_h = int(target_w * crop_aspect)

        # Clamp max height to 34% of frame height
        max_h = int(h * 0.34)
        if target_h > max_h:
            target_h = max_h
            target_w = int(target_h / max(0.01, crop_aspect))

        # Upscale using Lanczos-4 for crisp, clean perbesaran detail
        resized_crop = cv2.resize(
            enhanced_crop, (target_w, target_h), interpolation=cv2.INTER_LANCZOS4
        )

        margin = 14
        header_h = 24
        ix1 = w - target_w - margin
        iy1 = margin
        ix2 = ix1 + target_w
        iy2 = iy1 + target_h + header_h

        # Boundary check
        if ix1 < 0 or iy1 < 0 or ix2 > w or iy2 > h:
            return canvas

        # Draw dark translucent drop shadow behind inset container
        shadow_margin = 4
        sx1 = max(0, ix1 - shadow_margin)
        sy1 = max(0, iy1 - shadow_margin)
        sx2 = min(w, ix2 + shadow_margin)
        sy2 = min(h, iy2 + shadow_margin)

        overlay = canvas.copy()
        cv2.rectangle(overlay, (sx1, sy1), (sx2, sy2), (15, 23, 42), -1)
        cv2.addWeighted(overlay, 0.45, canvas, 0.55, 0, canvas)

        # Header banner (Red badge for violation focus)
        cv2.rectangle(canvas, (ix1, iy1), (ix2, iy1 + header_h), (30, 30, 220), -1)

        # Header text
        header_text = f"DETAIL TARGET ({track_id or 'ANGKOT'}) - ENHANCED"
        font = cv2.FONT_HERSHEY_SIMPLEX
        font_scale = 0.38
        thickness = 1
        cv2.putText(
            canvas,
            header_text,
            (ix1 + 8, iy1 + 16),
            font,
            font_scale,
            (255, 255, 255),
            thickness,
            cv2.LINE_AA,
        )

        # Place enhanced crop into canvas
        canvas[iy1 + header_h : iy2, ix1 : ix2] = resized_crop

        # Draw solid red border around inset container
        cv2.rectangle(canvas, (ix1, iy1), (ix2, iy2), (0, 0, 255), 2, cv2.LINE_AA)

        return canvas

    def apply_evidence_watermark(
        self,
        frame: np.ndarray,
        camera_name: str,
        camera_code: str,
        timestamp: datetime,
    ) -> np.ndarray:
        """
        Adds high-visibility legal evidence timestamp and CCTV location watermark banner
        onto the bottom-left corner of the captured frame.
        """
        annotated = frame.copy()
        h, w = annotated.shape[:2]

        time_str = timestamp.strftime("%Y-%m-%d %H:%M:%S UTC")
        watermark_line1 = f"SILOTER AUTO-CAPTURE EVIDENCE | {camera_name.upper()} ({camera_code})"
        watermark_line2 = f"WAKTU: {time_str} | KOTA BOGOR"

        font = cv2.FONT_HERSHEY_SIMPLEX
        font_scale = max(0.55, min(w, h) / 1400.0)
        thickness = max(1, int(round(font_scale * 2)))

        (w1, h1), _ = cv2.getTextSize(watermark_line1, font, font_scale, thickness)
        (w2, h2), _ = cv2.getTextSize(watermark_line2, font, font_scale, thickness)
        banner_w = max(w1, w2) + 24
        banner_h = h1 + h2 + 28

        # Draw semi-transparent dark banner at bottom-left
        x1, y1 = 12, h - banner_h - 12
        x2, y2 = x1 + banner_w, h - 12

        overlay = annotated.copy()
        cv2.rectangle(overlay, (x1, y1), (x2, y2), (20, 20, 20), -1)
        cv2.addWeighted(overlay, 0.75, annotated, 0.25, 0, annotated)

        # Draw borders and text
        cv2.rectangle(annotated, (x1, y1), (x2, y2), (0, 0, 255), 2, cv2.LINE_AA)
        cv2.putText(
            annotated,
            watermark_line1,
            (x1 + 10, y1 + h1 + 8),
            font,
            font_scale,
            (0, 255, 255),
            thickness,
            cv2.LINE_AA,
        )
        cv2.putText(
            annotated,
            watermark_line2,
            (x1 + 10, y1 + h1 + h2 + 18),
            font,
            font_scale,
            (255, 255, 255),
            thickness,
            cv2.LINE_AA,
        )

        return annotated

    # ==========================================================================
    # 2. ASYNCHRONOUS STORAGE & DB LOGGING PIPELINE
    # ==========================================================================

    def _save_and_upload_with_retry(
        self,
        frame: np.ndarray,
        camera_code: str,
        track_id: str,
        timestamp: datetime,
        max_retries: int = 3,
    ) -> Tuple[str, str]:
        """
        Compresses frame to JPEG (quality 85) and uploads to Supabase Storage.
        Applies exponential backoff retries. Falls back to local static disk storage upon failure.
        """
        encode_params = [int(cv2.IMWRITE_JPEG_QUALITY), 85]
        success, encoded_img = cv2.imencode(".jpg", frame, encode_params)
        if not success:
            raise RuntimeError("Failed to encode frame to JPEG format.")

        img_bytes = encoded_img.tobytes()
        timestamp_slug = timestamp.strftime("%Y%m%d_%H%M%S")
        filename = f"{timestamp_slug}_{camera_code}_{track_id}.jpg"
        storage_path = f"evidence/{camera_code}/{filename}"

        # 1. Save local backup file immediately
        local_camera_dir = self.captures_dir / camera_code
        local_camera_dir.mkdir(parents=True, exist_ok=True)
        local_filepath = local_camera_dir / filename
        with open(local_filepath, "wb") as f:
            f.write(img_bytes)

        local_url = f"/static/captures/{camera_code}/{filename}"

        # 2. Attempt Supabase Storage Upload with retries
        supabase = get_supabase_client()
        if supabase:
            bucket_name = settings.SUPABASE_STORAGE_BUCKET
            backoff = 0.5
            for attempt in range(1, max_retries + 1):
                try:
                    logger.info(
                        f"Uploading evidence ({len(img_bytes)} bytes) to Supabase Storage "
                        f"'{bucket_name}' (attempt {attempt}/{max_retries})..."
                    )
                    supabase.storage.from_(bucket_name).upload(
                        path=storage_path,
                        file=img_bytes,
                        file_options={"content-type": "image/jpeg", "upsert": "true"},
                    )
                    evidence_url = supabase.storage.from_(bucket_name).get_public_url(storage_path)
                    logger.info(f"Evidence successfully uploaded to Supabase Storage: {evidence_url}")
                    return storage_path, evidence_url
                except Exception as e:
                    logger.warning(f"Supabase Storage upload attempt {attempt} failed: {e}")
                    if attempt < max_retries:
                        time.sleep(backoff)
                        backoff *= 2.0

            logger.warning("Supabase Storage retries exhausted. Using local disk evidence URL.")

        return str(local_filepath), local_url

    def _persist_event_to_db_with_retry(
        self,
        task: EventTask,
        max_retries: int = 3,
    ) -> None:
        """
        Inserts violation event into Supabase PostgreSQL with idempotency check.
        """
        supabase = get_supabase_client()
        if not supabase:
            logger.info(f"Offline mode: event {task.event_id} cached in local memory.")
            return

        # Resolve real camera_configs.id from Supabase to satisfy Foreign Key constraint
        real_camera_id = task.camera_uuid
        try:
            cam_res = (
                supabase.table("camera_configs")
                .select("id")
                .eq("camera_code", task.camera_code.strip().lower())
                .limit(1)
                .execute()
            )
            if cam_res.data and len(cam_res.data) > 0:
                real_camera_id = cam_res.data[0]["id"]
                self._camera_uuid_cache[task.camera_code.strip().lower()] = real_camera_id
        except Exception as e:
            logger.warning(f"Could not resolve camera_configs.id for '{task.camera_code}': {e}")

        db_payload = {
            "id": task.event_id,
            "camera_id": real_camera_id,
            "vehicle_track_id": task.vehicle_track_id,
            "detected_at": task.timestamp.isoformat(),
            "duration_seconds": task.duration_seconds,
            "model_used": task.model_used,
            "inference_ms": round(task.inference_ms, 2),
            "evidence_path": task.evidence_path,
            "session_type": task.session_type,
            "validation_status": ValidationStatus.PENDING.value,
        }

        backoff = 0.5
        for attempt in range(1, max_retries + 1):
            try:
                # Idempotent insert with upsert
                supabase.table("violation_events").upsert(db_payload, on_conflict="id").execute()
                logger.info(f"Violation event {task.event_id} successfully persisted in Supabase.")
                return
            except Exception as e:
                logger.warning(f"Supabase DB insert attempt {attempt} failed: {e}")
                if attempt < max_retries:
                    time.sleep(backoff)
                    backoff *= 2.0

        logger.error(f"Failed to insert violation_event {task.event_id} after {max_retries} retries.")

    def _event_worker_loop(self) -> None:
        """Continuous background worker loop processing queued violation tasks."""
        while not self._stop_event.is_set():
            try:
                task: Optional[EventTask] = self._event_queue.get(timeout=0.5)
            except queue.Empty:
                continue

            if task is None:
                break

            task.status = EventProcessingStatus.PROCESSING
            try:
                # 1. Picture-in-Picture Zoom on target vehicle
                pip_frame = self.apply_picture_in_picture_zoom(
                    frame=task.frame,
                    bbox=task.bbox,
                    track_id=task.vehicle_track_id,
                )

                # 2. Apply watermark
                watermarked_frame = self.apply_evidence_watermark(
                    frame=pip_frame,
                    camera_name=task.camera_name,
                    camera_code=task.camera_code,
                    timestamp=task.timestamp,
                )

                # 3. Compress & upload evidence image (with retries and local fallback)
                storage_path, evidence_url = self._save_and_upload_with_retry(
                    frame=watermarked_frame,
                    camera_code=task.camera_code,
                    track_id=task.vehicle_track_id,
                    timestamp=task.timestamp,
                    max_retries=3,
                )
                task.evidence_path = storage_path
                task.evidence_url = evidence_url

                # 4. Save to Supabase PostgreSQL (with retries)
                self._persist_event_to_db_with_retry(task, max_retries=3)

                task.status = EventProcessingStatus.COMPLETED

                # 5. Update cached event record
                with self._lock:
                    if task.event_id in self._events_by_id:
                        rec = self._events_by_id[task.event_id]
                        rec["evidence_path"] = storage_path
                        rec["evidence_url"] = evidence_url
                        rec["processing_status"] = EventProcessingStatus.COMPLETED.value

                # 6. Broadcast WebSocket update notification that evidence is ready
                ws_update = {
                    "event_type": "evidence_ready",
                    "event_id": task.event_id,
                    "camera_code": task.camera_code,
                    "camera_name": task.camera_name,
                    "vehicle_track_id": task.vehicle_track_id,
                    "evidence_url": evidence_url,
                    "status": "completed",
                }
                connection_manager.broadcast_sync(ws_update)
                logger.info(f"Evidence processing completed for event {task.event_id}.")
            except Exception as e:
                task.status = EventProcessingStatus.FAILED
                task.error_message = str(e)
                logger.error(f"Error processing event {task.event_id}: {e}", exc_info=True)
            finally:
                task.completed_event.set()
                self._event_queue.task_done()

    # ==========================================================================
    # 3. PUBLIC API: LOGGING & DURATION UPDATES
    # ==========================================================================

    def log_and_broadcast_violation(
        self,
        camera_code: str,
        camera_name: str,
        vehicle_state: Any,  # TrackLoiteringState
        annotated_frame: np.ndarray,
        model_used: str,
        inference_ms: float = 0.0,
        threshold_seconds: int = 60,
        sync: bool = False,
    ) -> Dict[str, Any]:
        """
        Core non-blocking pipeline when loitering violation occurs:
        1. Enforces Single-Capture Lock (is_captured = True).
        2. Assigns event_id.
        3. Instantly broadcasts WebSocket alert (< 5ms latency).
        4. Dispatches image processing, upload, and database insert to background queue.
        5. If sync=True, waits for background worker to complete before returning.
        """
        now = datetime.now(timezone.utc)
        now_mono = time.monotonic()
        dedup_key = (camera_code.strip().lower(), str(vehicle_state.track_id).strip())

        with self._lock:
            expired_keys = [
                k for k, (ts, _) in self._recent_track_captures.items()
                if (now_mono - ts) > self._track_dedup_seconds
            ]
            for ek in expired_keys:
                self._recent_track_captures.pop(ek, None)

            existing_entry = self._recent_track_captures.get(dedup_key)
            if existing_entry and (now_mono - existing_entry[0]) <= self._track_dedup_seconds:
                existing_record = existing_entry[1]
                vehicle_state.is_captured = True
                vehicle_state.event_id = existing_record["id"]
                logger.info(
                    f"Duplicate violation suppressed for {vehicle_state.track_id} on '{camera_code}' "
                    f"(already captured as {existing_record['id']})."
                )
                return existing_record

        event_id = str(uuid.uuid4())
        camera_uuid = self.get_or_create_camera_uuid(camera_code)
        session_type = determine_session_type(now)

        # 1. Enforce Single-Capture Lock (Rule 11 AGENTS.md)
        vehicle_state.is_captured = True
        vehicle_state.event_id = event_id

        # Deterministic local fallback URL
        timestamp_slug = now.strftime("%Y%m%d_%H%M%S")
        filename = f"{timestamp_slug}_{camera_code}_{vehicle_state.track_id}.jpg"
        initial_evidence_url = f"/static/captures/{camera_code}/{filename}"
        initial_storage_path = f"evidence/{camera_code}/{filename}"

        # 2. Record Payload
        event_record = {
            "id": event_id,
            "camera_id": camera_uuid,
            "camera_code": camera_code,
            "camera_name": camera_name,
            "vehicle_track_id": vehicle_state.track_id,
            "detected_at": now.isoformat(),
            "duration_seconds": vehicle_state.duration_seconds,
            "threshold_seconds": threshold_seconds,
            "model_used": model_used,
            "inference_ms": round(inference_ms, 2),
            "evidence_path": initial_storage_path,
            "evidence_url": initial_evidence_url,
            "session_type": session_type,
            "validation_status": ValidationStatus.PENDING.value,
            "processing_status": EventProcessingStatus.QUEUED.value,
        }

        with self._lock:
            self._events_by_id[event_id] = event_record
            self._local_event_logs.append(event_record)
            self._recent_track_captures[dedup_key] = (now_mono, event_record)

        # 3. Instant WebSocket Alert Broadcast (< 5ms latency, NFR-03)
        # Alerts are dispatched immediately without waiting for evidence image upload!
        websocket_payload = {
            "event_type": "loitering_alert",
            "event_id": event_id,
            "camera_code": camera_code,
            "camera_name": camera_name,
            "vehicle_track_id": vehicle_state.track_id,
            "detected_at": now.isoformat(),
            "duration_seconds": vehicle_state.duration_seconds,
            "threshold_seconds": threshold_seconds,
            "model_used": model_used,
            "inference_ms": round(inference_ms, 2),
            "session_type": session_type,
            "evidence_url": initial_evidence_url,
            "validation_status": ValidationStatus.PENDING.value,
            "processing_status": EventProcessingStatus.QUEUED.value,
        }
        connection_manager.broadcast_sync(websocket_payload)
        logger.info(
            f"Instant alert broadcast dispatched for {vehicle_state.track_id} on camera '{camera_code}'."
        )

        # 4. Queue background event task
        task = EventTask(
            event_id=event_id,
            camera_code=camera_code,
            camera_name=camera_name,
            camera_uuid=camera_uuid,
            vehicle_track_id=vehicle_state.track_id,
            bbox=list(getattr(vehicle_state, "last_bbox", [])),
            frame=annotated_frame.copy(),
            duration_seconds=vehicle_state.duration_seconds,
            threshold_seconds=threshold_seconds,
            model_used=model_used,
            inference_ms=inference_ms,
            session_type=session_type,
            timestamp=now,
            evidence_path=initial_storage_path,
            evidence_url=initial_evidence_url,
        )

        with self._lock:
            self._tasks_by_id[event_id] = task

        self._event_queue.put(task)

        # 5. Synchronous wait option (useful for unit tests)
        if sync:
            task.completed_event.wait(timeout=5.0)

        return event_record

    def wait_for_completion(self, event_id: str, timeout: float = 5.0) -> bool:
        """Waits for a specific event task to finish processing in the background worker."""
        with self._lock:
            task = self._tasks_by_id.get(event_id)
        if task:
            return task.completed_event.wait(timeout=timeout)
        return True

    def update_violation_duration(
        self,
        event_id: str,
        duration_seconds: int,
        is_final: bool = False,
        camera_code: str = "",
    ) -> None:
        """
        Dynamically updates loitering duration in database and broadcasts
        real-time WebSocket duration update asynchronously.
        """
        # 1. Update in-memory local cache immediately
        with self._lock:
            if event_id in self._events_by_id:
                self._events_by_id[event_id]["duration_seconds"] = duration_seconds
            for ev in self._local_event_logs:
                if ev.get("id") == event_id:
                    ev["duration_seconds"] = duration_seconds
                    break

        # 2. Broadcast real-time WebSocket pulse (< 5ms latency)
        ws_payload = {
            "event_type": "duration_update",
            "event_id": event_id,
            "duration_seconds": duration_seconds,
            "is_final": is_final,
            "camera_code": camera_code,
        }
        connection_manager.broadcast_sync(ws_payload)

        # 3. Offload Supabase PostgreSQL update to background thread pool
        self._executor.submit(self._async_db_duration_update, event_id, duration_seconds, is_final)

    @staticmethod
    def _async_db_duration_update(event_id: str, duration_seconds: int, is_final: bool) -> None:
        """Executes database duration update asynchronously without blocking."""
        supabase = get_supabase_client()
        if supabase:
            try:
                supabase.table("violation_events").update(
                    {"duration_seconds": duration_seconds}
                ).eq("id", event_id).execute()
                logger.debug(
                    f"Updated violation_event {event_id} duration: {duration_seconds}s (is_final={is_final})"
                )
            except Exception as e:
                logger.warning(f"Could not update violation duration in Supabase: {e}")

    def get_recent_events(self, limit: int = 50) -> List[Dict[str, Any]]:
        """Retrieves recent violation events (from Supabase or local cache)."""
        supabase = get_supabase_client()
        if supabase:
            try:
                res = (
                    supabase.table("violation_events")
                    .select("*")
                    .order("detected_at", desc=True)
                    .limit(limit)
                    .execute()
                )
                if res.data:
                    return res.data
            except Exception as e:
                logger.warning(f"Could not fetch events from Supabase: {e}")
        with self._lock:
            return list(reversed(self._local_event_logs[-limit:]))


# Application-wide global capture logger service
capture_logger = CaptureLoggerService()
