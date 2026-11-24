import sys
import time
from pathlib import Path
import numpy as np

backend_dir = Path(r"c:\Users\Daffa\Documents\Coolyeah\Academic\Semester 5\Visual Komputer Cerdas\siloter-project\backend")
if str(backend_dir) not in sys.path:
    sys.path.insert(0, str(backend_dir))

from app.services.capture_logger import capture_logger
from app.services.loitering_engine import TrackLoiteringState


def test_async_event_throughput():
    print("==================================================================")
    print("TESTING ASYNCHRONOUS NON-BLOCKING EVENT QUEUE")
    print("==================================================================")

    frame = np.zeros((1080, 1920, 3), dtype=np.uint8)

    # Simulate 5 violations triggering in rapid succession
    enqueue_times = []
    records = []

    for i in range(5):
        state = TrackLoiteringState(
            track_id=f"Angkot_Perf_{i}",
            raw_track_id=100 + i,
            first_seen_inside_mono=time.monotonic() - 60.0,
            last_seen_inside_mono=time.monotonic(),
            duration_seconds=60,
            inside_roi=True,
            is_violation=True,
            is_captured=False,
            last_bbox=[300, 400, 500, 700],
        )

        t0 = time.perf_counter()
        rec = capture_logger.log_and_broadcast_violation(
            camera_code="empang",
            camera_name="Jl. Djuanda - Empang",
            vehicle_state=state,
            annotated_frame=frame,
            model_used="YOLOv8s",
            inference_ms=15.0,
            threshold_seconds=60,
            sync=False,  # Non-blocking async queue
        )
        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        enqueue_times.append(elapsed_ms)
        records.append(rec)
        print(f"    Event {rec['id'][:8]} enqueued in {elapsed_ms:.2f}ms (Status: {rec['processing_status']})")

    avg_ms = sum(enqueue_times) / len(enqueue_times)
    max_ms = max(enqueue_times)
    print(f"\n    Average AI Thread Blocking Time: {avg_ms:.2f}ms (Max: {max_ms:.2f}ms)")
    assert max_ms < 15.0, f"AI thread was blocked too long: {max_ms}ms"

    # Wait for the background worker to drain the queue
    print("\nWaiting for background worker to process evidence and watermark...")
    for rec in records:
        finished = capture_logger.wait_for_completion(rec["id"], timeout=5.0)
        assert finished is True, f"Event {rec['id']} failed to complete in background"

    print("All 5 events processed successfully in background!")
    print("==================================================================")
    print("ASYNCHRONOUS EVENT PROCESSING VERIFIED!")
    print("==================================================================")


if __name__ == "__main__":
    test_async_event_throughput()
