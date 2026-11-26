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

    // 2. Fetch Stats Real-time dengan filter periode dinamis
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
        <main className="p-8 space-y-5 max-w-7xl w-full mx-auto">
          {/* BARIS HEADER: JUDUL + SUBJUDUL DI KIRI, PROFILE DI KANAN (sejajar margin sidebar) */}
          <div className="flex items-start justify-between gap-4">
            <div>
              <h1 className="text-2xl font-semibold text-slate-900 tracking-tight leading-tight">
                Pantau CCTV
              </h1>
              <p className="text-xs text-slate-500 mt-1 max-w-2xl">
                Pusat kendali dan pengawasan spatio-temporal loitering angkutan umum Kota Bogor secara real-time.
              </p>
            </div>
            <UserProfileMenu />
          </div>

          {/* BARIS SWITCHER CCTV */}
          <div className="flex items-center justify-left">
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
                          <span>Ambang: {item.thresholdSeconds}s (+{Math.max(0, item.durationSeconds - item.thresholdSeconds)}s)</span>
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
                  {stats.trendText}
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
