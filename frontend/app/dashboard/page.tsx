"use client";

import React, { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { Sidebar } from "@/components/layout/sidebar";
import { UserProfileMenu } from "@/components/layout/user-profile-menu";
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
  Minimize2,
  MapPin,
  ChevronDown,
  Volume2,
  VolumeX,
} from "lucide-react";
import { toast } from "sonner";
import { playAlertChime } from "@/lib/audio";
import { shouldProcessAlert } from "@/lib/alert-dedup";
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
  { code: "empang", label: "CCTV 01 • Empang", fullName: "Jl. Djuanda - Empang", sub: "Bogor Selatan", dbName: "Jl. Djuanda - Empang" },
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

  // State periode & kamera filter statistik
  const [statsPeriod, setStatsPeriod] = useState<"today" | "week" | "month" | "all">("today");
  const [statsCamera, setStatsCamera] = useState<string>("all");

  // State filter log pelanggaran terbaru (tanpa paginasi)
  const [logLimit, setLogLimit] = useState<string>("5");
  const [logCamera, setLogCamera] = useState<string>("all");

  // State statistik KPI terintegrasi (dimuat dari backend API)
  const [stats, setStats] = useState({
    totalAngkotToday: 0,
    validViolations: 0,
    pendingViolations: 0,
    averageDurationSec: 0,
    trendText: "Pantauan 24 jam terakhir",
    periodLabel: "Hari Ini",
  });

  // State modal perbesar CCTV
  const [isFullscreenCctv, setIsFullscreenCctv] = useState<boolean>(false);

  // Modal verifikasi & edit plat manual
  const [activeVerifyEvent, setActiveVerifyEvent] = useState<ViolationEventItem | null>(null);
  const [activeInputPlateEvent, setActiveInputPlateEvent] = useState<ViolationEventItem | null>(null);
  const [manualPlateInput, setManualPlateInput] = useState<string>("");

  // Daftar kejadian pelanggaran (Auto-Capture & Real-time feed dari backend)
  const [events, setEvents] = useState<ViolationEventItem[]>([]);

  // Fungsi load events and stats dari backend API
  const loadBackendData = async () => {
    const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

    // 1. Fetch Camera Configs terlebih dahulu untuk threshold & nama kamera aktual
    let camConfigMap: Record<string, any> = {};
    try {
      const camRes = await fetch(`${apiUrl}/api/cameras`);
      if (camRes.ok) {
        const camJson = await camRes.json();
        if (Array.isArray(camJson)) {
          camJson.forEach((c: any) => {
            camConfigMap[c.camera_code] = c;
          });
          setCameraConfigs(camConfigMap);
        }
      }
    } catch (e) {
      console.warn("Backend camera configs offline:", e);
    }

    // 2. Fetch Stats Real-time dengan filter periode & kamera dinamis
    try {
      const camQuery = statsCamera && statsCamera !== "all" ? `&camera_code=${statsCamera}` : "";
      const statsRes = await fetch(`${apiUrl}/api/events/summary/stats?period=${statsPeriod}${camQuery}`);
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

    // 3. Fetch Events List (termasuk saat kosong agar tidak menyisakan dummy data)
    try {
      const res = await fetch(`${apiUrl}/api/events?limit=50`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          const mapped: ViolationEventItem[] = data.map((item: any, idx: number) => {
            const camCode = item.camera_code || "empang";
            const camThresh = camConfigMap[camCode]?.threshold_seconds || 60;
            return {
              id: item.id || `ev-${idx}`,
              trackId: item.vehicle_track_id || `TRK-${String(idx + 100).padStart(4, "0")}`,
              plateNumber: item.plate_number || "Belum Diinput",
              isPlateManual: Boolean(item.plate_number),
              cameraCode: camCode,
              cameraName: item.camera_name || camConfigMap[camCode]?.camera_name || "Jl. Djuanda - Empang",
              dateWib: item.detected_at
                ? new Date(item.detected_at).toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" })
                : "-",
              timeWib: item.detected_at
                ? new Date(item.detected_at).toLocaleTimeString("id-ID", { hour12: false })
                : "-",
              durationSeconds: item.duration_seconds ?? 0,
              thresholdSeconds: camThresh,
              status: item.validation_status || "Pending",
              evidenceImage: item.evidence_image_url || "/placeholder-angkot.jpg",
              severity: (item.duration_seconds || 0) > camThresh + 20 ? "critical" : "warning",
            };
          });
          setEvents(mapped);
        }
      }
    } catch (err) {
      console.warn("Backend events offline:", err);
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
  }, [statsPeriod, statsCamera]);

  // Listen to WebSocket real-time loitering alerts (Item 6 & 10)
  const seenEventIdsRef = useRef<Map<string, number>>(new Map());
  const seenTrackAlertsRef = useRef<Map<string, number>>(new Map());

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
            if (!shouldProcessAlert(seenEventIdsRef.current, seenTrackAlertsRef.current, data)) {
              return;
            }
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
        {/* CONTAINER BODY DASHBOARD */}
        <main className="p-4 sm:p-6 lg:p-8 pb-24 md:pb-8 space-y-5 max-w-7xl w-full mx-auto">
          {/* BARIS HEADER: JUDUL + SUBJUDUL DI KIRI, PROFILE MENGAMBANG DI KANAN ATAS */}
          <div className="flex items-start justify-between gap-4 pr-14 sm:pr-72">
            <div>
              <h1 className="text-2xl font-semibold text-slate-900 tracking-tight leading-tight">
                Pantau CCTV
              </h1>
              <p className="text-xs text-slate-500 mt-1 max-w-2xl">
                Pengawasan loitering angkot kawasan BTM secara real-time.
              </p>
            </div>
            <UserProfileMenu />
          </div>

          {/* ===================================================================
              SECTION 1: PILIHAN CCTV (AKTIF BIRU) + STREAM VIDEO FULL WIDTH
              =================================================================== */}
          <section className="flex flex-col gap-3">
            {/* TOGGLE PERGANTIAN CCTV (Active Blue Pill) */}
            <div className="flex items-center justify-start overflow-x-auto pb-0.5">
              <RubberSegment
                variant="blue"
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

            {/* VIDEO PLAYER FULL WIDTH */}
            <div className="relative aspect-video w-full max-h-[540px] rounded-2xl overflow-hidden bg-slate-950 border border-slate-200 shadow-md select-none">
              <img
                src={streamUrl}
                alt={`Live feed ${currentCameraObj.fullName}`}
                className="w-full h-full object-contain"
                onError={(e) => {
                  (e.target as HTMLImageElement).src = "/placeholder-angkot.jpg";
                }}
              />

              {/* INDIKATOR STATUS ZONA ROI JIKA BELUM ADA */}
              {!(
                cameraConfigs[selectedCamera]?.is_configured &&
                Array.isArray(cameraConfigs[selectedCamera]?.roi_polygon) &&
                cameraConfigs[selectedCamera]?.roi_polygon?.length > 0
              ) && (
                <div className="absolute top-3 left-3 bg-amber-500/90 backdrop-blur-xs text-slate-950 text-[10px] font-semibold px-2.5 py-1 rounded-md shadow-md flex items-center gap-1.5 border border-amber-400 pointer-events-none">
                  <AlertTriangle className="w-3 h-3 text-slate-950" />
                  <span>Zona ROI Belum Dikonfigurasi</span>
                </div>
              )}

              {/* TOMBOL PERBESAR VIDEO CCTV (ICON ONLY) */}
              <button
                type="button"
                onClick={() => setIsFullscreenCctv(true)}
                className="absolute bottom-3 right-3 bg-slate-900/80 hover:bg-slate-900 backdrop-blur-md text-white p-2.5 rounded-xl border border-slate-700/70 shadow-md flex items-center justify-center transition-all hover:scale-105 active:scale-95 cursor-pointer"
                title="Perbesar Layar CCTV"
                aria-label="Perbesar Layar CCTV"
              >
                <Maximize2 className="w-4 h-4 text-slate-200" />
              </button>
            </div>

            {/* KETERANGAN TITIK CCTV DI BAWAH PLAYER */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 px-1">
              <span className="flex items-center gap-1.5 font-semibold text-slate-700">
                <MapPin className="w-3.5 h-3.5 text-blue-600" />
                {currentCameraObj.dbName}
              </span>

              <div>
                {cameraConfigs[selectedCamera]?.is_configured &&
                Array.isArray(cameraConfigs[selectedCamera]?.roi_polygon) &&
                cameraConfigs[selectedCamera]?.roi_polygon?.length > 0 ? (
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
          </section>

          {/* ===================================================================
              SECTION 2: 4 KARTU STATISTIK KPI (FILTER RENTANG WAKTU & CCTV)
              =================================================================== */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-slate-600">Rentang Waktu:</span>
                <GlideSelect
                  value={statsPeriod}
                  onChange={(val) => setStatsPeriod(val as "today" | "week" | "month" | "all")}
                  options={[
                    { value: "today", label: "Hari Ini" },
                    { value: "week", label: "Minggu Ini" },
                    { value: "month", label: "Bulan Ini" },
                    { value: "all", label: "Semua Waktu" },
                  ]}
                  size="sm"
                />
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-slate-600">CCTV:</span>
                <GlideSelect
                  value={statsCamera}
                  onChange={(val) => setStatsCamera(val)}
                  options={[
                    { value: "all", label: "Semua CCTV" },
                    { value: "empang", label: "Jl. Djuanda - Empang", tag: "CCTV 01" },
                    { value: "surken", label: "Jl. Djuanda - Suryakencana", tag: "CCTV 02" },
                    { value: "balaikota", label: "Jl. Djuanda - Balaikota", tag: "CCTV 03" },
                  ]}
                  size="sm"
                />
              </div>
            </div>

            {/* Grid 4 Kartu KPI */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {/* Card 1: Angkot */}
              <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs flex flex-col justify-between">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-500">
                    {statsPeriod === "today"
                      ? "Angkot Hari Ini"
                      : statsPeriod === "week"
                      ? "Angkot Minggu Ini"
                      : statsPeriod === "month"
                      ? "Angkot Bulan Ini"
                      : "Angkot Semua Waktu"}
                  </span>
                  <div className="w-8 h-8 rounded-full bg-blue-600 text-white flex items-center justify-center shrink-0">
                    <Car className="w-4 h-4" />
                  </div>
                </div>
                <div className="flex items-baseline gap-2 mt-1">
                  <span className="text-3xl font-semibold text-slate-900">
                    {stats.totalAngkotToday}
                  </span>
                  <span className="text-xs font-medium text-slate-500">Unit</span>
                </div>
                <span className="text-[11px] text-emerald-600 font-semibold mt-1 block truncate">
                  {stats.trendText}
                </span>
              </div>

              {/* Card 2: Pelanggaran Valid */}
              <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs flex flex-col justify-between">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-500">
                    Pelanggaran Valid
                  </span>
                  <div className="w-8 h-8 rounded-full bg-red-600 text-white flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-4 h-4" />
                  </div>
                </div>
                <div className="flex items-baseline gap-2 mt-1">
                  <span className="text-3xl font-semibold text-red-600">
                    {stats.validViolations}
                  </span>
                  <span className="text-xs font-medium text-slate-500">Kasus</span>
                </div>
                <span className="text-[11px] text-slate-400 font-medium mt-1 block">
                  Tervalidasi periode ini
                </span>
              </div>

              {/* Card 3: Belum Diverifikasi */}
              <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs flex flex-col justify-between">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-500">
                    Belum Diverifikasi
                  </span>
                  <div className="w-8 h-8 rounded-full bg-amber-500 text-white flex items-center justify-center shrink-0">
                    <Clock className="w-4 h-4" />
                  </div>
                </div>
                <div className="flex items-baseline gap-2 mt-1">
                  <span className="text-3xl font-semibold text-amber-500">
                    {stats.pendingViolations}
                  </span>
                  <span className="text-xs font-medium text-slate-500">Pending</span>
                </div>
                <span className="text-[11px] text-amber-600 font-semibold mt-1 block">
                  Menunggu review petugas
                </span>
              </div>

              {/* Card 4: Rata-Rata Durasi Ngetem */}
              <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs flex flex-col justify-between">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-500">
                    Rata-Rata Durasi
                  </span>
                  <div className="w-8 h-8 rounded-full bg-indigo-600 text-white flex items-center justify-center shrink-0">
                    <Timer className="w-4 h-4" />
                  </div>
                </div>
                <div className="flex items-baseline gap-2 mt-1">
                  <span className="text-3xl font-semibold text-slate-900">
                    {stats.averageDurationSec}
                  </span>
                  <span className="text-xs font-medium text-slate-500">Detik</span>
                </div>
                <span className="text-[11px] text-slate-400 font-medium mt-1 block">
                  Maks. 60 detik
                </span>
              </div>
            </div>
          </section>

          {/* ===================================================================
              SECTION 3: TABEL LOG PELANGGARAN TERBARU (TANPA PAGINASI)
              =================================================================== */}
          <section className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse shrink-0" />
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    {logLimit} Pelanggaran Terbaru
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Ringkasan kejadian loitering terbaru dari kamera pengawas
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {/* Toggle Suara Alarm */}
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
                  className="px-2.5 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600 transition-colors cursor-pointer flex items-center gap-1.5"
                >
                  {soundEnabled ? (
                    <Volume2 className="w-3.5 h-3.5 text-blue-600" />
                  ) : (
                    <VolumeX className="w-3.5 h-3.5 text-slate-400" />
                  )}
                  <span className="text-[11px] font-medium">
                    {soundEnabled ? "Suara Aktif" : "Mute"}
                  </span>
                </button>

                {/* Filter CCTV Log */}
                <GlideSelect
                  value={logCamera}
                  onChange={(val) => setLogCamera(val)}
                  options={[
                    { value: "all", label: "Semua CCTV" },
                    { value: "empang", label: "Jl. Djuanda - Empang", tag: "CCTV 01" },
                    { value: "surken", label: "Jl. Djuanda - Suryakencana", tag: "CCTV 02" },
                    { value: "balaikota", label: "Jl. Djuanda - Balaikota", tag: "CCTV 03" },
                  ]}
                  size="sm"
                />

                {/* Filter Jumlah Data (3, 5, 10) */}
                <GlideSelect
                  value={logLimit}
                  onChange={(val) => setLogLimit(val)}
                  options={[
                    { value: "3", label: "3 Data" },
                    { value: "5", label: "5 Data" },
                    { value: "10", label: "10 Data" },
                  ]}
                  size="sm"
                />
              </div>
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
                  {(() => {
                    const filteredLogs = events
                      .filter((ev) => logCamera === "all" || ev.cameraCode === logCamera)
                      .slice(0, Number(logLimit));

                    if (filteredLogs.length === 0) {
                      return (
                        <tr>
                          <td colSpan={7} className="py-10 text-center text-slate-400 text-xs">
                            Tidak ada data pelanggaran terbaru untuk filter kamera ini.
                          </td>
                        </tr>
                      );
                    }

                    return filteredLogs.map((row) => (
                      <tr
                        key={row.id}
                        className="hover:bg-slate-50/80 transition-colors"
                      >
                        <td className="py-3.5 px-6 font-sans font-semibold text-slate-800">
                          {row.trackId}
                        </td>
                        <td className="py-3.5 px-6">
                          <span className="font-sans font-semibold text-slate-900 px-2 py-0.5 rounded bg-slate-100 border border-slate-200">
                            {row.plateNumber}
                          </span>
                        </td>
                        <td className="py-3.5 px-6 font-medium text-slate-700">
                          {row.cameraName}
                        </td>
                        <td className="py-3.5 px-6 font-sans font-semibold text-slate-500 text-xs">
                          {row.dateWib} &bull; {row.timeWib} WIB
                        </td>
                        <td className="py-3.5 px-6 font-sans font-semibold text-red-600">
                          {row.durationSeconds} Detik
                        </td>
                        <td className="py-3.5 px-6">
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
                        <td className="py-3.5 px-6 text-right">
                          <button
                            type="button"
                            onClick={() => router.push("/events")}
                            className="inline-flex items-center justify-center p-2 rounded-xl border border-slate-200 text-slate-600 hover:text-blue-600 hover:bg-blue-50 hover:border-blue-200 transition-colors cursor-pointer"
                            title="Buka di Halaman Verifikasi"
                            aria-label={`Verifikasi ${row.trackId}`}
                          >
                            <ExternalLink className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ));
                  })()}
                </tbody>
              </table>
            </div>
          </section>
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

              <div className="py-2.5 border-y border-slate-100 space-y-2 text-xs">
                <div className="flex justify-between items-center">
                  <span className="text-slate-500">Nomor Polisi:</span>
                  <span className="font-sans font-semibold text-slate-900">
                    {activeVerifyEvent.plateNumber}
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-500">Durasi Henti di ROI:</span>
                  <span className="font-sans font-semibold text-red-600">
                    {activeVerifyEvent.durationSeconds} Detik (Batas: 60s)
                  </span>
                </div>
                <div className="flex justify-between items-center">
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

      {/* MODAL PERBESAR CCTV POP KE TENGAH (STREAM MURNI TANPA HEADER, TOMBOL KECILKAN DI TEMPAT YANG SAMA) */}
      {isFullscreenCctv && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-3 sm:p-6 transition-all animate-in fade-in duration-200"
          onClick={() => setIsFullscreenCctv(false)}
        >
          <div
            className="relative w-full max-w-5xl bg-black rounded-2xl border border-slate-800/80 shadow-2xl overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Video Container murni tanpa header */}
            <div className="relative aspect-video w-full bg-black flex items-center justify-center">
              <img
                src={streamUrl}
                alt={`Live feed expanded ${currentCameraObj.fullName}`}
                className="w-full h-full object-contain"
                onError={(e) => {
                  (e.target as HTMLImageElement).src = "/placeholder-angkot.jpg";
                }}
              />
              {/* Tombol kecilkan icon-only di posisi sudut kanan bawah yang sama */}
              <button
                type="button"
                onClick={() => setIsFullscreenCctv(false)}
                className="absolute bottom-4 right-4 bg-slate-900/80 hover:bg-slate-900 backdrop-blur-md text-white p-2.5 rounded-xl border border-slate-700/70 shadow-md flex items-center justify-center transition-all hover:scale-105 active:scale-95 cursor-pointer"
                title="Kecilkan Layar CCTV"
                aria-label="Kecilkan Layar CCTV"
              >
                <Minimize2 className="w-4 h-4 text-slate-200" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
