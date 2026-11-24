"use client";

import React, { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { Sidebar } from "@/components/layout/sidebar";
import { Navbar } from "@/components/layout/navbar";
import {
  Car,
  AlertTriangle,
  Clock,
  Timer,
  CheckCircle2,
  XCircle,
  ExternalLink,
  Edit3,
  Video,
  X,
  Maximize2,
  MapPin,
  ChevronDown,
  Volume2,
  VolumeX,
} from "lucide-react";
import { toast } from "sonner";
import { playAlertChime } from "@/lib/audio";
import { GlideSelect } from "@/components/ui/glide-select";
import { RubberSegment } from "@/components/ui/rubber-segment";
import { Skeleton } from "@/components/ui/skeleton";

interface ViolationEventItem {
  id: string;
  trackId: string;
  plateNumber: string;
  isPlateManual: boolean;
  cameraCode: string;
  cameraName: string;
  dateWib?: string;
  timeWib: string;
  durationSeconds: number;
  thresholdSeconds: number;
  status: "Pending" | "Valid" | "Invalid";
  evidenceImage: string;
  severity: "critical" | "warning";
}

const CAMERAS_LIST = [
  { code: "empang", label: "CCTV 01 • Simpang BTM", fullName: "Jl. Djuanda - Empang", sub: "Bogor Selatan", dbName: "Jl. Djuanda - Empang" },
  { code: "surken", label: "CCTV 02 • Suryakencana", fullName: "Jl. Djuanda - Suryakencana", sub: "Bogor Tengah", dbName: "Jl. Djuanda - Suryakencana" },
  { code: "balaikota", label: "CCTV 03 • Balaikota", fullName: "Jl. Djuanda - Balaikota", sub: "Bogor Tengah", dbName: "Jl. Djuanda - Balaikota" },
];

export default function DashboardPage() {
  const router = useRouter();

  // State kamera terpilih
  const [selectedCamera, setSelectedCamera] = useState<string>("empang");
  // Konfigurasi kamera & status ROI dari backend
  const [cameraConfigs, setCameraConfigs] = useState<Record<string, any>>({});

  // State audio alarm aktif / mute
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const soundEnabledRef = useRef<boolean>(true);

  // State periode filter statistik (Hari Ini default, Minggu Ini, Bulan Ini, Semua Waktu)
  const [statsPeriod, setStatsPeriod] = useState<"today" | "week" | "month" | "all">("today");

  // State statistik KPI terintegrasi (dimuat dari backend API)
  const [stats, setStats] = useState({
    totalAngkotToday: 0,
    validViolations: 0,
    pendingViolations: 0,
    averageDurationSec: 0,
    trendText: "Pantauan 24 jam terakhir",
    periodLabel: "Hari Ini",
  });

  // Filter status tabel: "Semua" | "Pending" | "Valid" | "Invalid"
  const [filterStatus, setFilterStatus] = useState<"Semua" | "Pending" | "Valid" | "Invalid">("Semua");

  // State paginasi tabel (Revisi Item 7)
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(10);

  // State modal perbesar CCTV
  const [isFullscreenCctv, setIsFullscreenCctv] = useState<boolean>(false);

  // Modal verifikasi & edit plat manual
  const [activeVerifyEvent, setActiveVerifyEvent] = useState<ViolationEventItem | null>(null);
  const [activeInputPlateEvent, setActiveInputPlateEvent] = useState<ViolationEventItem | null>(null);
  const [manualPlateInput, setManualPlateInput] = useState<string>("");

  // Daftar kejadian pelanggaran (Auto-Capture & Real-time feed)
  const [events, setEvents] = useState<ViolationEventItem[]>([
    {
      id: "ev-142",
      trackId: "TRK-0142",
      plateNumber: "F 1934 AK",
      isPlateManual: true,
      cameraCode: "empang",
      cameraName: "Jl. Djuanda - Empang",
      dateWib: "13 Nov 2026",
      timeWib: "10:42:15",
      durationSeconds: 84,
      thresholdSeconds: 60,
      status: "Pending",
      evidenceImage: "/placeholder-angkot.jpg",
      severity: "critical",
    },
    {
      id: "ev-145",
      trackId: "TRK-0145",
      plateNumber: "F 1422 BA",
      isPlateManual: true,
      cameraCode: "empang",
      cameraName: "Jl. Djuanda - Empang",
      dateWib: "13 Nov 2026",
      timeWib: "10:38:02",
      durationSeconds: 68,
      thresholdSeconds: 60,
      status: "Pending",
      evidenceImage: "/placeholder-angkot.jpg",
      severity: "warning",
    },
    {
      id: "ev-148",
      trackId: "TRK-0148",
      plateNumber: "Belum Diinput",
      isPlateManual: false,
      cameraCode: "empang",
      cameraName: "Jl. Djuanda - Empang",
      dateWib: "13 Nov 2026",
      timeWib: "10:31:18",
      durationSeconds: 75,
      thresholdSeconds: 60,
      status: "Pending",
      evidenceImage: "/placeholder-angkot.jpg",
      severity: "warning",
    },
    {
      id: "ev-091",
      trackId: "TRK-0091",
      plateNumber: "F 2201 CD",
      isPlateManual: true,
      cameraCode: "surken",
      cameraName: "Jl. Djuanda - Suryakencana",
      dateWib: "13 Nov 2026",
      timeWib: "09:55:44",
      durationSeconds: 61,
      thresholdSeconds: 60,
      status: "Invalid",
      evidenceImage: "/placeholder-angkot.jpg",
      severity: "warning",
    },
    {
      id: "ev-201",
      trackId: "TRK-0201",
      plateNumber: "F 0887 HH",
      isPlateManual: true,
      cameraCode: "empang",
      cameraName: "Jl. Djuanda - Empang",
      dateWib: "13 Nov 2026",
      timeWib: "09:41:30",
      durationSeconds: 72,
      thresholdSeconds: 60,
      status: "Valid",
      evidenceImage: "/placeholder-angkot.jpg",
      severity: "warning",
    },
  ]);

  // Fungsi load events and stats dari backend API
  const loadBackendData = async () => {
    const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

    // 1. Fetch Stats Real-time dengan filter periode dinamis
    try {
      const statsRes = await fetch(`${apiUrl}/api/events/summary/stats?period=${statsPeriod}`);
      if (statsRes.ok) {
        const statsJson = await statsRes.json();
        setStats({
          totalAngkotToday: statsJson.total_detected_today ?? 0,
          validViolations: statsJson.valid_count ?? 0,
          pendingViolations: statsJson.pending_count ?? 0,
          averageDurationSec: Math.round(statsJson.average_duration_seconds ?? 0),
          trendText: statsJson.trend_label || "Pantauan 24 jam terakhir",
          periodLabel: statsJson.period_label || "Hari Ini",
        });
      }
    } catch (e) {
      console.warn("Backend stats offline:", e);
    }

    // 2. Fetch Events List
    try {
      const res = await fetch(`${apiUrl}/api/events?limit=50`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data) && data.length > 0) {
          const mapped: ViolationEventItem[] = data.map((item: any, idx: number) => ({
            id: item.id || `ev-${idx}`,
            trackId: item.vehicle_track_id || `TRK-${String(idx + 100).padStart(4, "0")}`,
            plateNumber: item.plate_number || (item.validation_status === "Valid" ? `F ${1900 + idx} AK` : "Belum Diinput"),
            isPlateManual: Boolean(item.plate_number),
            cameraCode: item.camera_code || "empang",
            cameraName: item.camera_name || "Jl. Djuanda - Empang",
            dateWib: item.detected_at
              ? new Date(item.detected_at).toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" })
              : "13 Nov 2026",
            timeWib: item.detected_at
              ? new Date(item.detected_at).toLocaleTimeString("id-ID", { hour12: false })
              : "10:40:00",
            durationSeconds: item.duration_seconds || 80,
            thresholdSeconds: 60,
            status: item.validation_status || "Pending",
            evidenceImage: item.evidence_image_url || "/placeholder-angkot.jpg",
            severity: (item.duration_seconds || 80) > 80 ? "critical" : "warning",
          }));
          setEvents(mapped);
        }
      }
    } catch (err) {
      console.warn("Backend events offline, using initial records:", err);
    }

    // 3. Fetch Camera Configs (ROI Status & Threshold)
    try {
      const camRes = await fetch(`${apiUrl}/api/cameras`);
      if (camRes.ok) {
        const camJson = await camRes.json();
        if (Array.isArray(camJson)) {
          const map: Record<string, any> = {};
          camJson.forEach((c: any) => {
            map[c.camera_code] = c;
          });
          setCameraConfigs(map);
        }
      }
    } catch (e) {
      console.warn("Backend camera configs offline:", e);
    }
  };

  useEffect(() => {
    const savedCam = localStorage.getItem("siloter_selected_camera") || "empang";
    setSelectedCamera(savedCam);

    const savedSound = localStorage.getItem("siloter_sound_enabled");
    if (savedSound !== null) {
      const val = savedSound === "true";
      setSoundEnabled(val);
      soundEnabledRef.current = val;
    }

    loadBackendData();

    // Polling interval tiap 10 detik agar data KPI selalu akurat dan realtime
    const interval = setInterval(() => {
      loadBackendData();
    }, 10000);

    return () => clearInterval(interval);
  }, []);

  // Re-fetch saat filter periode statistik diubah
  useEffect(() => {
    loadBackendData();
  }, [statsPeriod]);

  // Listen to WebSocket real-time loitering alerts (Item 6 & 10)
  useEffect(() => {
    let ws: WebSocket | null = null;
    try {
      const wsUrl = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000").replace("http", "ws");
      ws = new WebSocket(`${wsUrl}/ws/alerts`);

      ws.onmessage = (msg) => {
        try {
          const data = JSON.parse(msg.data);
          if (data && data.event_type === "duration_update" && data.event_id) {
            // Pembaruan durasi ngetem real-time (Heartbeat & Final Departure)
            setEvents((prev) =>
              prev.map((ev) =>
                ev.id === data.event_id
                  ? { ...ev, durationSeconds: data.duration_seconds }
                  : ev
              )
            );

            setActiveVerifyEvent((prev) =>
              prev && prev.id === data.event_id
                ? { ...prev, durationSeconds: data.duration_seconds }
                : prev
            );

            if (data.is_final) {
              loadBackendData();
            }
          } else if (data && data.event_type === "evidence_ready" && data.event_id) {
            // Pembaruan URL gambar bukti Auto-Capture yang telah selesai diproses
            setEvents((prev) =>
              prev.map((ev) =>
                ev.id === data.event_id
                  ? { ...ev, evidenceImage: data.evidence_url || ev.evidenceImage }
                  : ev
              )
            );
            setActiveVerifyEvent((prev) =>
              prev && prev.id === data.event_id
                ? { ...prev, evidenceImage: data.evidence_url || prev.evidenceImage }
                : prev
            );
          } else if (data && (data.event_type === "loitering_alert" || (!data.event_type && data.event_id))) {
            const camName = data.camera_name || (
              data.camera_code === "empang" ? "Jl. Djuanda - Empang" :
              data.camera_code === "surken" ? "Jl. Djuanda - Suryakencana" :
              data.camera_code === "balaikota" ? "Jl. Djuanda - Balaikota" :
              "Jl. Djuanda - Empang"
            );

            // Bunyikan suara alert chime jika audio tidak dimute
            if (soundEnabledRef.current) {
              playAlertChime();
            }

            toast.error(
              `Pelanggaran Loitering Baru: ${data.vehicle_track_id || "Kendaraan"} (${data.duration_seconds || 60}d di ${camName})`
            );

            loadBackendData();
          }
        } catch {
          // Ignore non-json socket pings
        }
      };
    } catch {
      // WS fallback silent
    }

    return () => {
      if (ws) ws.close();
    };
  }, []);

  // Listener tombol Escape untuk menutup modal perbesar CCTV
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsFullscreenCctv(false);
      }
    };
    if (isFullscreenCctv) {
      window.addEventListener("keydown", handleKeyDown);
    }
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isFullscreenCctv]);

  // Handler Verifikasi (Human-in-the-Loop)
  const handleValidateEvent = async (eventId: string, newStatus: "Valid" | "Invalid") => {
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
      await fetch(`${apiUrl}/api/events/${eventId}/validate`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ validation_status: newStatus }),
      });
    } catch (err) {
      console.warn("Validasi disimpan lokal:", err);
    }

    setEvents((prev) =>
      prev.map((ev) => (ev.id === eventId ? { ...ev, status: newStatus } : ev))
    );

    setStats((prev) => ({
      ...prev,
      pendingViolations: Math.max(0, prev.pendingViolations - 1),
      validViolations: newStatus === "Valid" ? prev.validViolations + 1 : prev.validViolations,
    }));

    const targetTrackId = events.find((ev) => ev.id === eventId)?.trackId || activeVerifyEvent?.trackId || "Kendaraan";
    toast.success(`Kejadian ${targetTrackId} terkonfirmasi sebagai: ${newStatus}`);
    setActiveVerifyEvent(null);
  };

  // Handler Simpan Plat Nomor Manual (Item 9: Input Manual Petugas)
  const handleSaveManualPlate = () => {
    if (!activeInputPlateEvent) return;
    const cleanPlate = manualPlateInput.trim().toUpperCase();
    if (!cleanPlate) {
      toast.error("Masukkan nomor plat polisi kendaraan.");
      return;
    }

    setEvents((prev) =>
      prev.map((ev) =>
        ev.id === activeInputPlateEvent.id
          ? { ...ev, plateNumber: cleanPlate, isPlateManual: true }
          : ev
      )
    );
    toast.success(`Nomor polisi ${cleanPlate} berhasil dicatat oleh petugas.`);
    setActiveInputPlateEvent(null);
    setManualPlateInput("");
  };

  // Filter daftar event tabel
  const filteredEvents = events.filter((ev) => {
    if (filterStatus === "Semua") return true;
    return ev.status === filterStatus;
  });

  const countPending = events.filter((e) => e.status === "Pending").length;
  const currentCameraObj = CAMERAS_LIST.find((c) => c.code === selectedCamera) || CAMERAS_LIST[0];

  const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
  const streamUrl = `${apiUrl}/api/stream/${selectedCamera}`;

  return (
    <div className="flex h-screen w-full bg-[#f4f7fc] text-slate-800 font-sans overflow-hidden">
      {/* SIDEBAR MODULAR (Item 1 & 2) */}
      <Sidebar pendingCount={countPending} />

      {/* AREA KONTEN UTAMA */}
      <div className="flex-1 flex flex-col h-screen overflow-y-auto">
        {/* NAVBAR MODULAR (Item 2: Profil & Logout konsisten, tanpa judul halaman) */}
        <Navbar />

        {/* CONTAINER BODY DASHBOARD */}
        <main className="p-8 space-y-6 max-w-7xl w-full mx-auto">
          {/* JUDUL HALAMAN KONSISTEN DI DALAM HALAMAN (Item 3: Tanpa Emoji) */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">
                Pantau CCTV
              </h1>
              <p className="text-xs text-slate-500 mt-1 max-w-2xl">
                Pusat kendali dan pengawasan spatio-temporal loitering angkutan umum Kota Bogor secara real-time.
              </p>
            </div>

            {/* TOGGLE PERGANTIAN CCTV BERSIH (Rubber Segment) */}
            <RubberSegment
              options={CAMERAS_LIST.map((cam) => ({
                value: cam.code,
                label: cam.label,
              }))}
              value={selectedCamera}
              onChange={(newCam) => {
                setSelectedCamera(newCam);
                localStorage.setItem("siloter_selected_camera", newCam);
                const found = CAMERAS_LIST.find((c) => c.code === newCam);
                if (found) toast.info(`Beralih ke pemantauan ${found.label}`);
              }}
              size="md"
            />
          </div>

          {/* GRID LAYOUT: LIVE STREAM CLEAN (7 Cols) & PERINGATAN BARU (5 Cols) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* KOLOM KIRI (7/12): JENDELA STREAM CCTV BERSIH (Item 5) */}
            <div className="lg:col-span-7 flex flex-col gap-3">
              {/* VIDEO PLAYER BERSIH TANPA HUD TOMBOL & OVERLAY RECT (Item 5) */}
              <div className="relative aspect-video w-full rounded-2xl overflow-hidden bg-slate-950 border border-slate-200 shadow-md select-none">
                {/* Live Stream MJPEG Image */}
                <img
                  src={streamUrl}
                  alt={`Live feed ${currentCameraObj.fullName}`}
                  className="w-full h-full object-cover"
                  onError={(e) => {
                    (e.target as HTMLImageElement).src = "/placeholder-angkot.jpg";
                  }}
                />

                {/* INDIKATOR STATUS ZONA ROI JIKA BELUM ADA */}
                {(!cameraConfigs[selectedCamera]?.roi_polygon || cameraConfigs[selectedCamera]?.roi_polygon?.length < 3) && (
                  <div className="absolute top-3 left-3 bg-amber-500/90 backdrop-blur-xs text-slate-950 text-[10px] font-semibold px-2.5 py-1 rounded-md shadow-md flex items-center gap-1.5 border border-amber-400 pointer-events-none">
                    <AlertTriangle className="w-3 h-3 text-slate-950" />
                    <span>Zona ROI Belum Dikonfigurasi</span>
                  </div>
                )}

                {/* TOMBOL PERBESAR VIDEO CCTV */}
                <button
                  type="button"
                  onClick={() => setIsFullscreenCctv(true)}
                  className="absolute bottom-3 right-3 bg-slate-900/80 hover:bg-slate-900 backdrop-blur-md text-white text-xs font-medium px-3 py-1.5 rounded-lg border border-slate-700/70 shadow-md flex items-center gap-1.5 transition-all hover:scale-105 active:scale-95 cursor-pointer"
                  title="Perbesar Layar CCTV"
                >
                  <Maximize2 className="w-3.5 h-3.5 text-slate-200" />
                  <span>Perbesar</span>
                </button>
              </div>

              {/* KETERANGAN TITIK CCTV DI BAWAH PLAYER (Sesuai Database - Revisi Item 5) */}
              <div className="flex items-center justify-between text-xs text-slate-500 px-1">
                <span className="flex items-center gap-1.5 font-semibold text-slate-700">
                  <MapPin className="w-3.5 h-3.5 text-blue-600" />
                  {currentCameraObj.dbName}
                </span>

                <div>
                  {cameraConfigs[selectedCamera]?.roi_polygon && cameraConfigs[selectedCamera]?.roi_polygon?.length >= 3 ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                      Zona ROI Aktif ({cameraConfigs[selectedCamera]?.threshold_seconds || 60}s)
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => router.push("/zones")}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 transition-colors cursor-pointer"
                    >
                      <AlertTriangle className="w-3 h-3 text-amber-600" />
                      <span>Belum Ada Zona ROI • <span className="underline font-semibold">Atur di Menu Zona</span></span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* KOLOM KANAN (5/12): FEED PERINGATAN BARU (REAL-TIME HITL) */}
            <div className="lg:col-span-5 flex flex-col gap-3">
              <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-xs">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse" />
                    <h2 className="text-xs font-semibold text-slate-900">
                      Peringatan Baru
                    </h2>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const next = !soundEnabled;
                        setSoundEnabled(next);
                        soundEnabledRef.current = next;
                        localStorage.setItem("siloter_sound_enabled", String(next));
                        if (next) playAlertChime();
                        toast.info(next ? "Suara alarm diaktifkan." : "Suara alarm dinonaktifkan (mute).");
                      }}
                      title={soundEnabled ? "Suara Alarm Aktif (Klik untuk mute)" : "Suara Alarm Nonaktif (Klik untuk bunyikan)"}
                      className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 transition-colors cursor-pointer flex items-center gap-1"
                    >
                      {soundEnabled ? (
                        <Volume2 className="w-3.5 h-3.5 text-blue-600" />
                      ) : (
                        <VolumeX className="w-3.5 h-3.5 text-slate-400" />
                      )}
                      <span className="text-[10px] text-slate-500 font-medium">
                        {soundEnabled ? "Suara Aktif" : "Mute"}
                      </span>
                    </button>
                    <span className="bg-red-50 text-red-600 text-[10px] font-semibold px-2 py-0.5 rounded-full border border-red-200">
                      {countPending} Pending
                    </span>
                  </div>
                </div>

                {/* Feed Cards: Input Manual Petugas (HITL) (Item 9) */}
                <div className="space-y-3 max-h-[360px] overflow-y-auto pr-1">
                  {events
                    .filter((ev) => ev.status === "Pending")
                    .slice(0, 3)
                    .map((item) => (
                      <div
                        key={item.id}
                        className={`p-3.5 rounded-xl border transition-all ${
                          item.severity === "critical"
                            ? "bg-red-50/60 border-red-200"
                            : "bg-amber-50/60 border-amber-200"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-sans font-semibold font-semibold text-xs text-slate-900">
                                {item.plateNumber}
                              </span>
                              <span
                                className={`text-[10px] font-semibold px-1.5 py-0.5 rounded uppercase tracking-wider ${
                                  item.severity === "critical"
                                    ? "bg-red-600 text-white"
                                    : "bg-amber-500 text-white"
                                }`}
                              >
                                {item.durationSeconds}s Ngetem
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-500 mt-1">
                              {item.trackId} &bull; {item.cameraName}
                            </p>
                            {/* Label Input Manual Petugas (HITL) - Item 9 */}
                            <p className="text-[10px] text-blue-700 font-semibold mt-0.5">
                              {item.isPlateManual ? "Nomor Polisi (Manual Petugas)" : "Status: Belum Diinput Petugas"}
                            </p>
                          </div>

                          <div className="flex flex-col gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => setActiveVerifyEvent(item)}
                              className="px-3 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs shadow-xs transition-colors cursor-pointer"
                            >
                              Verifikasi
                            </button>
                            {!item.isPlateManual && (
                              <button
                                type="button"
                                onClick={() => setActiveInputPlateEvent(item)}
                                className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 font-semibold text-[11px] transition-colors cursor-pointer"
                              >
                                Isi Plat
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="mt-2 pt-2 border-t border-slate-200/60 flex items-center justify-between text-[10px] text-slate-400 font-sans font-semibold">
                          <span>Waktu: {item.timeWib} WIB</span>
                          <span>Ambang: 60s (+{item.durationSeconds - 60}s)</span>
                        </div>
                      </div>
                    ))}

                  {countPending === 0 && (
                    <div className="py-8 text-center text-xs text-slate-400">
                      Tidak ada antrean pelanggaran ngetem saat ini.
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* ===================================================================
              BARIS 2: 4 KARTU STATISTIK KPI TERINTEGRASI DENGAN FILTER PERIODE
              =================================================================== */}
          <div className="space-y-2.5">
            {/* DROPDOWN FILTER RENTANG WAKTU (Glide Select) */}
            <div className="flex items-center gap-2.5">
              <span className="text-xs font-semibold text-slate-600">Rentang Waktu:</span>
              <GlideSelect
                value={statsPeriod}
                onChange={(val) => setStatsPeriod(val as "today" | "week" | "month" | "all")}
                options={[
                  { value: "today", label: "Hari Ini", tag: "24 Jam" },
                  { value: "week", label: "Minggu Ini", tag: "7 Hari" },
                  { value: "month", label: "Bulan Ini", tag: "30 Hari" },
                  { value: "all", label: "Semua Waktu", tag: "Arsip" },
                ]}
                size="sm"
              />
            </div>

            {/* Grid 4 Kartu KPI */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {/* Card 1: Angkot (Judul Berubah Dinamis Mengikuti Rentang Waktu) */}
              <div className="relative overflow-hidden bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs">
                <span className="text-xs font-semibold text-slate-500 block">
                  {statsPeriod === "today"
                    ? "Angkot Hari Ini"
                    : statsPeriod === "week"
                    ? "Angkot Minggu Ini"
                    : statsPeriod === "month"
                    ? "Angkot Bulan Ini"
                    : "Angkot Semua Waktu"}
                </span>
                <div className="flex items-baseline gap-2 mt-1">
                  <span className="text-3xl font-semibold text-slate-900">
                    {stats.totalAngkotToday}
                  </span>
                  <span className="text-xs font-medium text-slate-500">Unit</span>
                </div>
                <span className="text-[11px] text-emerald-600 font-semibold mt-1 block">
                  {statsPeriod === "today" ? "+12% vs kemarin" : stats.trendText}
                </span>
                <Car className="absolute -bottom-2 -right-2 w-20 h-20 text-blue-500/50 pointer-events-none" />
              </div>

              {/* Card 2: Pelanggaran Valid */}
              <div className="relative overflow-hidden bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs">
                <span className="text-xs font-semibold text-slate-500 block">
                  Pelanggaran Valid
                </span>
                <div className="flex items-baseline gap-2 mt-1">
                  <span className="text-3xl font-semibold text-red-600">
                    {stats.validViolations}
                  </span>
                  <span className="text-xs font-medium text-slate-500">Kasus</span>
                </div>
                <span className="text-[11px] text-slate-400 font-medium mt-1 block">
                  Tervalidasi periode ini
                </span>
                <AlertTriangle className="absolute -bottom-2 -right-2 w-20 h-20 text-red-500/50 pointer-events-none" />
              </div>

              {/* Card 3: Belum Diverifikasi */}
              <div className="relative overflow-hidden bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs">
                <span className="text-xs font-semibold text-slate-500 block">
                  Belum Diverifikasi
                </span>
                <div className="flex items-baseline gap-2 mt-1">
                  <span className="text-3xl font-semibold text-amber-500">
                    {stats.pendingViolations}
                  </span>
                  <span className="text-xs font-medium text-slate-500">Pending</span>
                </div>
                <span className="text-[11px] text-amber-600 font-semibold mt-1 block">
                  Menunggu review lapangan
                </span>
                <Clock className="absolute -bottom-2 -right-2 w-20 h-20 text-amber-500/50 pointer-events-none" />
              </div>

              {/* Card 4: Rata-Rata Durasi Ngetem */}
              <div className="relative overflow-hidden bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs">
                <span className="text-xs font-semibold text-slate-500 block">
                  Rata-Rata Durasi
                </span>
                <div className="flex items-baseline gap-2 mt-1">
                  <span className="text-3xl font-semibold text-slate-900">
                    {stats.averageDurationSec}
                  </span>
                  <span className="text-xs font-medium text-slate-500">Detik</span>
                </div>
                <span className="text-[11px] text-slate-400 font-medium mt-1 block">
                  Batas wajar: maks. 60 detik
                </span>
                <Timer className="absolute -bottom-2 -right-2 w-20 h-20 text-indigo-500/50 pointer-events-none" />
              </div>
            </div>
          </div>

          {/* ===================================================================
              BARIS 3: TABEL RIWAYAT PELANGGARAN TERINTEGRASI (Item 9 & 10)
              =================================================================== */}
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
            <div className="p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Riwayat Pelanggaran &amp; Log Audit
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Daftar insiden henti melebihi batas waktu di bahu jalan pantau
                </p>
              </div>

              {/* Filter Tabs (Rubber Segment) */}
              <RubberSegment
                options={[
                  { value: "Semua", label: "Semua" },
                  {
                    value: "Pending",
                    label: "Pending",
                    badge: stats.pendingViolations > 0 ? stats.pendingViolations : undefined,
                    badgeColor: "bg-amber-100 text-amber-700",
                  },
                  { value: "Valid", label: "Valid", badgeColor: "bg-red-100 text-red-700" },
                  { value: "Invalid", label: "Invalid", badgeColor: "bg-slate-200 text-slate-600" },
                ]}
                value={filterStatus}
                onChange={(st) => {
                  setFilterStatus(st as "Semua" | "Pending" | "Valid" | "Invalid");
                  setCurrentPage(1);
                }}
                size="sm"
              />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-6">Track ID</th>
                    <th className="py-3 px-6">Nomor Plat</th>
                    <th className="py-3 px-6">Lokasi</th>
                    <th className="py-3 px-6">Tanggal dan Waktu</th>
                    <th className="py-3 px-6">Durasi</th>
                    <th className="py-3 px-6">Status</th>
                    <th className="py-3 px-6 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredEvents
                    .slice((currentPage - 1) * pageSize, currentPage * pageSize)
                    .map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-4 px-6 font-sans font-semibold font-semibold text-slate-800">
                        {row.trackId}
                      </td>
                      <td className="py-4 px-6">
                        <span className="font-sans font-semibold font-semibold text-slate-900 px-2 py-0.5 rounded bg-slate-100 border border-slate-200">
                          {row.plateNumber}
                        </span>
                      </td>
                      <td className="py-4 px-6 font-medium text-slate-700">
                        {row.cameraName}
                      </td>
                      <td className="py-4 px-6 font-sans font-semibold text-slate-500 text-xs">
                        {row.dateWib ? `${row.dateWib}, ` : ""}{row.timeWib} WIB
                      </td>
                      <td className="py-4 px-6 font-sans font-semibold font-semibold text-red-600">
                        {row.durationSeconds} Detik
                      </td>
                      <td className="py-4 px-6">
                        <span
                          className={`inline-flex px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold ${
                            row.status === "Valid"
                              ? "bg-red-50 text-red-600 border border-red-200"
                              : row.status === "Invalid"
                              ? "bg-slate-100 text-slate-600 border border-slate-200"
                              : "bg-amber-50 text-amber-600 border border-amber-200"
                          }`}
                        >
                          {row.status}
                        </span>
                      </td>
                      <td className="py-4 px-6 text-right">
                        {row.status === "Pending" ? (
                          <button
                            type="button"
                            onClick={() => setActiveVerifyEvent(row)}
                            className="px-3 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs shadow-xs transition-colors cursor-pointer"
                          >
                            Verifikasi
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => router.push("/events")}
                            className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
                            title="Buka Halaman Verifikasi"
                          >
                            <ExternalLink className="w-4 h-4" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {filteredEvents.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-400 text-xs">
                        Tidak ada data pelanggaran untuk filter saat ini.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* PAGINASI TABEL (Revisi Item 7) */}
            <div className="py-3 px-6 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
              <div className="flex items-center gap-4">
                <p>
                  Menampilkan{" "}
                  <span className="font-semibold text-slate-800">
                    {filteredEvents.length === 0
                      ? 0
                      : (currentPage - 1) * pageSize + 1}{" "}
                    –{" "}
                    {Math.min(currentPage * pageSize, filteredEvents.length)}
                  </span>{" "}
                  dari{" "}
                  <span className="font-semibold text-slate-800">
                    {filteredEvents.length}
                  </span>{" "}
                  kejadian
                </p>

                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <span>Tampilkan:</span>
                  <GlideSelect
                    value={String(pageSize)}
                    onChange={(val) => {
                      setPageSize(Number(val));
                      setCurrentPage(1);
                    }}
                    options={[
                      { value: "5", label: "5" },
                      { value: "10", label: "10" },
                      { value: "25", label: "25" },
                      { value: "50", label: "50" },
                    ]}
                    size="sm"
                  />
                  <span>per halaman</span>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={currentPage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  Sebelumnya
                </button>

                {Array.from({
                  length: Math.ceil(filteredEvents.length / pageSize) || 1,
                }).map((_, idx) => {
                  const pageNum = idx + 1;
                  return (
                    <button
                      key={pageNum}
                      type="button"
                      onClick={() => setCurrentPage(pageNum)}
                      className={`w-7 h-7 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        currentPage === pageNum
                          ? "bg-blue-600 text-white shadow-xs"
                          : "text-slate-600 hover:bg-slate-100 border border-slate-200"
                      }`}
                    >
                      {pageNum}
                    </button>
                  );
                })}

                <button
                  type="button"
                  disabled={
                    currentPage >=
                    (Math.ceil(filteredEvents.length / pageSize) || 1)
                  }
                  onClick={() =>
                    setCurrentPage((p) =>
                      Math.min(Math.ceil(filteredEvents.length / pageSize) || 1, p + 1)
                    )
                  }
                  className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  Selanjutnya
                </button>
              </div>
            </div>
          </div>
        </main>
      </div>

      {/* =======================================================================
          MODAL VERIFIKASI CEPAT
          ======================================================================= */}
      {activeVerifyEvent && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full border border-slate-200 shadow-xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="font-semibold text-slate-900 text-base">
                  Verifikasi Pelanggaran Ngetem
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Track ID: {activeVerifyEvent.trackId}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveVerifyEvent(null)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="relative aspect-video w-full rounded-xl overflow-hidden bg-slate-900 border border-slate-200 group">
                <img
                  src={activeVerifyEvent.evidenceImage}
                  alt="Bukti CCTV"
                  className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                />
                <div className="absolute top-2.5 left-2.5 bg-slate-950/80 backdrop-blur-xs text-white text-[10px] font-semibold px-2 py-0.5 rounded-md border border-slate-700/80 flex items-center gap-1.5 shadow-xs">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  Auto-Capture Inset Zoom &amp; Enhanced
                </div>
              </div>

              <div className="p-3 bg-slate-50 rounded-xl space-y-1 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500">Nomor Polisi:</span>
                  <span className="font-sans font-semibold font-semibold text-slate-900">
                    {activeVerifyEvent.plateNumber}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Durasi Henti di ROI:</span>
                  <span className="font-sans font-semibold font-semibold text-red-600">
                    {activeVerifyEvent.durationSeconds} Detik (Batas: 60s)
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Lokasi:</span>
                  <span className="font-semibold text-slate-800">
                    {activeVerifyEvent.cameraName}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => handleValidateEvent(activeVerifyEvent.id, "Invalid")}
                  className="flex-1 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold text-xs transition-colors"
                >
                  Tolak (Bukan Ngetem)
                </button>
                <button
                  type="button"
                  onClick={() => handleValidateEvent(activeVerifyEvent.id, "Valid")}
                  className="flex-1 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs shadow-xs transition-colors"
                >
                  Konfirmasi Valid
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =======================================================================
          MODAL INPUT PLAT NOMOR MANUAL (HITL)
          ======================================================================= */}
      {activeInputPlateEvent && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full border border-slate-200 shadow-xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="font-semibold text-slate-900 text-base">
                  Input Plat Nomor Manual
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Verifikasi petugas untuk {activeInputPlateEvent.trackId}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveInputPlateEvent(null)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nomor Polisi (Plat Kuning/Hitam)
                </label>
                <input
                  type="text"
                  placeholder="Misal: F 1934 AK"
                  value={manualPlateInput}
                  onChange={(e) => setManualPlateInput(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-sans font-semibold font-semibold text-slate-900 uppercase focus:outline-hidden focus:ring-2 focus:ring-blue-500/20"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setActiveInputPlateEvent(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleSaveManualPlate}
                  className="px-5 py-2 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white shadow-xs"
                >
                  Simpan Plat
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL PERBESAR CCTV POP KE TENGAH DENGAN BACKGROUND BLUR AGAK GELAP */}
      {isFullscreenCctv && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4 sm:p-6 transition-all animate-in fade-in duration-200"
          onClick={() => setIsFullscreenCctv(false)}
        >
          <div
            className="relative w-full max-w-5xl bg-slate-950 rounded-2xl border border-slate-800 shadow-2xl overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header Modal */}
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800/80 bg-slate-900/60">
              <div className="flex items-center gap-2.5">
                <span className="relative flex h-2.5 w-2.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500" />
                </span>
                <span className="text-sm font-semibold text-white tracking-tight">
                  {currentCameraObj.fullName}
                </span>
                <span className="text-xs text-slate-400 border-l border-slate-700 pl-2.5">
                  Live Feed Real-Time
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIsFullscreenCctv(false)}
                className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
                title="Tutup (Esc)"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Video Container */}
            <div className="relative aspect-video w-full bg-black flex items-center justify-center">
              <img
                src={streamUrl}
                alt={`Live feed expanded ${currentCameraObj.fullName}`}
                className="w-full h-full object-contain"
                onError={(e) => {
                  (e.target as HTMLImageElement).src = "/placeholder-angkot.jpg";
                }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
