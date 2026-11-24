import sys
from pathlib import Path
import numpy as np

backend_dir = Path(__file__).resolve().parent
if str(backend_dir) not in sys.path:
    sys.path.insert(0, str(backend_dir))

from app.services.loitering_engine import LoiteringEngine


def test_loitering_engine_full_suite():
    print("==================================================================")
    print("TESTING TIME-BASED LOITERING ENGINE SPATIO-TEMPORAL LOGIC")
    print("==================================================================")

    engine = LoiteringEngine(
        default_threshold_seconds=3,
        max_grace_seconds=5.0,
        micro_movement_threshold_px_s=35.0,
    )

    # 1. Test ROI Denormalization
    print("[1/6] Testing ROI Denormalization...")
    norm_roi = [[0.1, 0.1], [0.9, 0.1], [0.9, 0.9], [0.1, 0.9]]
    width, height = 1920, 1080
    denorm_pts = engine.denormalize_roi(norm_roi, width, height)
    assert denorm_pts.shape == (4, 1, 2)
    assert (denorm_pts[0][0] == [192, 108]).all()
    assert (denorm_pts[2][0] == [1728, 972]).all()
    print("       Passed: ROI denormalization verified.")

    # 2. Test Anchor Point & PointPolygonTest
    print("[2/6] Testing Bottom-Center Anchor Calculation...")
    # Bbox: [x1, y1, x2, y2] = [200, 300, 400, 600]
    bbox_inside = [200, 300, 400, 600]
    anchor = engine.calculate_bottom_center_anchor(bbox_inside)
    assert anchor == (300, 600)  # (200+400)/2 = 300, y2 = 600
    assert engine.is_point_inside_roi(anchor, denorm_pts) is True

    # Bbox outside ROI: [x1, y1, x2, y2] = [10, 10, 50, 50]
    bbox_outside = [10, 10, 50, 50]
    anchor_out = engine.calculate_bottom_center_anchor(bbox_outside)
    assert engine.is_point_inside_roi(anchor_out, denorm_pts) is False
    print("       Passed: Anchor calculation and ROI containment verified.")

    # 3. Test Monotonic Time-Based Duration & Micro-Movement
    print("[3/6] Testing Monotonic Time-Based Duration & Micro-Movement...")
    frame = np.zeros((height, width, 3), dtype=np.uint8)
    cam = "test_cam"

    # Frame 1: Angkot_01 enters ROI at t = 100.0s
    t0 = 100.0
    det_f1 = [{"track_id": "Angkot_01", "raw_track_id": 1, "bbox": [500, 400, 700, 700], "confidence": 0.9}]
    res1 = engine.process_frame(cam, frame, det_f1, norm_roi, threshold_seconds=3, frame_time_mono=t0)
    s1 = engine.vehicle_timers[cam]["Angkot_01"]
    assert s1.duration_seconds == 0
    assert s1.is_violation is False
    assert len(res1.new_violations) == 0
    print("       t=100.0s: Angkot_01 enters ROI, duration = 0s (No violation yet)")

    # Frame 2: Angkot_01 creeps forward at t = 101.0s (micro-movement: 500->515, 700->705)
    t1 = 101.0
    det_f2 = [{"track_id": "Angkot_01", "raw_track_id": 1, "bbox": [515, 405, 715, 705], "confidence": 0.9}]
    res2 = engine.process_frame(cam, frame, det_f2, norm_roi, threshold_seconds=3, frame_time_mono=t1)
    s2 = engine.vehicle_timers[cam]["Angkot_01"]
    assert s2.duration_seconds == 1
    assert s2.is_stationary is True
    assert s2.is_violation is False
    print(f"       t=101.0s: Micro-movement tolerated (v={s2.velocity_px_s:.1f}px/s), duration = 1s")

    # Frame 3: Angkot_01 still inside at t = 102.0s
    t2 = 102.0
    det_f3 = [{"track_id": "Angkot_01", "raw_track_id": 1, "bbox": [520, 405, 720, 705], "confidence": 0.9}]
    res3 = engine.process_frame(cam, frame, det_f3, norm_roi, threshold_seconds=3, frame_time_mono=t2)
    s3 = engine.vehicle_timers[cam]["Angkot_01"]
    assert s3.duration_seconds == 2
    assert s3.is_violation is False
    print("       t=102.0s: Angkot_01 duration = 2s")

    # Frame 4: Angkot_01 reaches threshold at t = 103.0s (3s threshold)
    t3 = 103.0
    det_f4 = [{"track_id": "Angkot_01", "raw_track_id": 1, "bbox": [522, 405, 722, 705], "confidence": 0.9}]
    res4 = engine.process_frame(cam, frame, det_f4, norm_roi, threshold_seconds=3, frame_time_mono=t3)
    s4 = engine.vehicle_timers[cam]["Angkot_01"]
    assert s4.duration_seconds == 3
    assert s4.is_violation is True
    assert s4.is_captured is True
    assert len(res4.new_violations) == 1
    assert res4.new_violations[0].track_id == "Angkot_01"
    print("       t=103.0s: VIOLATION TRIGGERED! Auto-Capture signal generated.")

    # Frame 5: Angkot_01 still loitering at t = 104.0s
    # Single-capture lock MUST prevent duplicate Auto-Capture trigger!
    t4 = 104.0
    res5 = engine.process_frame(cam, frame, det_f4, norm_roi, threshold_seconds=3, frame_time_mono=t4)
    s5 = engine.vehicle_timers[cam]["Angkot_01"]
    assert s5.duration_seconds == 4
    assert s5.is_violation is True
    assert len(res5.new_violations) == 0  # No duplicate capture!
    print("       t=104.0s: Duration = 4s. Single-capture lock verified (No duplicate capture).")

    # 4. Test Time-Based Occlusion Grace Period
    print("[4/6] Testing Time-Based Occlusion Grace Period (5.0 seconds)...")
    # Vehicle occluded at t = 105.0s and t = 107.0s (not detected in frame)
    empty_det = []
    res_occ1 = engine.process_frame(cam, frame, empty_det, norm_roi, threshold_seconds=3, frame_time_mono=105.0)
    res_occ2 = engine.process_frame(cam, frame, empty_det, norm_roi, threshold_seconds=3, frame_time_mono=107.0)
    assert "Angkot_01" in engine.vehicle_timers[cam]
    # During occlusion, duration should freeze at last seen inside (4s) to avoid ghost inflation
    assert engine.vehicle_timers[cam]["Angkot_01"].duration_seconds == 4
    assert engine.vehicle_timers[cam]["Angkot_01"].missed_seconds == 3.0  # 107.0 - 104.0
    print("       Occluded for 3.0s: Timer preserved at 4s without ghost inflation (Grace period active)")

    # Vehicle reappears inside ROI at t = 108.0s (within 5.0s grace period)
    t_reappear = 108.0
    det_reappear = [{"track_id": "Angkot_01", "raw_track_id": 1, "bbox": [525, 405, 725, 705], "confidence": 0.9}]
    res_reappear = engine.process_frame(cam, frame, det_reappear, norm_roi, threshold_seconds=3, frame_time_mono=t_reappear)
    s_reappear = engine.vehicle_timers[cam]["Angkot_01"]
    # Reappearance catches up: 108.0 - 100.0 = 8s
    assert s_reappear.duration_seconds == 8
    assert s_reappear.missed_seconds == 0.0
    print("       Reappeared at t=108.0s: Continuous loitering resumed cleanly to 8s.")

    # Assign event_id to simulate DB capture logging
    s_reappear.event_id = "test-event-uuid-001"

    # Vehicle occluded past grace period: t = 114.0s (> 5.0s since 108.0s)
    res_expire = engine.process_frame(cam, frame, empty_det, norm_roi, threshold_seconds=3, frame_time_mono=114.0)
    assert "Angkot_01" not in engine.vehicle_timers[cam]
    assert len(res_expire.departed_violations) == 1
    assert res_expire.departed_violations[0].duration_seconds == 8  # Frozen at last seen inside!
    print("       Absent > 5.0s: Track cleanly expired. Final departed duration locked to 8s (No ghost time).")

    # 5. Test Fast Moving Vehicle (Velocity Threshold)
    print("[5/6] Testing Fast-Moving Vehicle (Not Stationary)...")
    # Angkot_Fast enters at t = 200.0s at x=200
    det_fast1 = [{"track_id": "Angkot_Fast", "raw_track_id": 2, "bbox": [200, 400, 350, 600], "confidence": 0.9}]
    engine.process_frame(cam, frame, det_fast1, norm_roi, threshold_seconds=3, frame_time_mono=200.0)

    # Moves 200 pixels in 1 second (v = 200 px/s > 35 px/s threshold)
    det_fast2 = [{"track_id": "Angkot_Fast", "raw_track_id": 2, "bbox": [400, 400, 550, 600], "confidence": 0.9}]
    res_fast = engine.process_frame(cam, frame, det_fast2, norm_roi, threshold_seconds=3, frame_time_mono=201.0)
    s_fast = engine.vehicle_timers[cam]["Angkot_Fast"]
    assert s_fast.is_stationary is False
    assert s_fast.velocity_px_s >= 100.0
    print(f"       Fast vehicle detected: velocity={s_fast.velocity_px_s:.1f}px/s, is_stationary=False.")

    # 6. Test OpenCV Annotations
    print("[6/6] Testing OpenCV Visual Annotations...")
    test_det = [
        {"track_id": "Angkot_Normal", "raw_track_id": 3, "bbox": [50, 50, 150, 150], "confidence": 0.95},
        {"track_id": "Angkot_Inside", "raw_track_id": 4, "bbox": [600, 400, 800, 700], "confidence": 0.88},
    ]
    res_vis = engine.process_frame(cam, frame, test_det, norm_roi, threshold_seconds=10, frame_time_mono=300.0)
    assert res_vis.annotated_frame.shape == (height, width, 3)
    assert res_vis.annotated_frame.sum() > 0
    print("       Passed: Visual annotations rendered on frame.")

    print("==================================================================")
    print("ALL TIME-BASED LOITERING ENGINE TESTS PASSED SUCCESSFULLY!")
    print("==================================================================")


if __name__ == "__main__":
    test_loitering_engine_full_suite()
