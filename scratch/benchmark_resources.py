import os
import sys
import time
from pathlib import Path
import psutil

backend_dir = Path(r"c:\Users\Daffa\Documents\Coolyeah\Academic\Semester 5\Visual Komputer Cerdas\siloter-project\backend")
if str(backend_dir) not in sys.path:
    sys.path.insert(0, str(backend_dir))

import onnxruntime as ort
import numpy as np


def run_benchmark():
    print("=" * 65)
    print("STEP 5: ONNX RUNTIME HARDWARE & PERFORMANCE BENCHMARK")
    print("=" * 65)

    # 1. Hardware & Providers Inspection
    available_providers = ort.get_available_providers()
    print(f"[1] Available ONNX Runtime Providers: {available_providers}")

    # Check CUDA / GPU
    cuda_available = "CUDAExecutionProvider" in available_providers
    print(f"    - CUDA Execution Provider Available: {cuda_available}")

    # Check CPU cores
    cpu_count_logical = psutil.cpu_count(logical=True)
    cpu_count_physical = psutil.cpu_count(logical=False)
    mem_total_gb = psutil.virtual_memory().total / (1024 ** 3)
    print(f"    - CPU Physical Cores: {cpu_count_physical}, Logical Cores: {cpu_count_logical}")
    print(f"    - Total System RAM: {mem_total_gb:.2f} GB")

    # 2. Inspect active model path
    from app.services.detector_tracker import detector_service
    model_path = detector_service.active_weight_path
    print(f"\n[2] Active Model Path: {model_path} (exists={model_path.exists()})")

    # 3. Benchmark Inference Latency & Thread Tuning
    print(f"\n[3] Testing ONNX Session Options & Thread Tuning on: {model_path.name}")

    thread_configs = [
        {"intra": 0, "inter": 0, "label": "Default (Auto / System Default)"},
        {"intra": 2, "inter": 1, "label": "intra=2, inter=1 (Isolated Per-Camera)"},
        {"intra": 4, "inter": 1, "label": "intra=4, inter=1"},
    ]

    dummy_input = np.random.rand(1, 3, 640, 640).astype(np.float32)

    for cfg in thread_configs:
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = cfg["intra"]
        opts.inter_op_num_threads = cfg["inter"]
        opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL

        sess = ort.InferenceSession(str(model_path), sess_options=opts, providers=["CPUExecutionProvider"])
        input_name = sess.get_inputs()[0].name

        # Warm-up run
        sess.run(None, {input_name: dummy_input})

        # Measure 10 runs
        latencies = []
        for _ in range(10):
            t0 = time.perf_counter()
            sess.run(None, {input_name: dummy_input})
            latencies.append((time.perf_counter() - t0) * 1000.0)

        avg_lat = sum(latencies) / len(latencies)
        min_lat = min(latencies)
        max_lat = max(latencies)
        print(f"    [{cfg['label']}]: avg={avg_lat:.2f}ms, min={min_lat:.2f}ms, max={max_lat:.2f}ms")

    # 4. Multi-Camera Concurrency Benchmark (3 Cameras)
    print("\n[4] Concurrency Benchmark: Running 3 Cameras Concurrently (Empang, Surken, Balaikota)...")
    from app.services.stream_manager import StreamManager

    manager = StreamManager()
    manager.initialize_default_cameras()
    # In sandbox/offline mode, engage fallback video immediately for fast benchmarking
    for code, worker in manager._workers.items():
        worker.max_hls_retries = 0
    manager.start_all()

    # Let workers run for 10 seconds to collect real steady-state metrics
    print("    Letting 3 camera ingest and AI workers run for 10 seconds...")
    cpu_measurements = []
    mem_measurements = []

    for _ in range(10):
        time.sleep(1.0)
        cpu_measurements.append(psutil.cpu_percent(interval=None))
        mem_measurements.append(psutil.virtual_memory().percent)

    # Collect stats
    all_statuses = manager.get_all_statuses()
    manager.stop_all()

    print("\n" + "=" * 65)
    print("MULTI-CAMERA BENCHMARK RESULTS (3 CAMERAS CONCURRENT):")
    print("=" * 65)
    for code, cam_info in all_statuses.items():
        print(f"  Camera '{code}':")
        print(f"    - Status: {cam_info['status']}")
        print(f"    - Source Video FPS: {cam_info.get('source_fps', 0.0)}")
        print(f"    - AI Inference FPS: {cam_info.get('ai_fps', 0.0)}")
        print(f"    - Inference Latency: {cam_info.get('inference_ms', 0.0):.2f} ms")
        print(f"    - Frame Age (Buffer Latency): {cam_info.get('frame_age_ms', 0.0):.1f} ms")

    avg_cpu = sum(cpu_measurements) / len(cpu_measurements)
    max_cpu = max(cpu_measurements)
    avg_mem = sum(mem_measurements) / len(mem_measurements)
    print(f"\n  System Resource Utilization:")
    print(f"    - Average CPU Load: {avg_cpu:.1f}% (Peak: {max_cpu:.1f}%)")
    print(f"    - Average RAM Usage: {avg_mem:.1f}%")
    print("=" * 65)


if __name__ == "__main__":
    run_benchmark()
