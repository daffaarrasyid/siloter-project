"use client";

import React, { useState, useEffect, useCallback } from "react";
import { Sidebar } from "@/components/layout/sidebar";
import { UserProfileMenu } from "@/components/layout/user-profile-menu";
import {
  FileText,
  Clock,
  ShieldCheck,
  Check,
  X,
  Edit3,
  Video,
  Car,
  AlertTriangle,
  Lock,
  RotateCcw,
  Download,
  ZoomIn,
  Eye,
} from "lucide-react";
import { toast } from "sonner";
import { playAlertChime } from "@/lib/audio";
import { GlideSelect } from "@/components/ui/glide-select";
import { RubberSegment } from "@/components/ui/rubber-segment";
import { TablePagination } from "@/components/ui/table-pagination";

interface VerificationItem {
  id: string;
  trackId: string;
  cameraCode: string;
  cameraName: string;
  detectedAt: string;
  dateWib: string;
  timeWib: string;
  durationSeconds: number;
  thresholdSeconds: number;
  plateNumber: string;
  isPlateManual: boolean;
  status: "Pending" | "Valid" | "Invalid";
  reason: string;
  notes: string;
  verifier: string;
  evidenceUrl: string;
  cropUrl: string;
  aiConfidence: number;
}

export default function VerificationPage() {
  // 3 Metrik KPI Atas
  const [kpiStats, setKpiStats] = useState({
    totalToday: 0,
    pendingToday: 0,
    aiConfidencePercent: 0,
  });

  // Nama verifikator dari sesi user login
  const [currentVerifier, setCurrentVerifier] = useState<string>("Operator TMC Dishub");

  // Konfigurasi kamera aktual dari backend (threshold & resolusi)
  const [cameraConfigs, setCameraConfigs] = useState<Record<string, any>>({});

  // Filter status & Server-side Pagination
  const [filterStatus, setFilterStatus] = useState<"Semua" | "Pending" | "Valid" | "Invalid">("Semua");
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(10);
  const [totalItems, setTotalItems] = useState<number>(0);

  // Daftar kejadian di halaman aktif
  const [items, setItems] = useState<VerificationItem[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  // Modal Verifikasi Pop-up (dibuka saat klik Verifikasi / Detail)
  const [selectedItem, setSelectedItem] = useState<VerificationItem | null>(null);
  const [isEvidenceZoomed, setIsEvidenceZoomed] = useState<boolean>(false);

  // Form State di dalam Modal Verifikasi (kosong untuk placeholder)
  const [plateForm, setPlateForm] = useState<string>("");
  const [reasonForm, setReasonForm] = useState<string>("");
  const [notesForm, setNotesForm] = useState<string>("");

  useEffect(() => {
    if (selectedItem) {
      setPlateForm(selectedItem.plateNumber || "");
      setReasonForm(selectedItem.reason || "");
      setNotesForm(selectedItem.notes || "");
      setIsEvidenceZoomed(false);
    } else {
      setPlateForm("");
      setReasonForm("");
      setNotesForm("");
    }
  }, [selectedItem]);

  // Ambil identitas user login untuk kolom Verifikator
  useEffect(() => {
    const saved = localStorage.getItem("siloter_auth_user");
    if (saved) {
      try {
        const u = JSON.parse(saved);
        if (u?.name) {
          setCurrentVerifier(u.name);
          return;
        }
      } catch {}
    }
    import("@/lib/supabase")
      .then(async ({ supabase }) => {
        const { data } = await supabase.auth.getUser();
        if (data?.user?.email) {
          setCurrentVerifier(data.user.user_metadata?.full_name || data.user.email);
        }
      })
      .catch(() => {});
  }, []);

  // Esc key closes verification modal
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSelectedItem(null);
      }
    };
    if (selectedItem) {
      window.addEventListener("keydown", handleKeyDown);
    }
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedItem]);

  // Fetch Stats & Camera Configs
  const loadStatsAndConfigs = useCallback(async () => {
    const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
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
    } catch {}

    try {
      const res = await fetch(`${apiUrl}/api/events/summary/stats`);
      if (res.ok) {
        const data = await res.json();
        setKpiStats({
          totalToday: data.total_today ?? 0,
          pendingToday: data.pending_today ?? 0,
          aiConfidencePercent: data.ai_confidence_percent ?? 0,
        });
      }
    } catch {}
    return camConfigMap;
  }, []);

  // Server-Side Paginated Events Fetcher (mendukung ratusan/ribuan data tanpa batas 50)
  const loadPaginatedEvents = useCallback(
    async (camMapOverride?: Record<string, any>) => {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
      const activeCamMap = camMapOverride || cameraConfigs;
      setIsLoading(true);
      try {
        const params = new URLSearchParams({
          limit: String(pageSize),
          offset: String((currentPage - 1) * pageSize),
        });
        if (filterStatus !== "Semua") {
          params.set("validation_status", filterStatus);
        }

        const resEvents = await fetch(`${apiUrl}/api/events/paginated?${params.toString()}`);
        if (resEvents.ok) {
          const payload = await resEvents.json();
          const rows = Array.isArray(payload.items) ? payload.items : [];
          setTotalItems(typeof payload.total === "number" ? payload.total : rows.length);

          const mappedItems: VerificationItem[] = rows.map((ev: any, idx: number) => {
            const dt = ev.detected_at ? new Date(ev.detected_at) : new Date();
            const camCode = ev.camera_code || "empang";
            const camCfg = activeCamMap[camCode];
            const dateStr = dt.toLocaleDateString("id-ID", {
              day: "2-digit",
              month: "short",
              year: "numeric",
            });
            const timeStr = dt.toLocaleTimeString("id-ID", { hour12: false });
            return {
              id: ev.id,
              trackId: ev.vehicle_track_id || `TRK-${String(130 + idx).padStart(4, "0")}`,
              cameraCode: camCode,
              cameraName: ev.camera_name || camCfg?.camera_name || "Jl. Djuanda - Empang",
              detectedAt: `${dateStr}, ${timeStr} WIB`,
              dateWib: dateStr,
              timeWib: `${timeStr} WIB`,
              durationSeconds: ev.duration_seconds ?? 0,
              thresholdSeconds: camCfg?.threshold_seconds || 60,
              plateNumber: ev.plate_number || "",
              isPlateManual: Boolean(ev.plate_number),
              status: (ev.validation_status as "Pending" | "Valid" | "Invalid") || "Pending",
              reason: ev.reason || "",
              notes: ev.notes || "",
              verifier: ev.verifier_name || "",
              evidenceUrl: ev.evidence_image_url || "/placeholder-angkot.jpg",
              cropUrl: ev.evidence_image_url || "/placeholder-crop.jpg",
              aiConfidence: kpiStats.aiConfidencePercent || 0,
            };
          });
          setItems(mappedItems);
        }
      } catch (err) {
        console.warn("Backend paginated events offline:", err);
      } finally {
        setIsLoading(false);
      }
    },
    [currentPage, pageSize, filterStatus, cameraConfigs, kpiStats.aiConfidencePercent]
  );

  useEffect(() => {
    loadStatsAndConfigs().then((camMap) => {
      loadPaginatedEvents(camMap);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPage, pageSize, filterStatus]);

  // Real-time WebSocket connection to receive auto-capture alerts
  useEffect(() => {
    let ws: WebSocket | null = null;
    try {
      const wsUrl = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000").replace("http", "ws");
      ws = new WebSocket(`${wsUrl}/ws/alerts`);

      ws.onmessage = (msg) => {
        try {
          const data = JSON.parse(msg.data);
          if (data && data.event_type === "duration_update" && data.event_id) {
            setItems((prev) =>
              prev.map((it) =>
                it.id === data.event_id
                  ? { ...it, durationSeconds: data.duration_seconds }
                  : it
              )
            );
            setSelectedItem((prev) =>
              prev && prev.id === data.event_id
                ? { ...prev, durationSeconds: data.duration_seconds }
                : prev
            );
          } else if (data && data.event_type === "evidence_ready" && data.event_id) {
            setItems((prev) =>
              prev.map((it) =>
                it.id === data.event_id
                  ? {
                      ...it,
                      evidenceUrl: data.evidence_url || it.evidenceUrl,
                      cropUrl: data.evidence_url || it.cropUrl,
                    }
                  : it
              )
            );
            setSelectedItem((prev) =>
              prev && prev.id === data.event_id
                ? {
                    ...prev,
                    evidenceUrl: data.evidence_url || prev.evidenceUrl,
                    cropUrl: data.evidence_url || prev.cropUrl,
                  }
                : prev
            );
          } else if (data && (data.event_type === "loitering_alert" || (!data.event_type && data.event_id))) {
            const camName =
              data.camera_name ||
              (data.camera_code === "empang"
                ? "Jl. Djuanda - Empang"
                : data.camera_code === "surken"
                ? "Jl. Djuanda - Suryakencana"
                : data.camera_code === "balaikota"
                ? "Jl. Djuanda - Balaikota"
                : "Jl. Djuanda - Empang");

            playAlertChime();
            toast.error(
              `Pelanggaran Baru Masuk Antrean: ${data.vehicle_track_id || "Kendaraan"} (${camName})`
            );

            setKpiStats((prev) => ({
              ...prev,
              totalToday: prev.totalToday + 1,
              pendingToday: prev.pendingToday + 1,
            }));

            // Refresh halaman aktif agar sinkron dengan server-side pagination
            loadPaginatedEvents();
          }
        } catch {
          // ignore non-json pings
        }
      };
    } catch (e) {
      console.warn("WebSocket alerts connection failed:", e);
    }

    return () => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.close();
      }
    };
  }, [loadPaginatedEvents]);

  // Action: Tandai Valid
  const handleMarkValid = async () => {
    if (!selectedItem) return;
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
      await fetch(`${apiUrl}/api/events/${selectedItem.id}/validate`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          validation_status: "Valid",
          plate_number: plateForm || undefined,
          reason: reasonForm || undefined,
          notes: notesForm || undefined,
        }),
      });
    } catch (e) {
      console.warn("Validasi disimpan lokal:", e);
    }

    toast.success(`Kejadian ${selectedItem.trackId} terkonfirmasi VALID.`);
    setSelectedItem(null);
    await loadStatsAndConfigs();
    await loadPaginatedEvents();
  };

  // Action: Edit & Valid
  const handleEditAndValid = async () => {
    if (!selectedItem) return;
    if (!plateForm.trim()) {
      toast.error("Nomor plat polisi wajib diisi.");
      return;
    }
    await handleMarkValid();
  };

  // Action: Tandai Invalid
  const handleMarkInvalid = async () => {
    if (!selectedItem) return;
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
      await fetch(`${apiUrl}/api/events/${selectedItem.id}/validate`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          validation_status: "Invalid",
          reason: reasonForm || undefined,
          notes: notesForm || undefined,
        }),
      });
    } catch (e) {
      console.warn("Validasi disimpan lokal:", e);
    }

    toast.warning(`Kejadian ${selectedItem.trackId} ditolak (INVALID / Bukan Ngetem).`);
    setSelectedItem(null);
    await loadStatsAndConfigs();
    await loadPaginatedEvents();
  };

  return (
    <div className="flex h-screen w-full bg-[#f4f7fc] text-slate-800 font-sans overflow-hidden">
      {/* SIDEBAR MODULAR */}
      <Sidebar pendingCount={kpiStats.pendingToday} />

      {/* =========================================================================
          KONTEN UTAMA: VERIFIKASI PELANGGARAN
          ========================================================================= */}
      <div className="flex-1 flex flex-col h-screen overflow-y-auto">
        <main className="p-8 space-y-6 max-w-7xl w-full mx-auto">
          {/* BARIS HEADER: JUDUL + SUBJUDUL DI KIRI, PROFILE DI KANAN */}
          <div className="flex items-start justify-between gap-4">
            <div>
              <h1 className="text-2xl font-semibold text-slate-900 tracking-tight leading-tight">
                Verifikasi Pelanggaran
              </h1>
              <p className="text-xs text-slate-500 mt-1 max-w-2xl">
                Pemeriksaan riwayat pelanggaran loitering dan validasi bukti CCTV secara manual oleh petugas (Human-in-the-Loop).
              </p>
            </div>
            <UserProfileMenu />
          </div>

          {/* ===================================================================
              BARIS 1: 3 KARTU KPI RINGKASAN
              =================================================================== */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* KPI 1: Terdeteksi Hari Ini */}
            <div className="relative overflow-hidden bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs">
              <span className="text-xs font-semibold text-slate-500 block">
                Terdeteksi Hari Ini
              </span>
              <div className="flex items-baseline gap-2 mt-1">
                <span className="text-3xl font-semibold text-slate-900">
                  {kpiStats.totalToday}
                </span>
                <span className="text-xs font-medium text-slate-500">Kejadian</span>
              </div>
              <span className="text-[11px] text-slate-400 font-medium mt-1 block">
                Total pantauan 3 CCTV BTM
              </span>
              <FileText className="absolute -bottom-2 -right-2 w-20 h-20 text-slate-400/50 pointer-events-none" />
            </div>

            {/* KPI 2: Pending Hari Ini */}
            <div className="relative overflow-hidden bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs">
              <span className="text-xs font-semibold text-slate-500 block">
                Menunggu Verifikasi
              </span>
              <div className="flex items-baseline gap-2 mt-1">
                <span className="text-3xl font-semibold text-amber-500">
                  {kpiStats.pendingToday}
                </span>
                <span className="text-xs font-medium text-slate-500">Pending</span>
              </div>
              <span className="text-[11px] text-amber-600 font-semibold mt-1 block">
                Perlu tinjauan petugas lapangan
              </span>
              <Clock className="absolute -bottom-2 -right-2 w-20 h-20 text-amber-500/50 pointer-events-none" />
            </div>

            {/* KPI 3: Keyakinan AI */}
            <div className="relative overflow-hidden bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs">
              <span className="text-xs font-semibold text-slate-500 block">
                Keyakinan AI
              </span>
              <div className="flex items-baseline gap-2 mt-1">
                <span className="text-3xl font-semibold text-blue-600">
                  {kpiStats.aiConfidencePercent}%
                </span>
                <span className="text-xs font-medium text-slate-500">
                  {kpiStats.aiConfidencePercent >= 80
                    ? "Tinggi"
                    : kpiStats.aiConfidencePercent > 0
                    ? "Aktif"
                    : "Standby"}
                </span>
              </div>
              <span className="text-[11px] text-slate-400 font-medium mt-1 block">
                Model produksi YOLOv8s ONNX
              </span>
              <ShieldCheck className="absolute -bottom-2 -right-2 w-20 h-20 text-blue-500/50 pointer-events-none" />
            </div>
          </div>

          {/* ===================================================================
              BARIS 2: TABEL RIWAYAT PELANGGARAN & LOG AUDIT (SERVER-SIDE PAGINATED)
              =================================================================== */}
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
            <div className="p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Riwayat Pelanggaran &amp; Log Audit
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Klik tombol Verifikasi untuk melihat foto bukti CCTV dan memberikan keputusan Valid / Invalid
                </p>
              </div>

              <RubberSegment
                options={[
                  { value: "Semua", label: "Semua" },
                  {
                    value: "Pending",
                    label: "Pending",
                    badge: kpiStats.pendingToday > 0 ? kpiStats.pendingToday : undefined,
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
                  {isLoading ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-slate-400 text-xs">
                        Memuat data pelanggaran dari server...
                      </td>
                    </tr>
                  ) : items.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-slate-400 text-xs">
                        Tidak ada data pelanggaran untuk filter saat ini.
                      </td>
                    </tr>
                  ) : (
                    Array.from(new Map(items.map((it) => [it.id, it])).values()).map((row) => (
                      <tr
                        key={row.id}
                        onClick={() => setSelectedItem(row)}
                        className="hover:bg-slate-50/80 transition-colors cursor-pointer"
                      >
                        <td className="py-4 px-6 font-sans font-semibold text-slate-800">
                          {row.trackId}
                        </td>
                        <td className="py-4 px-6">
                          <span className="font-sans font-semibold text-slate-900 px-2 py-0.5 rounded bg-slate-100 border border-slate-200">
                            {row.plateNumber || "Belum Diinput"}
                          </span>
                        </td>
                        <td className="py-4 px-6 font-medium text-slate-700">
                          {row.cameraName}
                        </td>
                        <td className="py-4 px-6 font-sans font-semibold text-slate-500 text-xs">
                          {row.detectedAt}
                        </td>
                        <td className="py-4 px-6 font-sans font-semibold text-red-600">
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
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedItem(row);
                              }}
                              className="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs shadow-xs transition-colors cursor-pointer"
                            >
                              Verifikasi
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedItem(row);
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 text-slate-600 hover:text-blue-600 hover:bg-blue-50 font-semibold text-xs transition-colors cursor-pointer"
                              title="Lihat Detail & Edit Verifikasi"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Tinjau</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Unified Table Pagination (Server-Side) */}
            <TablePagination
              totalItems={totalItems}
              currentPage={currentPage}
              pageSize={pageSize}
              onPageChange={(page) => setCurrentPage(page)}
              onPageSizeChange={(size) => setPageSize(size)}
              itemLabel="kejadian"
            />
          </div>
        </main>
      </div>

      {/* =========================================================================
          POP-UP MODAL VERIFIKASI PELANGGARAN (FOTO BUKTI CCTV + FORM VERIFIKASI)
          ========================================================================= */}
      {selectedItem && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => setSelectedItem(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-4xl w-full border border-slate-200 shadow-2xl overflow-hidden my-auto animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header Modal */}
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/60">
              <div>
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h3 className="text-base font-semibold text-slate-900">
                    Verifikasi Kejadian {selectedItem.trackId}
                  </h3>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-semibold border uppercase ${
                      selectedItem.status === "Valid"
                        ? "bg-red-50 text-red-600 border-red-200"
                        : selectedItem.status === "Invalid"
                        ? "bg-slate-100 text-slate-600 border-slate-200"
                        : "bg-amber-50 text-amber-700 border-amber-200"
                    }`}
                  >
                    {selectedItem.status === "Pending" ? "MENUNGGU VERIFIKASI" : selectedItem.status}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  <strong className="font-semibold text-slate-700">{selectedItem.cameraName}</strong> &bull; {selectedItem.detectedAt} &bull; Ambang Batas:{" "}
                  <strong className="font-semibold text-slate-700">{selectedItem.thresholdSeconds}s</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedItem(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body Modal */}
            <div className="p-6 space-y-5 max-h-[82vh] overflow-y-auto">
              {/* Banner Durasi Ngetem */}
              <div className="bg-red-50/70 border border-red-200 rounded-2xl p-3.5 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-red-100 text-red-600 flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-5 h-5" />
                  </div>
                  <div>
                    <span className="text-[10px] font-semibold text-red-600 uppercase tracking-wider block">
                      DURASI NGETEM DI ZONA LARANGAN
                    </span>
                    <div className="flex items-baseline gap-2 mt-0.5">
                      <span className="text-xl font-semibold text-red-600">
                        {selectedItem.durationSeconds} Detik
                      </span>
                      <span className="text-xs font-semibold text-red-500">
                        (+{Math.max(0, selectedItem.durationSeconds - selectedItem.thresholdSeconds)}s Lewat Batas)
                      </span>
                    </div>
                  </div>
                </div>
                <span className="text-[11px] font-medium text-slate-500 hidden sm:inline">
                  {selectedItem.cameraCode.toUpperCase()} &bull; {cameraConfigs[selectedItem.cameraCode]?.resolution?.width || 1920}x{cameraConfigs[selectedItem.cameraCode]?.resolution?.height || 1080}
                </span>
              </div>

              {/* 2 Kolom: Kiri Foto Bukti CCTV, Kanan Form Verifikasi */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                {/* Kiri (6/12): Foto Bukti Auto-Capture CCTV */}
                <div className="lg:col-span-6 space-y-3">
                  <div className="bg-slate-50 rounded-2xl border border-slate-200/80 p-3">
                    <div className="flex items-center justify-between mb-2 text-xs">
                      <span className="font-semibold text-slate-900 flex items-center gap-1.5">
                        <Video className="w-3.5 h-3.5 text-blue-600" />
                        Bukti Auto-Capture CCTV
                      </span>
                      <span className="text-[10px] font-semibold text-slate-500">
                        YOLOv8s ONNX &bull; ByteTrack
                      </span>
                    </div>

                    <div
                      className={`relative aspect-video rounded-xl overflow-hidden bg-slate-950 border border-slate-200 cursor-pointer ${
                        isEvidenceZoomed ? "ring-2 ring-blue-500" : ""
                      }`}
                      onClick={() => setIsEvidenceZoomed((z) => !z)}
                      title="Klik untuk zoom gambar bukti"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={selectedItem.evidenceUrl}
                        alt={`Bukti ${selectedItem.trackId}`}
                        className={`w-full h-full object-cover transition-transform duration-300 ${
                          isEvidenceZoomed ? "scale-125" : "scale-100"
                        }`}
                        onError={(e) => {
                          (e.target as HTMLImageElement).src = "/placeholder-angkot.jpg";
                        }}
                      />
                      <div className="absolute top-2.5 left-2.5 bg-slate-950/80 backdrop-blur-xs text-white text-[10px] font-semibold px-2 py-0.5 rounded-md border border-slate-700/80 flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                        Auto-Capture Inset &amp; Watermark
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-slate-500 mt-2.5 pt-2 border-t border-slate-200/70">
                      <span className="flex items-center gap-1.5">
                        <Car className="w-3.5 h-3.5 text-blue-600" />
                        Plat saat ini: <strong className="text-slate-800">{selectedItem.plateNumber || "Belum Diinput"}</strong>
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setIsEvidenceZoomed((z) => !z)}
                          className="p-1.5 hover:bg-slate-200/60 rounded-lg text-slate-600 cursor-pointer"
                          title="Zoom Foto Bukti"
                        >
                          <ZoomIn className="w-3.5 h-3.5" />
                        </button>
                        <a
                          href={selectedItem.evidenceUrl}
                          download={`bukti_${selectedItem.trackId}.jpg`}
                          target="_blank"
                          rel="noreferrer"
                          className="p-1.5 hover:bg-slate-200/60 rounded-lg text-slate-600 cursor-pointer"
                          title="Unduh Foto Bukti"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Kanan (6/12): Form Hasil Verifikasi */}
                <div className="lg:col-span-6 space-y-4">
                  <div className="grid grid-cols-1 gap-3.5">
                    <div>
                      <label className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider block mb-1">
                        IDENTIFIKASI OBJEK AI (BYTETRACK)
                      </label>
                      <div className="flex items-center justify-between px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700">
                        <span>{selectedItem.trackId} (Angkot Terdeteksi)</span>
                        <Lock className="w-3.5 h-3.5 text-slate-400" />
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[11px] font-semibold text-slate-900 uppercase tracking-wider">
                          KOREKSI PLAT NOMOR
                        </label>
                        <span className="text-[10px] font-semibold text-red-600">*Wajib periksa</span>
                      </div>
                      <div className="relative">
                        <input
                          type="text"
                          value={plateForm}
                          onChange={(e) => setPlateForm(e.target.value.toUpperCase())}
                          placeholder="Contoh: F 1934 AK (isi nomor polisi angkot)"
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-sans font-semibold text-xs text-slate-900 placeholder:text-slate-400 placeholder:font-normal placeholder:normal-case focus:outline-none focus:ring-2 focus:ring-blue-500 uppercase pr-8"
                        />
                        <button
                          type="button"
                          onClick={() => setPlateForm(selectedItem.plateNumber || "")}
                          title="Reset ke nilai awal"
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="text-xs font-semibold text-slate-600 block mb-1">
                        Alasan Kejadian
                      </label>
                      <GlideSelect
                        value={reasonForm}
                        onChange={(val) => setReasonForm(val)}
                        placeholder="Pilih alasan kejadian / kategori pelanggaran..."
                        options={[
                          {
                            value: "Ngetem Menghambat Lalu Lintas",
                            label: "Ngetem Menghambat Lalu Lintas",
                            tag: "Pelanggaran",
                          },
                          {
                            value: "Menurunkan / Menaikkan Penumpang di Luar Halte",
                            label: "Menurunkan / Menaikkan Penumpang di Luar Halte",
                            tag: "Pelanggaran",
                          },
                          {
                            value: "Terjebak Antrean / Kemacetan Simpang (Bukan Pelanggaran)",
                            label: "Terjebak Antrean / Kemacetan Simpang (Bukan Pelanggaran)",
                            tag: "Non-Pelanggaran",
                          },
                          {
                            value: "Mogok / Kendala Teknis Kendaraan",
                            label: "Mogok / Kendala Teknis Kendaraan",
                            tag: "Darurat",
                          },
                        ]}
                        size="md"
                        className="w-full"
                      />
                    </div>

                    <div>
                      <label className="text-xs font-semibold text-slate-600 block mb-1">
                        Catatan Petugas (Opsional)
                      </label>
                      <textarea
                        rows={2}
                        value={notesForm}
                        onChange={(e) => setNotesForm(e.target.value)}
                        placeholder="Tambahkan catatan petugas lapangan (misal: Lokasi detail kendaraan, kondisi lalu lintas sekitar, atau ciri angkot)..."
                        className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Footer Modal: Info Verifikator & Tombol Aksi */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-4 border-t border-slate-100">
                <div className="text-xs text-slate-500">
                  <span>Verifikator: </span>
                  <strong className="text-slate-800 font-semibold">
                    {selectedItem.verifier || currentVerifier}
                  </strong>
                </div>

                <div className="flex items-center gap-2 flex-wrap justify-end">
                  <button
                    type="button"
                    onClick={handleMarkInvalid}
                    className="px-4 py-2 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Invalid</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleEditAndValid}
                    className="px-4 py-2 rounded-xl border border-blue-300 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit &amp; Valid</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleMarkValid}
                    className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-all flex items-center gap-1.5 shadow-xs cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Valid</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
