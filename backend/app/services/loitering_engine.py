from collections import defaultdict
from dataclasses import dataclass, field
from datetime import datetime, timezone
import logging
import math
import threading
import time
from typing import Any, Dict, List, Optional, Tuple

import cv2
import numpy as np

from app.core.config import settings

logger = logging.getLogger("siloter.loitering_engine")


@dataclass
class TrackLoiteringState:
    """State tracking for a single vehicle inside a camera view."""

    track_id: str
    raw_track_id: Optional[int]
    first_seen_inside_mono: float = 0.0
    last_seen_inside_mono: float = 0.0
    first_seen_inside_dt: datetime = field(default_factory=lambda: datetime.now(timezone.utc))
    last_seen_inside_dt: datetime = field(default_factory=lambda: datetime.now(timezone.utc))
    duration_seconds: int = 0
    actual_elapsed_seconds: float = 0.0
    inside_roi: bool = False
    is_violation: bool = False
    is_captured: bool = False  # Single-capture lock per loitering cycle (AGENTS.md Rule 11)
    event_id: Optional[str] = None  # DB violation_events.id for real-time synchronization
    last_synced_duration: int = 0  # Last duration_seconds synced to DB and WebSocket clients
    last_anchor: Tuple[int, int] = (0, 0)
    last_bbox: List[float] = field(default_factory=list)
    confidence: float = 0.0
    anchor_history: List[Tuple[float, Tuple[int, int]]] = field(default_factory=list)
    velocity_px_s: float = 0.0
    is_stationary: bool = True
    missed_seconds: float = 0.0  # Real elapsed seconds vehicle has been absent/outside
    missed_frames: int = 0  # Consecutive absent frames count
    created_at: datetime = field(default_factory=lambda: datetime.now(timezone.utc))
    first_seen_inside: Optional[float] = None
    last_seen_inside: Optional[float] = None

    def __post_init__(self):
        # Backward compatibility for legacy tests initializing first_seen_inside / last_seen_inside
        if self.first_seen_inside is not None and self.first_seen_inside_mono == 0.0:
            self.first_seen_inside_mono = self.first_seen_inside
        if self.last_seen_inside is not None and self.last_seen_inside_mono == 0.0:
            self.last_seen_inside_mono = self.last_seen_inside
        if self.first_seen_inside is None:
            self.first_seen_inside = self.first_seen_inside_mono
        if self.last_seen_inside is None:
            self.last_seen_inside = self.last_seen_inside_mono


@dataclass
class LoiteringEvaluationResult:
    """Output bundle containing annotated frame and detected violation events."""

    annotated_frame: np.ndarray
    tracked_states: List[TrackLoiteringState]
    active_violations: List[TrackLoiteringState]
    new_violations: List[TrackLoiteringState]  # Triggered in this exact frame cycle for Auto-Capture
    roi_pixel_polygon: np.ndarray
    duration_updates: List[TrackLoiteringState] = field(default_factory=list)  # Heartbeat duration updates
    departed_violations: List[TrackLoiteringState] = field(default_factory=list)  # Violations that finished loitering


class LoiteringEngine:
    """
    Spatio-Temporal Loitering Detection Engine.
    Evaluates vehicle presence inside Region of Interest (ROI) polygons,
    accumulates stationary duration using monotonic clock timestamps,
    tolerates micro-movement (creeping), handles time-based occlusion grace periods,
    and produces command-center visual overlays.
    """

    def __init__(
        self,
        default_threshold_seconds: int = 60,
        max_grace_seconds: float = 5.0,
        micro_movement_threshold_px_s: float = 35.0,
        captured_cooldown_seconds: float = 120.0,
    ):
        self.default_threshold_seconds = default_threshold_seconds
        self.max_grace_seconds = float(max_grace_seconds)
        self.micro_movement_threshold_px_s = float(micro_movement_threshold_px_s)
        self.captured_cooldown_seconds = float(captured_cooldown_seconds)
        # camera_code -> { track_id -> TrackLoiteringState }
        self.vehicle_timers: Dict[str, Dict[str, TrackLoiteringState]] = defaultdict(dict)
        # camera_code -> { track_id -> (last_seen_mono, event_id) }
        # Prevents duplicate violation triggers when a track_id returns after brief occlusion > max_grace_seconds
        self.captured_track_locks: Dict[str, Dict[str, Tuple[float, Optional[str]]]] = defaultdict(dict)
        self._lock = threading.Lock()

    # ==========================================================================
    # 1. ROI DENORMALIZATION & ANCHOR EVALUATION
    # ==========================================================================

    @staticmethod
    def normalize_roi_list(roi_polygon: Any) -> List[List[List[float]]]:
        """Normalizes either a single polygon [[x, y], ...] or multi-polygon [[[x, y], ...], ...] into a list of polygons."""
        if not roi_polygon or not isinstance(roi_polygon, list):
            return []
        first = roi_polygon[0]
        if isinstance(first, (list, tuple)) and len(first) > 0 and isinstance(first[0], (list, tuple)):
            return [list(poly) for poly in roi_polygon if isinstance(poly, (list, tuple)) and len(poly) >= 3]
        if len(roi_polygon) >= 3:
            return [list(roi_polygon)]
        return []

    @classmethod
    def denormalize_rois(
        cls,
        roi_polygon: Any,
        width: int,
        height: int,
    ) -> List[np.ndarray]:
        """Converts single or multi-polygon normalized coordinates into a list of OpenCV int32 contours."""
        contours: List[np.ndarray] = []
        for poly in cls.normalize_roi_list(roi_polygon):
            contour = cls.denormalize_roi(poly, width, height)
            if contour.size > 0 and len(contour) >= 3:
                contours.append(contour)
        return contours

    @staticmethod
    def denormalize_roi(
        roi_polygon: List[List[float]],
        width: int,
        height: int,
    ) -> np.ndarray:
        """
        Converts normalized relative coordinates [0.0 - 1.0] from camera config
        into actual integer pixel coordinates based on frame dimensions (width x height).
        Returns an int32 polygon contour of shape (N, 1, 2) suitable for OpenCV.
        """
        if not roi_polygon or len(roi_polygon) < 3:
            return np.empty((0, 1, 2), dtype=np.int32)

        pts = []
        for vertex in roi_polygon:
            x_norm, y_norm = vertex[0], vertex[1]
            x_px = int(round(x_norm * width))
            y_px = int(round(y_norm * height))
            # Clamp to frame boundaries
            x_px = max(0, min(x_px, width - 1))
            y_px = max(0, min(y_px, height - 1))
            pts.append([x_px, y_px])

        return np.array(pts, dtype=np.int32).reshape((-1, 1, 2))

    @staticmethod
    def calculate_bottom_center_anchor(bbox: List[float]) -> Tuple[int, int]:
        """
        Calculates bottom-center anchor point:
        cx = (x1 + x2) / 2, cy = y2
        """
        x1, y1, x2, y2 = bbox
        cx = int(round((x1 + x2) / 2.0))
        cy = int(round(y2))
        return cx, cy

    @staticmethod
    def is_point_inside_roi(anchor: Tuple[int, int], roi_contour: np.ndarray) -> bool:
        """
        Evaluates whether anchor (cx, cy) is strictly inside or on the edge of the ROI.
        cv2.pointPolygonTest returns:
            > 0: inside polygon
            = 0: on edge
            < 0: outside polygon
        """
        if roi_contour.size == 0 or len(roi_contour) < 3:
            return False

        dist = cv2.pointPolygonTest(roi_contour, (float(anchor[0]), float(anchor[1])), False)
        return dist >= 0

    @staticmethod
    def calculate_velocity(
        anchor_history: List[Tuple[float, Tuple[int, int]]],
        threshold_px_s: float = 35.0,
    ) -> Tuple[float, bool]:
        """
        Calculates anchor displacement velocity (px/sec) over recent observation window.
        Returns:
            Tuple of (velocity_px_s, is_stationary).
        """
        if len(anchor_history) < 2:
            return 0.0, True

        oldest_ts, oldest_anchor = anchor_history[0]
        newest_ts, newest_anchor = anchor_history[-1]
        dt = newest_ts - oldest_ts

        if dt <= 0.01:
            return 0.0, True

        dx = newest_anchor[0] - oldest_anchor[0]
        dy = newest_anchor[1] - oldest_anchor[1]
        dist = math.hypot(dx, dy)
        velocity = dist / dt
        is_stationary = velocity <= threshold_px_s
        return round(velocity, 2), is_stationary

    # ==========================================================================
    # 2. CORE EVALUATION CYCLE (TIME-BASED SPATIO-TEMPORAL LOGIC)
    # ==========================================================================

    def process_frame(
        self,
        camera_code: str,
        frame: np.ndarray,
        detections: List[Dict[str, Any]],
        roi_polygon: List[List[float]],
        threshold_seconds: Optional[int] = None,
        frame_time_mono: Optional[float] = None,
        frame_time_dt: Optional[datetime] = None,
    ) -> LoiteringEvaluationResult:
        """
        Processes a single video frame with time-based evaluation:
        1. Denormalizes ROI.
        2. Evaluates anchor points for all detected objects.
        3. Measures stationary elapsed duration using monotonic timestamps.
        4. Tolerates micro-movement (creeping) while tracking displacement velocity.
        5. Handles time-based occlusion grace periods (freezing ghost accumulation).
        6. Detects new violations and renders high-contrast control room annotations.
        """
        h, w = frame.shape[:2]
        effective_threshold = threshold_seconds or self.default_threshold_seconds
        roi_contours = self.denormalize_rois(roi_polygon, w, h)
        roi_contour = roi_contours[0] if roi_contours else np.empty((0, 1, 2), dtype=np.int32)
        current_mono = frame_time_mono if frame_time_mono is not None else time.monotonic()
        current_dt = frame_time_dt if frame_time_dt is not None else datetime.now(timezone.utc)

        active_track_ids_this_frame = set()
        new_violations: List[TrackLoiteringState] = []
        duration_updates: List[TrackLoiteringState] = []
        departed_violations: List[TrackLoiteringState] = []
        annotated_frame = frame.copy()

        with self._lock:
            camera_timers = self.vehicle_timers[camera_code]
            camera_locks = self.captured_track_locks[camera_code]

            # Prune expired captured track locks
            expired_lock_ids = [
                tid for tid, (ts, _) in camera_locks.items()
                if (current_mono - ts) > self.captured_cooldown_seconds
            ]
            for tid in expired_lock_ids:
                del camera_locks[tid]

            # A. Process all vehicles detected in the current frame
            for det in detections:
                track_id = det["track_id"]
                raw_id = det.get("raw_track_id")
                bbox = det["bbox"]
                conf = det.get("confidence", 0.0)

                # Skip untracked objects
                if not track_id or track_id == "Angkot_Untracked":
                    continue

                active_track_ids_this_frame.add(track_id)
                anchor = self.calculate_bottom_center_anchor(bbox)
                inside = any(self.is_point_inside_roi(anchor, c) for c in roi_contours)

                if inside:
                    if track_id in camera_timers:
                        state = camera_timers[track_id]
                        state.inside_roi = True
                        state.last_seen_inside_mono = current_mono
                        state.last_seen_inside_dt = current_dt
                        state.last_seen_inside = current_mono
                        state.last_anchor = anchor
                        state.last_bbox = bbox
                        state.confidence = conf
                        state.missed_seconds = 0.0
                        state.missed_frames = 0

                        # Update anchor history and evaluate velocity / micro-movement
                        state.anchor_history.append((current_mono, anchor))
                        # Prune history older than 5.0 seconds
                        state.anchor_history = [
                            item for item in state.anchor_history
                            if (current_mono - item[0]) <= 5.0
                        ]
                        velocity, is_stationary = self.calculate_velocity(
                            state.anchor_history,
                            self.micro_movement_threshold_px_s,
                        )
                        state.velocity_px_s = velocity
                        state.is_stationary = is_stationary

                        # Monotonic elapsed time calculation
                        actual_elapsed = max(0.0, current_mono - state.first_seen_inside_mono)
                        state.actual_elapsed_seconds = actual_elapsed
                        state.duration_seconds = int(actual_elapsed)

                        # Check violation threshold
                        if state.duration_seconds >= effective_threshold:
                            state.is_violation = True
                            if not state.is_captured:
                                # First time exceeding threshold -> trigger Auto-Capture!
                                state.is_captured = True
                                state.last_synced_duration = state.duration_seconds
                                camera_locks[track_id] = (current_mono, state.event_id)
                                new_violations.append(state)
                                logger.warning(
                                    f"[{camera_code}] VIOLATION TRIGGERED: {track_id} "
                                    f"loitering for {state.duration_seconds}s (threshold: {effective_threshold}s, "
                                    f"velocity: {state.velocity_px_s:.1f}px/s)"
                                )
                            else:
                                camera_locks[track_id] = (current_mono, state.event_id)
                                # Vehicle continues loitering: trigger periodic heartbeat update (every 5 seconds)
                                if state.event_id and (state.duration_seconds - state.last_synced_duration >= 5):
                                    state.last_synced_duration = state.duration_seconds
                                    duration_updates.append(state)
                    else:
                        # First observation inside ROI (check if track_id was already captured recently)
                        existing_lock = camera_locks.get(track_id)
                        already_captured = False
                        prev_event_id: Optional[str] = None
                        if existing_lock is not None:
                            lock_ts, lock_event_id = existing_lock
                            if (current_mono - lock_ts) <= self.captured_cooldown_seconds:
                                already_captured = True
                                prev_event_id = lock_event_id
                                camera_locks[track_id] = (current_mono, prev_event_id)

                        new_state = TrackLoiteringState(
                            track_id=track_id,
                            raw_track_id=raw_id,
                            first_seen_inside_mono=current_mono,
                            last_seen_inside_mono=current_mono,
                            first_seen_inside_dt=current_dt,
                            last_seen_inside_dt=current_dt,
                            duration_seconds=0,
                            actual_elapsed_seconds=0.0,
                            inside_roi=True,
                            is_violation=(0 >= effective_threshold),
                            is_captured=already_captured,
                            event_id=prev_event_id,
                            last_synced_duration=0,
                            last_anchor=anchor,
                            last_bbox=bbox,
                            confidence=conf,
                            anchor_history=[(current_mono, anchor)],
                            velocity_px_s=0.0,
                            is_stationary=True,
                            missed_seconds=0.0,
                            missed_frames=0,
                        )
                        camera_timers[track_id] = new_state
                        if new_state.is_violation and not new_state.is_captured:
                            new_state.is_captured = True
                            new_state.last_synced_duration = 0
                            camera_locks[track_id] = (current_mono, new_state.event_id)
                            new_violations.append(new_state)
                else:
                    # Vehicle is OUTSIDE ROI
                    if track_id in camera_timers:
                        state = camera_timers[track_id]
                        state.inside_roi = False
                        state.last_anchor = anchor
                        state.last_bbox = bbox
                        state.confidence = conf
                        state.missed_frames += 1
                        time_outside = current_mono - state.last_seen_inside_mono
                        state.missed_seconds = time_outside

                        # Reset timer if it stays outside beyond grace period (time-based)
                        if time_outside > self.max_grace_seconds:
                            final_duration = int(state.last_seen_inside_mono - state.first_seen_inside_mono)
                            state.duration_seconds = final_duration
                            if state.is_captured:
                                camera_locks[track_id] = (current_mono, state.event_id)
                            if state.is_captured and state.event_id:
                                logger.info(
                                    f"[{camera_code}] Vehicle {track_id} departed ROI after "
                                    f"{time_outside:.1f}s outside. Final loitering duration: {final_duration}s"
                                )
                                departed_violations.append(state)
                            del camera_timers[track_id]

            # B. Handle vehicles NOT detected in this frame (Time-Based Occlusion Grace Period)
            absent_track_ids = [tid for tid in camera_timers if tid not in active_track_ids_this_frame]
            for tid in absent_track_ids:
                state = camera_timers[tid]
                state.missed_frames += 1
                occlusion_time = current_mono - state.last_seen_inside_mono
                state.missed_seconds = occlusion_time

                # If missing longer than grace period (in seconds), expire session
                if occlusion_time > self.max_grace_seconds:
                    final_duration = int(state.last_seen_inside_mono - state.first_seen_inside_mono)
                    state.duration_seconds = final_duration
                    logger.debug(
                        f"[{camera_code}] {tid} expired after {occlusion_time:.1f}s occlusion "
                        f"({state.missed_frames} frames). Timer reset."
                    )
                    if state.is_captured:
                        camera_locks[tid] = (current_mono, state.event_id)
                    if state.is_captured and state.event_id:
                        logger.info(
                            f"[{camera_code}] Vehicle {tid} tracking lost after grace period. "
                            f"Final loitering duration: {final_duration}s"
                        )
                        departed_violations.append(state)
                    del camera_timers[tid]
                else:
                    # Within grace period: freeze duration at last seen inside duration
                    # to prevent ghost accumulation if vehicle left during occlusion
                    state.duration_seconds = int(state.last_seen_inside_mono - state.first_seen_inside_mono)

            # Collect active list
            all_states = list(camera_timers.values())
            active_violations = [s for s in all_states if s.is_violation]

        # ======================================================================
        # 3. COMMAND-CENTER OPENCV VISUAL ANNOTATIONS
        # ======================================================================
        self._render_annotations(
            annotated_frame,
            detections,
            camera_timers,
            roi_contours,
            effective_threshold,
        )

        return LoiteringEvaluationResult(
            annotated_frame=annotated_frame,
            tracked_states=all_states,
            active_violations=active_violations,
            new_violations=new_violations,
            duration_updates=duration_updates,
            departed_violations=departed_violations,
            roi_pixel_polygon=roi_contour,
        )

    # ==========================================================================
    # 4. DRAWING & OVERLAY RENDERING
    # ==========================================================================

    def _render_annotations(
        self,
        frame: np.ndarray,
        detections: List[Dict[str, Any]],
        timers: Dict[str, TrackLoiteringState],
        roi_contour: Any,
        threshold_seconds: int,
    ) -> None:
        """
        Draws semi-transparent ROI polygon(s) and color-coded bounding boxes on frame:
        - Green: Outside ROI
        - Amber/Yellow: Inside ROI, duration < threshold
        - Red: Inside ROI, duration >= threshold (LOITERING)
        """
        h, w = frame.shape[:2]

        # 1. Render Semi-Transparent ROI Polygon(s) (supports single ndarray or list of ndarrays)
        contours: List[np.ndarray] = []
        if isinstance(roi_contour, list):
            contours = [c for c in roi_contour if isinstance(c, np.ndarray) and c.size > 0 and len(c) >= 3]
        elif isinstance(roi_contour, np.ndarray) and roi_contour.size > 0 and len(roi_contour) >= 3:
            contours = [roi_contour]

        if contours:
            overlay = frame.copy()
            for cnt in contours:
                cv2.fillPoly(overlay, [cnt], (0, 160, 240))
            cv2.addWeighted(overlay, 0.22, frame, 0.78, 0, frame)
            for cnt in contours:
                cv2.polylines(frame, [cnt], isClosed=True, color=(0, 215, 255), thickness=2, lineType=cv2.LINE_AA)

        # 2. Render Vehicle Bounding Boxes and Status Badges
        for det in detections:
            track_id = det["track_id"]
            x1, y1, x2, y2 = [int(v) for v in det["bbox"]]
            anchor = (int(round((x1 + x2) / 2.0)), y2)

            state = timers.get(track_id)
            duration = state.duration_seconds if state else 0
            is_inside = state.inside_roi if state else False

            # Determine color and text label
            if is_inside and duration >= threshold_seconds:
                # Merah Terang (Red) - Active Loitering Violation!
                color = (0, 0, 255)  # BGR
                box_thickness = 3
                badge_text = f"[LOITERING] {track_id} | {duration}s"
                text_bg_color = (0, 0, 220)
            elif is_inside:
                # Kuning / Oranye (Amber) - Monitoring inside ROI
                color = (0, 190, 255)  # BGR
                box_thickness = 2
                if state and not state.is_stationary:
                    badge_text = f"{track_id} | Moving ({state.velocity_px_s:.0f}px/s)"
                else:
                    badge_text = f"{track_id} | {duration}s"
                text_bg_color = (0, 140, 200)
            else:
                # Hijau (Green) - Outside ROI / Normal flow
                color = (0, 220, 0)  # BGR
                box_thickness = 2
                badge_text = f"{track_id}"
                text_bg_color = (0, 150, 0)

            # Draw bounding box
            cv2.rectangle(frame, (x1, y1), (x2, y2), color, box_thickness, cv2.LINE_AA)

            # Draw anchor point circle at bottom-center
            cv2.circle(frame, anchor, 5, color, -1, cv2.LINE_AA)
            cv2.circle(frame, anchor, 7, (255, 255, 255), 1, cv2.LINE_AA)

            # Draw text label with solid background for sharp readability
            font_scale = 0.52
            font_thick = 1
            (text_w, text_h), baseline = cv2.getTextSize(badge_text, cv2.FONT_HERSHEY_SIMPLEX, font_scale, font_thick)

            badge_y1 = max(0, y1 - text_h - 8)
            badge_y2 = y1
            badge_x2 = min(w, x1 + text_w + 10)

            cv2.rectangle(frame, (x1, badge_y1), (badge_x2, badge_y2), text_bg_color, -1)
            cv2.putText(
                frame,
                badge_text,
                (x1 + 5, y1 - 4),
                cv2.FONT_HERSHEY_SIMPLEX,
                font_scale,
                (255, 255, 255),
                font_thick,
                cv2.LINE_AA,
            )

    def reset_camera_state(self, camera_code: str) -> None:
        """Clears all tracking timers for a given camera."""
        with self._lock:
            if camera_code in self.vehicle_timers:
                self.vehicle_timers[camera_code].clear()
                logger.info(f"[{camera_code}] Loitering timers reset.")

    def get_camera_states(self, camera_code: str) -> List[Dict[str, Any]]:
        """Returns serialized status of all active vehicles for a camera."""
        with self._lock:
            states = self.vehicle_timers.get(camera_code, {})
            return [
                {
                    "track_id": s.track_id,
                    "duration_seconds": s.duration_seconds,
                    "inside_roi": s.inside_roi,
                    "is_violation": s.is_violation,
                    "is_captured": s.is_captured,
                    "is_stationary": s.is_stationary,
                    "velocity_px_s": s.velocity_px_s,
                    "missed_seconds": round(s.missed_seconds, 2),
                    "missed_frames": s.missed_frames,
                    "confidence": s.confidence,
                }
                for s in states.values()
            ]


# Application-wide global loitering engine instance
loitering_engine = LoiteringEngine(
    default_threshold_seconds=settings.DEFAULT_THRESHOLD_SECONDS,
    max_grace_seconds=settings.OCCLUSION_GRACE_SECONDS,
)
