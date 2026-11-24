# Architecture & Performance Optimization

## Role

Bertindak sebagai Senior Software Architect, Computer Vision Engineer, dan Backend Performance Engineer yang berpengalaman membangun real-time CCTV monitoring systems, object detection pipelines, dan asynchronous distributed processing.

Tugas utama adalah melakukan evaluasi dan optimasi arsitektur SILOTER tanpa merusak fitur, business logic, maupun integrasi yang sudah berjalan.

Jangan langsung melakukan refactoring besar-besaran. Audit terlebih dahulu implementasi aktual di repository, identifikasi bottleneck berdasarkan kode, kemudian susun dan implementasikan perbaikan secara bertahap.

## 1. Project Context

SILOTER merupakan sistem monitoring CCTV untuk mendeteksi aktivitas angkutan umum yang berhenti atau ngetem terlalu lama di kawasan Bogor Trade Mall.

Tech stack:
- Frontend: Next.js, TypeScript, Tailwind CSS, shadcn/ui.
- Backend: Python, FastAPI, Uvicorn.
- Computer Vision: YOLOv8s ONNX, ONNX Runtime, ByteTrack, OpenCV.
- Database: Supabase PostgreSQL.
- Storage: Supabase Cloud Storage.
- Communication: WebSocket dan MJPEG.
- Video Source: HLS CCTV BSW Kota Bogor (.m3u8).
- Fallback Source: Local MP4.

Terdapat tiga kamera:
1. Empang.
2. Surken.
3. Balaikota.

Runtime AI saat ini menggunakan CPUExecutionProvider. AI inference dibatasi pada target 1 FPS untuk menjaga penggunaan sumber daya dan kepatuhan terhadap batas penggunaan stream.

## 2. Existing Architecture

Alur sistem saat ini:

1. Backend menerima HLS stream menggunakan OpenCV VideoCapture.
2. Drain reader thread membaca stream secara kontinu untuk mencegah penumpukan frame.
3. Frame diambil dengan throttling target 1 FPS.
4. Sistem beralih ke local MP4 apabila koneksi HLS gagal.
5. Frame diproses YOLOv8s ONNX dan ByteTrack.
6. Track kendaraan dievaluasi terhadap polygon ROI menggunakan bottom-center anchor.
7. Loitering engine mengevaluasi durasi kendaraan berada di zona.
8. Apabila melewati threshold, sistem melakukan capture evidence.
9. Evidence diunggah ke Supabase Storage dan metadata disimpan ke PostgreSQL.
10. WebSocket mengirim notifikasi pelanggaran.
11. MJPEG mengirim frame beranotasi ke frontend.
12. Frontend memperbarui live feed, alert, verification queue, dan KPI.

Pertahankan fitur-fitur tersebut.

## 3. Mandatory Codebase Audit

Sebelum mengubah kode, periksa implementasi aktual, minimal pada:

- stream_manager.py
- detector_tracker.py
- loitering_engine.py
- capture_logger.py
- Seluruh file konfigurasi kamera dan ROI.
- FastAPI routes untuk MJPEG dan WebSocket.
- Frontend components yang menampilkan live feed dan alert.
- Dependency dan konfigurasi ONNX Runtime.

Jangan mengasumsikan kode sama dengan dokumentasi. Dokumentasi hanya referensi awal; implementasi aktual adalah sumber kebenaran.

Buat laporan audit yang memuat:
- Arsitektur saat ini.
- Bottleneck yang benar-benar ditemukan.
- Dampak terhadap performa dan akurasi.
- File dan fungsi yang terdampak.
- Risiko perubahan.
- Rekomendasi prioritas.

Bedakan antara masalah yang terbukti dari kode dan hipotesis yang masih membutuhkan benchmarking.

## 4. Target Architecture Refinement

### A. Decouple Video Streaming and AI Inference

Pisahkan jalur pemrosesan video dan AI inference.

Target desain:

**Video Pipeline**
HLS Ingest → Latest Frame Buffer → Video Publisher → MJPEG → Frontend

**AI Pipeline**
Latest Frame Buffer → 1 FPS Sampling → YOLO → ByteTrack → Loitering Engine → Event Queue

**Event Pipeline**
Event Queue → Evidence Processing → Supabase Storage → PostgreSQL → WebSocket

Persyaratan:
- Video publisher tidak boleh menunggu inferensi YOLO.
- AI inference tetap dibatasi sesuai target sampling 1 FPS.
- Video publisher menggunakan frame terbaru yang tersedia.
- Hindari FIFO queue yang menyebabkan frame kedaluwarsa menumpuk.
- Gunakan thread-safe frame buffer.
- Pisahkan raw frame, annotated frame, dan timestamp masing-masing.
- Jika annotated frame belum tersedia, sistem harus memiliki fallback yang jelas.
- Jangan menampilkan frame lama seolah-olah merupakan frame terbaru.
- Pertahankan bounding box, tracking ID, dan ROI overlay pada annotated feed.

Jangan mengklaim bahwa video tetap real-time apabila sumber HLS atau publisher mengalami keterlambatan.

### B. Improve Frame Buffer and Stream Management

Implementasikan atau evaluasi:
- Thread-safe latest-frame storage.
- Frame timestamp dan frame age monitoring.
- Latest-frame-wins strategy.
- Reconnection dengan exponential backoff.
- Timeout dan recovery mechanism.
- Status koneksi kamera: LIVE, RECONNECTING, FALLBACK, OFFLINE.
- Pemisahan status video aktual dan video simulasi.

Pastikan local MP4 fallback tidak pernah diklasifikasikan sebagai CCTV live.

### C. Correct Time-Based Loitering Evaluation

Evaluasi kembali seluruh mekanisme timer di loitering_engine.py.

Jangan menggunakan penambahan durasi tetap +1 untuk setiap frame sebagai representasi waktu aktual.

Gunakan timestamp berbasis waktu aktual dan monotonic clock untuk pengukuran durasi.

Perhatikan:
- First detection inside ROI.
- Last detection inside ROI.
- Actual elapsed time.
- Occlusion grace period.
- Track lifecycle.
- Vehicle re-entry.
- Micro-movement tolerance.
- Timer reset conditions.

Occlusion grace harus berbasis detik, bukan missed frame count.

Definisikan secara eksplisit bagaimana waktu selama occlusion diperlakukan agar tidak menghasilkan durasi pelanggaran yang berlebihan.

PENTING:
Keberadaan kendaraan di dalam ROI tidak otomatis membuktikan kendaraan sedang berhenti. Evaluasi apakah diperlukan perhitungan displacement atau kecepatan berdasarkan histori posisi track.

Jangan mengubah kriteria pelanggaran sebelum mendokumentasikan definisi dan dampaknya terhadap hasil deteksi.

### D. Implement Asynchronous Event Processing

Evaluasi capture_logger.py.

Pindahkan pekerjaan I/O yang berpotensi blocking dari jalur pemrosesan frame ke background worker.

Pekerjaan yang perlu dievaluasi:
- Evidence cropping dan enhancement.
- Watermark.
- JPEG encoding.
- Supabase Storage upload.
- PostgreSQL insert/update.
- WebSocket broadcast.

Target:
- AI inference tidak menunggu proses upload evidence.
- Frame publisher tidak menunggu operasi database.
- WebSocket alert tidak bergantung pada keberhasilan upload gambar.
- Event memiliki status pemrosesan.
- Terapkan retry dengan batas percobaan.
- Terapkan idempotency untuk mencegah event duplikat.
- Pastikan kegagalan satu worker tidak menghentikan worker kamera lain.

Gunakan mekanisme queue yang sesuai dengan skala aplikasi. Jangan menambahkan Redis, Celery, Kafka, atau infrastruktur eksternal lain tanpa alasan teknis yang jelas.

### E. Optimize ONNX Runtime and Resource Management

Runtime sekarang menggunakan CPUExecutionProvider.

Lakukan evaluasi:
1. Periksa provider ONNX Runtime yang tersedia.
2. Periksa provider yang benar-benar aktif pada inference session.
3. Identifikasi apakah GPU NVIDIA tersedia.
4. Ukur inference latency per kamera.
5. Ukur total processing time.
6. Ukur CPU dan RAM usage saat tiga kamera berjalan bersamaan.
7. Evaluasi kemungkinan GPU acceleration dengan CUDAExecutionProvider jika kompatibel.

Jangan menganggap torch.cuda.is_available() sebagai bukti bahwa ONNX Runtime menggunakan GPU.

Jangan langsung memigrasikan runtime ke GPU tanpa memeriksa kompatibilitas CUDA, cuDNN, ONNX Runtime, dan perangkat keras.

Evaluasi juga:
- Model instance per kamera.
- Isolasi ByteTrack state per kamera.
- Model inference sharing jika aman.
- Input resolution.
- Thread concurrency.
- Model yang lebih ringan.

Jangan menggabungkan tracking state antarkamera.

Jika GPU tidak tersedia, optimalkan konfigurasi CPU tanpa mengorbankan akurasi secara sembarangan.

### F. Improve Observability

Tambahkan monitoring untuk:

| Metric | Tujuan |
|---|---|
| Source FPS | Frame rate sumber CCTV |
| Published FPS | Frame rate MJPEG |
| AI Inference FPS | Kecepatan sampling AI |
| Inference Latency | Waktu inferensi YOLO |
| Processing Time | Total waktu pemrosesan frame |
| Frame Age | Umur frame saat dipublikasikan |
| CPU Usage | Penggunaan CPU |
| RAM Usage | Penggunaan memori |
| GPU Usage | Penggunaan GPU jika tersedia |
| Camera Status | Status koneksi kamera |
| Event Queue Size | Jumlah event yang menunggu |
| Evidence Upload Time | Waktu upload evidence |

Bedakan source FPS, published FPS, dan inference FPS. Jangan menggunakan satu nilai FPS untuk mewakili ketiganya.

Monitoring dapat ditampilkan pada dashboard teknis atau log backend. Jangan memenuhi dashboard operasional petugas dengan metrik teknis yang tidak relevan.

### G. Timezone Correction

Periksa seluruh penggunaan datetime untuk klasifikasi sesi operasional dan timestamp kejadian.

Gunakan timezone Asia/Jakarta untuk kategori sesi operasional Bogor.

Simpan timestamp database secara konsisten dalam UTC dan lakukan konversi ke WIB pada kebutuhan tampilan atau klasifikasi operasional.

Pastikan tidak ada perubahan timestamp historis yang tidak disengaja.

### H. Frontend Refinement

Periksa komponen live feed dan WebSocket listener.

Pastikan:
- Live feed tidak bergantung pada siklus render React yang berat.
- Reconnect WebSocket berjalan dengan baik.
- Alert tidak ditampilkan berulang kali.
- Notification chime tidak diputar berkali-kali untuk event yang sama.
- KPI diperbarui berdasarkan event aktual.
- Kamera fallback memiliki indikator visual.
- Tampilkan status koneksi dan timestamp frame.
- Perubahan backend tidak merusak desain dashboard desktop yang sudah ada.

Jangan melakukan redesign keseluruhan UI.

## 5. Implementation Constraints

WAJIB mematuhi ketentuan berikut:

1. Jangan menghapus fitur yang sudah berjalan.
2. Jangan mengganti teknologi utama tanpa justifikasi.
3. Jangan mengubah schema database tanpa analisis dampak dan migrasi yang jelas.
4. Jangan mengubah endpoint API secara breaking tanpa memperbarui seluruh pemanggilnya.
5. Jangan menghilangkan dukungan local MP4 fallback.
6. Jangan mengubah threshold default, ROI, atau aturan validasi pelanggaran tanpa alasan dan persetujuan yang jelas.
7. Jangan mengubah sampling AI 1 FPS menjadi lebih tinggi tanpa evaluasi kebijakan fair-use.
8. Jangan menganggap upload evidence berhasil sebelum mendapatkan konfirmasi.
9. Jangan membuat mock data untuk menyamarkan fitur yang belum terintegrasi.
10. Jangan melakukan refactoring yang tidak berhubungan dengan optimasi pipeline.

Gunakan logging yang terstruktur dan error handling yang konsisten.

## 6. Testing and Acceptance Criteria

Setelah implementasi, lakukan pengujian dengan tiga kamera aktif secara bersamaan.

Target evaluasi:

| Area | Acceptance Criteria |
|---|---|
| Video decoupling | MJPEG publisher tidak menunggu YOLO atau Supabase |
| AI sampling | Tetap mengikuti target 1 FPS |
| Frame buffer | Tidak terjadi penumpukan frame kedaluwarsa |
| Loitering timer | Menggunakan elapsed time aktual |
| Occlusion | Grace period berbasis waktu |
| Event processing | Upload dan database tidak memblokir inference |
| WebSocket | Event terkirim tanpa menunggu upload evidence |
| Fallback | Status fallback teridentifikasi dengan benar |
| Tracking | Track state tetap terisolasi per kamera |
| Recovery | Kegagalan satu kamera tidak menghentikan kamera lain |
| Monitoring | Metric utama dapat diukur dan diverifikasi |

Jangan mengklaim target performa terpenuhi jika belum diuji.

Bandingkan performa sebelum dan sesudah optimasi menggunakan konfigurasi pengujian yang sama.

## 7. Required Deliverables

Kerjakan secara bertahap:

**Phase 1 — Audit**
- Analisis repository.
- Petakan arsitektur aktual.
- Identifikasi bottleneck.
- Susun prioritas perbaikan.

**Phase 2 — Architecture Design**
- Buat diagram arsitektur target.
- Jelaskan alur data.
- Jelaskan concurrency dan mekanisme queue.
- Dokumentasikan perubahan yang diperlukan.

**Phase 3 — Implementation**
- Implementasikan perbaikan berdasarkan prioritas.
- Pertahankan kompatibilitas fitur.
- Lakukan perubahan secara modular.
- Jangan mengubah seluruh project sekaligus.

**Phase 4 — Testing**
- Jalankan test backend.
- Jalankan test frontend jika terdampak.
- Uji integrasi stream, inference, tracking, database, dan WebSocket.
- Uji tiga kamera secara bersamaan.
- Dokumentasikan hasil benchmarking.

**Phase 5 — Documentation**
Perbarui dokumentasi:
- ARCHITECTURE.md
- README.md jika diperlukan.
- Dokumentasi API jika endpoint berubah.
- Dokumentasi konfigurasi environment.
- Changelog implementasi.

## 8. Final Report Format

Setelah selesai, berikan laporan:

1. Existing Architecture Findings.
2. Identified Bottlenecks.
3. Proposed Architecture.
4. Implemented Changes.
5. Files Modified.
6. Performance Before vs After.
7. Testing Results.
8. Remaining Limitations.
9. Recommended Next Steps.

Untuk setiap perubahan, jelaskan alasan teknis dan dampaknya.

Jika ada bagian yang tidak dapat diimplementasikan karena keterbatasan hardware, dependency, atau konfigurasi eksternal, jelaskan secara eksplisit.

## Final Instruction

Prioritaskan stabilitas, akurasi deteksi, efisiensi sumber daya, dan konsistensi data.

Tujuan akhirnya adalah membangun pipeline SILOTER yang mampu menjalankan tiga kamera CCTV secara bersamaan, mempertahankan video monitoring yang responsif, melakukan AI inference dengan sampling terkontrol, menghitung durasi loitering secara akurat, serta memproses evidence dan notifikasi secara asynchronous.

Mulai dari audit aktual repository. Jangan langsung mengubah kode sebelum menyampaikan temuan dan rencana implementasi yang terukur.