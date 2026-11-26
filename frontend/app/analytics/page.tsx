"use client";

import React, { useState, useEffect } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Sidebar } from "@/components/layout/sidebar";
import { UserProfileMenu } from "@/components/layout/user-profile-menu";
import {
  Video,
  ShieldCheck,
  Layers,
  BarChart3,
  Users,
  Settings,
  Download,
  Calendar,
  Search,
  RotateCcw,
  Eye,
  FileSpreadsheet,
  FileText,
  Clock,
  MapPin,
  TrendingUp,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  X,
  CheckCircle2,
  Car,
  Filter,
  Printer,
  Timer,
} from "lucide-react";
import { toast } from "sonner";
import { GlideSelect } from "@/components/ui/glide-select";
import { RubberSegment } from "@/components/ui/rubber-segment";
import { TablePagination } from "@/components/ui/table-pagination";

interface RekapItem {
  no: number;
  track_id: string;
  plate_number: string;
  plate_color: string;
  camera_code: string;
  camera_name: string;
  waktu_wib: string;
  duration_seconds: number;
  duration_display: string;
  verifier_name: string;
  verified_at: string;
  status: string;
  reason?: string;
  notes?: string;
  evidence_image_url?: string;
}

export default function AnalyticsPage() {
  const router = useRouter();

  // Period Tab: Bulanan | Mingguan | Harian
  const [periodTab, setPeriodTab] = useState<"Bulanan" | "Mingguan" | "Harian">("Bulanan");
  const [selectedCamera, setSelectedCamera] = useState("Semua CCTV");
  const [searchQuery, setSearchQuery] = useState("");
  const [dateRange, setDateRange] = useState("Memuat...");
  const [periodSubtitle, setPeriodSubtitle] = useState("");
  const [totalCases, setTotalCases] = useState<number>(0);

  // KPI Metrics (100% dari backend)
  const [kpiData, setKpiData] = useState({
    bulanIniLabel: "Bulan Ini",
    bulanIni: 0,
    bulanIniTrend: "Memuat data...",
    mingguIni: 0,
    mingguIniSub: "-",
    titikTeramai: "-",
    titikTeramaiSub: "0 Kejadian • 0% Kontribusi",
    jamPuncak: "--",
    jamPuncakSub: "Menunggu data",
    rataRataDurasi: "0m 0s (0 detik)",
    rataRataDurasiSub: "Batas Toleransi: 60 Detik",
  });

  // Hourly Histogram (00:00 - 23:00)
  const [hourlyData, setHourlyData] = useState<Array<{ hour: string; count: number; is_peak: boolean }>>(
    Array.from({ length: 24 }, (_, h) => ({
      hour: String(h).padStart(2, "0"),
      count: 0,
      is_peak: false,
    }))
  );

  // Location Distribution (Donut + HITL Stats)
  const [locationData, setLocationData] = useState<{
    total_valid: number;
    locations: Array<{ name: string; code: string; count: number; total_all?: number; percentage: number; color: string }>;
    manual_verification_stats: {
      all_time_validasi: number;
      koreksi_petugas: number;
      target_persen: string;
      note: string;
    };
  }>({
    total_valid: 0,
    locations: [
      { name: "Jl. Djuanda - Empang", code: "empang", count: 0, percentage: 0, color: "#3b82f6" },
      { name: "Jl. Djuanda - Suryakencana", code: "surken", count: 0, percentage: 0, color: "#1d4ed8" },
      { name: "Jl. Djuanda - Balaikota", code: "balaikota", count: 0, percentage: 0, color: "#0ea5e9" },
    ],
    manual_verification_stats: {
      all_time_validasi: 0,
      koreksi_petugas: 0,
      target_persen: "0%",
      note: "Akurasi verifikasi manual human-in-the-loop oleh petugas Dishub",
    },
  });

  // Weekly Trend
  const [weeklyData, setWeeklyData] = useState<Array<{ week: string; empang: number; surken: number; balaikota: number; total: number; dates?: string }>>([
    { week: "Mgg 1", empang: 0, surken: 0, balaikota: 0, total: 0 },
    { week: "Mgg 2", empang: 0, surken: 0, balaikota: 0, total: 0 },
    { week: "Mgg 3", empang: 0, surken: 0, balaikota: 0, total: 0 },
    { week: "Mgg 4", empang: 0, surken: 0, balaikota: 0, total: 0 },
  ]);

  // Rekap Table Data (100% dari database)
  const [rekapRows, setRekapRows] = useState<RekapItem[]>([]);

  // Pagination for table (Revisi Item 7)
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(10);

  // Modal Detail State
  const [selectedIncident, setSelectedIncident] = useState<RekapItem | null>(null);

  // Load backend summary dynamically on period or camera filter change
  useEffect(() => {
    async function fetchAnalytics() {
      try {
        const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
        const params = new URLSearchParams({
          period: periodTab,
          camera_code: selectedCamera,
        });
        const res = await fetch(`${apiUrl}/api/analytics/summary?${params.toString()}`);
        if (res.ok) {
          const json = await res.json();
          if (json.date_range_label) {
            setDateRange(json.date_range_label);
          }
          if (json.period_subtitle) {
            setPeriodSubtitle(json.period_subtitle);
          }
          if (typeof json.total_cases === "number") {
            setTotalCases(json.total_cases);
          }
          if (json.kpi_cards) {
            setKpiData({
              bulanIniLabel: json.kpi_cards.bulan_ini.label || "Bulan Ini",
              bulanIni: json.kpi_cards.bulan_ini.count ?? 0,
              bulanIniTrend: json.kpi_cards.bulan_ini.trend || "-",
              mingguIni: json.kpi_cards.minggu_ini.count ?? 0,
              mingguIniSub: `${json.kpi_cards.minggu_ini.dates} (${json.kpi_cards.minggu_ini.desc})`,
              titikTeramai: json.kpi_cards.titik_teramai.name || "Belum Ada Data",
              titikTeramaiSub: `${json.kpi_cards.titik_teramai.count ?? 0} Kejadian • ${json.kpi_cards.titik_teramai.percentage ?? 0}% Kontribusi`,
              jamPuncak: json.kpi_cards.jam_puncak.time_range || "--",
              jamPuncakSub: json.kpi_cards.jam_puncak.desc || "-",
              rataRataDurasi: json.kpi_cards.rata_rata_durasi.duration_formatted || "0m 0s (0 detik)",
              rataRataDurasiSub: `Batas Toleransi: ${json.kpi_cards.rata_rata_durasi.tolerance_limit} (${json.kpi_cards.rata_rata_durasi.multiplier})`,
            });
          }
          if (Array.isArray(json.hourly_distribution)) {
            setHourlyData(json.hourly_distribution);
          }
          if (json.location_distribution) {
            setLocationData(json.location_distribution);
          }
          if (Array.isArray(json.weekly_trend)) {
            setWeeklyData(json.weekly_trend);
          }
          if (Array.isArray(json.rekap_pelanggaran_valid)) {
            setRekapRows(json.rekap_pelanggaran_valid);
          }
        }
      } catch (err) {
        console.warn("Backend analytics not reached:", err);
      }
    }

    fetchAnalytics();
  }, [periodTab, selectedCamera]);

  // Filter Table
  const filteredRows = rekapRows.filter((r) => {
    const matchSearch =
      searchQuery === "" ||
      r.plate_number.toLowerCase().includes(searchQuery.toLowerCase()) ||
      r.track_id.toLowerCase().includes(searchQuery.toLowerCase());

    const matchCam =
      selectedCamera === "Semua CCTV" ||
      selectedCamera === "Semua CCTV (CAM-01 & CAM-02)" ||
      r.camera_name.toLowerCase().includes(selectedCamera.toLowerCase()) ||
      r.camera_code.toLowerCase().includes(selectedCamera.toLowerCase());

    return matchSearch && matchCam;
  });

  // Action: Export Excel (.CSV)
  const handleExportExcel = () => {
    const headers = [
      "No",
      "Track ID",
      "Nomor Plat",
      "Lokasi",
      "Tanggal dan Waktu",
      "Durasi Ngetem",
      "Petugas Verifikator",
      "Waktu Validasi",
      "Status",
      "Alasan Pelanggaran",
    ];

    const rows = filteredRows.map((r) => [
      r.no,
      r.track_id,
      r.plate_number,
      `"${r.camera_name}"`,
      `"${r.waktu_wib}"`,
      `"${r.duration_display}"`,
      `"${r.verifier_name}"`,
      `"${r.verified_at}"`,
      r.status,
      `"${r.reason || 'Ngetem'}"`,
    ]);

    const csvContent =
      "data:text/csv;charset=utf-8,\uFEFF" +
      [headers.join(","), ...rows.map((e) => e.join(","))].join("\n");

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute(
      "download",
      `Laporan_Analitik_Ngetem_SILOTER_${new Date().toISOString().slice(0, 10)}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    toast.success("Laporan Excel (CSV Spreadsheet) berhasil diunduh.");
  };

  // Action: Export PDF (Print View)
  const handleExportPDF = () => {
    window.print();
    toast.info("Membuka dialog cetak laporan PDF resmi Dishub Kota Bogor.");
  };

  return (
    <div className="flex h-screen w-full bg-[#f4f7fc] text-slate-800 font-sans overflow-hidden print:h-auto print:overflow-visible print:bg-white">
      {/* SIDEBAR MODULAR (Disembunyikan saat cetak) */}
      <div className="print:hidden">
        <Sidebar />
      </div>

      {/* =========================================================================
          KONTEN UTAMA: ANALITIK & LAPORAN
          ========================================================================= */}
      <main className="flex-1 flex flex-col min-w-0 overflow-y-auto print:overflow-visible">
        {/* CONTAINER BODY LAYAR WEB */}
        <div className="p-8 space-y-6 max-w-7xl w-full mx-auto print:hidden">
          {/* BARIS HEADER: JUDUL + SUBJUDUL DI KIRI, PROFILE DI KANAN */}
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="text-2xl font-semibold text-slate-900 tracking-tight leading-tight">
                  Analitik &amp; Laporan
                </h1>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                  Dishub Bogor
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1 max-w-2xl">
                Laporan agregasi validitas deteksi computer vision &amp; verifikasi petugas Dishub Kota Bogor.
              </p>
            </div>
            <UserProfileMenu />
          </div>

          {/* BARIS TOMBOL EKSPOR */}
          <div className="flex items-center justify-end gap-2.5 print:hidden">
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Ekspor Excel</span>
            </button>

            <button
              type="button"
              onClick={handleExportPDF}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
            >
              <FileText className="w-4 h-4" />
              <span>Ekspor PDF</span>
            </button>
          </div>
          {/* =====================================================================
              FILTER BAR (MATCHING MOCKUP)
              ===================================================================== */}
          <div className="bg-white rounded-2xl p-3 border border-slate-200/80 shadow-xs flex flex-wrap items-center justify-between gap-3 print:hidden">
            {/* Period Tabs: Bulanan / Mingguan / Harian (Rubber Segment) */}
            <RubberSegment
              options={[
                { value: "Bulanan", label: "Bulanan" },
                { value: "Mingguan", label: "Mingguan" },
                { value: "Harian", label: "Harian" },
              ]}
              value={periodTab}
              onChange={(tab) => setPeriodTab(tab as "Bulanan" | "Mingguan" | "Harian")}
              size="sm"
            />

            {/* Rentang Tanggal */}
            <div className="flex flex-col min-w-[180px]">
              <span className="text-[10px] font-semibold text-slate-500 mb-0.5">
                Rentang Tanggal
              </span>
              <div className="flex items-center gap-2 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-700">
                <Calendar className="w-3.5 h-3.5 text-slate-400" />
                <span>{dateRange}</span>
              </div>
            </div>

            {/* Lokasi CCTV (Glide Select) */}
            <div className="flex flex-col min-w-[200px]">
              <span className="text-[10px] font-semibold text-slate-500 mb-0.5">
                Lokasi CCTV
              </span>
              <GlideSelect
                value={selectedCamera}
                onChange={(val) => setSelectedCamera(val)}
                options={[
                  { value: "Semua CCTV", label: "Semua CCTV" },
                  { value: "Jl. Djuanda - Empang", label: "Jl. Djuanda - Empang", tag: "CCTV 01" },
                  { value: "Jl. Djuanda - Suryakencana", label: "Jl. Djuanda - Suryakencana", tag: "CCTV 02" },
                  { value: "Jl. Djuanda - Balaikota", label: "Jl. Djuanda - Balaikota", tag: "CCTV 03" },
                ]}
                size="sm"
              />
            </div>

            {/* Search Plat / Track ID */}
            <div className="flex flex-col min-w-[160px] flex-1">
              <span className="text-[10px] font-semibold text-slate-500 mb-0.5">
                Cari Plat / Track ID
              </span>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Cari Plat / Track ID..."
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:outline-hidden focus:ring-2 focus:ring-blue-500/20"
                />
              </div>
            </div>
          </div>

          {/* =====================================================================
              4 STATS CARDS (MATCHING COMMAND CENTER HARMONY)
              ===================================================================== */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Card 1: Periode Aktif */}
            <div className="relative overflow-hidden bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs">
              <span className="text-xs font-semibold text-slate-500 block">
                {kpiData.bulanIniLabel}
              </span>
              <div className="flex items-baseline gap-2 mt-1">
                <span className="text-2xl font-semibold text-slate-900">
                  {kpiData.bulanIni}
                </span>
                <span className="text-xs font-medium text-slate-500">Kasus</span>
              </div>
              <p className="text-[11px] font-semibold text-emerald-600 mt-1 truncate">
                {kpiData.bulanIniTrend}
              </p>
              <Calendar className="absolute -bottom-2 -right-2 w-20 h-20 text-red-500/50 pointer-events-none" />
            </div>

            {/* Card 3: Titik CCTV Teramai */}
            <div className="relative overflow-hidden bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs">
              <span className="text-xs font-semibold text-slate-500 block">
                Titik CCTV Teramai
              </span>
              <span className="text-lg font-semibold text-slate-900 mt-1 block truncate">
                {kpiData.titikTeramai}
              </span>
              <p className="text-[11px] text-blue-600 font-semibold mt-1 truncate">
                {kpiData.titikTeramaiSub}
              </p>
              <MapPin className="absolute -bottom-2 -right-2 w-20 h-20 text-blue-500/50 pointer-events-none" />
            </div>

            {/* Card 4: Jam Puncak Paling Rawan */}
            <div className="relative overflow-hidden bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs">
              <span className="text-xs font-semibold text-slate-500 block">
                Jam Puncak Paling Rawan
              </span>
              <span className="text-lg font-semibold text-slate-900 mt-1 block truncate">
                {kpiData.jamPuncak}
              </span>
              <p className="text-[11px] text-slate-400 font-medium mt-1 truncate">
                {kpiData.jamPuncakSub}
              </p>
              <Clock className="absolute -bottom-2 -right-2 w-20 h-20 text-emerald-500/50 pointer-events-none" />
            </div>

            {/* Card 5: Rata-Rata Durasi Ngetem */}
            <div className="relative overflow-hidden bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs">
              <span className="text-xs font-semibold text-slate-500 block">
                Rata-Rata Durasi
              </span>
              <span className="text-lg font-semibold text-slate-900 mt-1 block truncate">
                {kpiData.rataRataDurasi}
              </span>
              <p className="text-[11px] text-red-600 font-semibold mt-1 truncate">
                {kpiData.rataRataDurasiSub}
              </p>
              <Timer className="absolute -bottom-2 -right-2 w-20 h-20 text-indigo-500/50 pointer-events-none" />
            </div>
          </div>

          {/* =====================================================================
              ROW CHARTS: HISTOGRAM 24 JAM & PELANGGARAN PER LOKASI
              ===================================================================== */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Chart Kiri: Pelanggaran per Jam (2 Columns wide) */}
            <div className="lg:col-span-2 bg-white rounded-2xl p-6 border border-slate-200/80 shadow-xs flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-semibold text-slate-900">
                      Pelanggaran per Jam
                    </h2>
                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-blue-50 text-blue-600 border border-blue-100">
                      24 Jam
                    </span>
                  </div>

                  {/* Legend */}
                  <div className="flex items-center gap-4 text-[11px] font-medium text-slate-600">
                    <div className="flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-xs bg-blue-500" />
                      <span>Normal Flow</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-xs bg-red-600" />
                      <span>Peak Jam Rawan</span>
                    </div>
                  </div>
                </div>

                <p className="text-xs text-slate-400 mt-1">
                  Histogram intensitas kejadian ngetem per interval jam (00.00–23.00 WIB)
                </p>

                {/* SVG Histogram */}
                <div className="mt-6 h-56 w-full flex items-end gap-1.5 sm:gap-2 px-2 pt-6 pb-2 border-b border-slate-100 relative">
                  {/* Grid Lines */}
                  <div className="absolute inset-x-0 top-6 border-b border-dashed border-slate-100 pointer-events-none" />
                  <div className="absolute inset-x-0 top-1/2 border-b border-dashed border-slate-100 pointer-events-none" />

                  {(() => {
                    const maxVal = Math.max(5, ...hourlyData.map((item) => item.count));
                    return hourlyData.map((d) => {
                      const heightPercent = d.count === 0 ? 2 : Math.max((d.count / maxVal) * 100, 6);

                      return (
                        <div
                          key={d.hour}
                          className="flex-1 flex flex-col items-center justify-end h-full group relative"
                        >
                          {/* Tooltip on hover */}
                          <div className="opacity-0 group-hover:opacity-100 transition-opacity absolute -top-8 px-2 py-1 bg-slate-900 text-white text-[10px] rounded-md font-sans font-semibold pointer-events-none z-10 whitespace-nowrap shadow-md">
                            Jam {d.hour}:00 • {d.count} kasus
                          </div>

                          {/* Bar */}
                          <div
                            style={{ height: `${heightPercent}%` }}
                            className={`w-full rounded-t-xs transition-all duration-700 ease-out ${
                              d.count === 0
                                ? "bg-slate-200"
                                : d.is_peak
                                ? "bg-red-600 hover:bg-red-700"
                                : "bg-blue-500 hover:bg-blue-600"
                            }`}
                          />
                        </div>
                      );
                    });
                  })()}
                </div>

                {/* X-Axis labels */}
                <div className="flex justify-between px-2 pt-2 text-[10px] text-slate-400 font-sans font-semibold">
                  {hourlyData
                    .filter((_, idx) => idx % 2 === 0)
                    .map((d) => (
                      <span key={d.hour}>{d.hour}</span>
                    ))}
                  <span>23</span>
                </div>
              </div>

              {/* Informational Callout matching mockup */}
              <div className="mt-5 p-3 rounded-xl bg-slate-50 border border-slate-100 flex items-start gap-2.5">
                <span className="text-[11px] text-slate-600 leading-relaxed">
                  Puncak akumulasi terjadi saat pergantian shift perkantoran &amp; rute commuter line Stasiun Bogor menuju Baranangsiang/Bubulak.{" "}
                  <span className="font-semibold text-slate-800">Sampling: 100% Validated</span>
                </span>
              </div>
            </div>

            {/* Chart Kanan: Pelanggaran per Lokasi (Donut & HITL Plate Stats) */}
            <div className="bg-white rounded-2xl p-6 border border-slate-200/80 shadow-xs flex flex-col justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Pelanggaran per Lokasi
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Distribusi insiden valid per kamera pantau
                </p>

                {/* Donut Ring Visual (Dinamis dari Backend) */}
                <div className="relative my-6 flex items-center justify-center">
                  <svg className="w-40 h-40 transform -rotate-90" viewBox="0 0 100 100">
                    <circle
                      cx="50"
                      cy="50"
                      r="40"
                      stroke="#e2e8f0"
                      strokeWidth="14"
                      fill="transparent"
                    />
                    {(() => {
                      const circumference = 2 * Math.PI * 40;
                      let cumulativeOffset = 0;
                      return locationData.locations.map((loc) => {
                        const segLen = (loc.percentage / 100) * circumference;
                        const offset = cumulativeOffset;
                        cumulativeOffset += segLen;
                        if (segLen <= 0) return null;
                        return (
                          <circle
                            key={loc.code}
                            cx="50"
                            cy="50"
                            r="40"
                            stroke={loc.color}
                            strokeWidth="14"
                            strokeDasharray={`${segLen} ${circumference}`}
                            strokeDashoffset={-offset}
                            fill="transparent"
                            className="transition-all duration-700 ease-out"
                          />
                        );
                      });
                    })()}
                  </svg>
                  {/* Center Text */}
                  <div className="absolute text-center">
                    <span className="text-2xl font-semibold text-slate-900 leading-none block">
                      {locationData.total_valid}
                    </span>
                    <span className="text-[9.5px] font-semibold text-slate-400 uppercase tracking-widest mt-1 block">
                      INSIDEN VALID
                    </span>
                  </div>
                </div>

                {/* Location breakdown items */}
                <div className="space-y-2 text-xs">
                  {locationData.locations.map((loc) => (
                    <div
                      key={loc.code}
                      className="flex items-center justify-between p-2 rounded-lg bg-slate-50/80 border border-slate-200/70"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-xs shrink-0"
                          style={{ backgroundColor: loc.color }}
                        />
                        <span className="font-semibold text-slate-700 truncate">{loc.name}</span>
                      </div>
                      <span className="font-semibold text-slate-900 shrink-0 ml-2">
                        {loc.count} ({loc.percentage}%)
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Sub-Card: Hasil Verifikasi Plat Manual (HITL) */}
              <div className="mt-5 p-3 rounded-xl bg-slate-50 border border-slate-200/80">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] font-semibold text-slate-800">
                    Hasil Verifikasi Petugas
                  </span>
                  <span className="text-[10px] font-semibold text-blue-600 bg-blue-50 px-1.5 py-0.5 rounded">
                    Review: {locationData.manual_verification_stats.target_persen}
                  </span>
                </div>
                <div className="text-[10.5px] text-slate-500 space-y-0.5">
                  <p>Total Validasi Valid: <span className="font-semibold text-slate-800">{locationData.manual_verification_stats.all_time_validasi} unit</span></p>
                  <p>Total Ditinjau Petugas: <span className="font-semibold text-slate-800">{locationData.manual_verification_stats.koreksi_petugas} unit</span></p>
                </div>
                <p className="text-[9.5px] text-slate-400 mt-2 leading-tight">
                  Single-class vision intelligence melacak durasi kendaraan di ROI, verifikasi nomor polisi dilakukan petugas.
                </p>
              </div>
            </div>
          </div>

          {/* =====================================================================
              MIDDLE CHART: TREN PELANGGARAN PER MINGGU
              ===================================================================== */}
          <div className="bg-white rounded-2xl p-6 border border-slate-200/80 shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-semibold text-slate-900">
                    Tren Pelanggaran per Minggu ({periodSubtitle || "Bulan Berjalan"})
                  </h2>
                  <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-blue-50 text-blue-600 border border-blue-100">
                    4 Minggu
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
                  Akumulasi kasus per minggu bulan berjalan &bull; Total {weeklyData.reduce((acc, w) => acc + w.total, 0)} kasus
                </p>
              </div>

              {/* Legend */}
              <div className="flex items-center gap-4 text-xs font-semibold text-slate-600 flex-wrap">
                <div className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-xs bg-[#3b82f6]" />
                  <span>Empang (CCTV 01)</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-xs bg-[#1d4ed8]" />
                  <span>Suryakencana (CCTV 02)</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-xs bg-[#0ea5e9]" />
                  <span>Balaikota (CCTV 03)</span>
                </div>
              </div>
            </div>

            {/* Weekly Grouped Bar Chart */}
            <div className="h-44 w-full flex items-end justify-around pt-6 pb-2 border-b border-slate-100">
              {(() => {
                const maxWeekBar = Math.max(5, ...weeklyData.flatMap((w) => [w.empang, w.surken, w.balaikota]));
                return weeklyData.map((w) => (
                  <div key={w.week} className="flex flex-col items-center gap-2 group">
                    <div className="flex items-end gap-1.5 h-32">
                      {/* Empang Bar */}
                      <div
                        style={{ height: `${w.empang === 0 ? 4 : Math.max((w.empang / maxWeekBar) * 100, 8)}%` }}
                        className={`w-6 sm:w-8 rounded-t-xs transition-all duration-700 ease-out relative ${w.empang === 0 ? "bg-slate-200" : "bg-[#3b82f6] hover:bg-blue-600"}`}
                      >
                        <span className="absolute -top-5 left-1/2 -translate-x-1/2 text-[10px] font-sans font-semibold text-slate-600">
                          {w.empang}
                        </span>
                      </div>

                      {/* Surken Bar */}
                      <div
                        style={{ height: `${w.surken === 0 ? 4 : Math.max((w.surken / maxWeekBar) * 100, 8)}%` }}
                        className={`w-6 sm:w-8 rounded-t-xs transition-all duration-700 ease-out relative ${w.surken === 0 ? "bg-slate-200" : "bg-[#1d4ed8] hover:bg-blue-800"}`}
                      >
                        <span className="absolute -top-5 left-1/2 -translate-x-1/2 text-[10px] font-sans font-semibold text-slate-600">
                          {w.surken}
                        </span>
                      </div>

                      {/* Balaikota Bar */}
                      <div
                        style={{ height: `${w.balaikota === 0 ? 4 : Math.max((w.balaikota / maxWeekBar) * 100, 8)}%` }}
                        className={`w-6 sm:w-8 rounded-t-xs transition-all duration-700 ease-out relative ${w.balaikota === 0 ? "bg-slate-200" : "bg-[#0ea5e9] hover:bg-sky-600"}`}
                      >
                        <span className="absolute -top-5 left-1/2 -translate-x-1/2 text-[10px] font-sans font-semibold text-slate-600">
                          {w.balaikota}
                        </span>
                      </div>
                    </div>

                    <span className="text-xs font-semibold text-slate-700 mt-1">
                      {w.week}
                    </span>
                  </div>
                ));
              })()}
            </div>

            <div className="flex items-center justify-between pt-3">
              <p className="text-[11px] text-slate-500 font-medium">
                Distribusi mingguan: {weeklyData.map((w) => `${w.week}: ${w.total}`).join(" • ")}
              </p>
              <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                DATA REAL-TIME DB ({totalCases} Total)
              </span>
            </div>
          </div>

          {/* =====================================================================
              BOTTOM TABLE: REKAP PELANGGARAN VALID
              ===================================================================== */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Rekap Pelanggaran Valid
                  </h3>
                  <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-blue-50 text-blue-600 border border-blue-100">
                    Log Audit Tervalidasi
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
                  Daftar kasus yang telah diverifikasi valid oleh petugas pengawas lapangan
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4 text-center">No</th>
                    <th className="py-3 px-4">Track ID</th>
                    <th className="py-3 px-4">Nomor Plat</th>
                    <th className="py-3 px-4">Lokasi</th>
                    <th className="py-3 px-4">Tanggal dan Waktu</th>
                    <th className="py-3 px-4">Durasi</th>
                    <th className="py-3 px-4">Petugas Verifikator</th>
                    <th className="py-3 px-4 text-center">Status</th>
                    <th className="py-3 px-4 text-center">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredRows
                    .slice((currentPage - 1) * pageSize, currentPage * pageSize)
                    .map((row, idx) => (
                    <tr
                      key={`${row.track_id}-${row.no}`}
                      onClick={() => setSelectedIncident(row)}
                      className="hover:bg-slate-50/80 transition-colors cursor-pointer group"
                    >
                      {/* NO */}
                      <td className="py-3.5 px-4 text-center font-medium text-slate-400">
                        {(currentPage - 1) * pageSize + idx + 1}
                      </td>

                      {/* TRACK ID */}
                      <td className="py-3.5 px-4 font-sans font-semibold font-semibold text-slate-800">
                        {row.track_id}
                      </td>

                      {/* NOMOR PLAT */}
                      <td className="py-3.5 px-4">
                        <span className="inline-block px-2.5 py-1 rounded-md bg-slate-100 font-sans font-semibold font-semibold text-slate-900 tracking-wide text-xs border border-slate-200">
                          {row.plate_number}
                        </span>
                      </td>

                      {/* LOKASI */}
                      <td className="py-3.5 px-4 font-medium text-slate-700">
                        {row.camera_name}
                      </td>

                      {/* TANGGAL DAN WAKTU */}
                      <td className="py-3.5 px-4 font-sans font-semibold text-[11px] text-slate-500">
                        {row.waktu_wib}
                      </td>

                      {/* DURASI */}
                      <td className="py-3.5 px-4 font-semibold text-red-600 font-sans font-semibold">
                        {row.duration_display}
                      </td>

                      {/* PETUGAS VERIFIKATOR */}
                      <td className="py-3.5 px-4">
                        <div>
                          <p className="font-semibold text-slate-800 leading-tight">
                            {row.verifier_name}
                          </p>
                          <p className="text-[10px] text-slate-400 mt-0.5">
                            {row.verified_at}
                          </p>
                        </div>
                      </td>

                      {/* STATUS */}
                      <td className="py-3.5 px-4 text-center">
                        <span className="inline-flex px-2 py-0.5 rounded text-[10.5px] font-semibold bg-red-50 text-red-600 border border-red-200">
                          {row.status}
                        </span>
                      </td>

                      {/* AKSI */}
                      <td className="py-3.5 px-4 text-center">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedIncident(row);
                          }}
                          className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
                          title="Lihat Detail Bukti"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                  {filteredRows.length === 0 && (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-slate-400 text-xs">
                        Tidak ada rekaman pelanggaran yang cocok dengan filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Paginasi Tabel Terintegrasi */}
            <TablePagination
              totalItems={filteredRows.length}
              currentPage={currentPage}
              pageSize={pageSize}
              onPageChange={(page) => setCurrentPage(page)}
              onPageSizeChange={(size) => setPageSize(size)}
              itemLabel="rekaman terverifikasi"
            />
          </div>
        </div>

        {/* =========================================================================
            LAPORAN RESMI CETAK (PDF / PRINT VIEW DISHUB KOTA BOGOR)
            ========================================================================= */}
        <div className="hidden print:block w-full max-w-[210mm] mx-auto p-8 text-black bg-white font-serif text-[12px] leading-relaxed">
          {/* KOP SURAT RESMI */}
          <div className="text-center pb-3 border-b-2 border-black relative">
            <h3 className="text-sm font-semibold uppercase tracking-wider">
              Pemerintah Kota Bogor
            </h3>
            <h2 className="text-lg font-semibold uppercase tracking-wide mt-0.5">
              Dinas Perhubungan
            </h2>
            <h4 className="text-xs font-semibold tracking-normal text-slate-700">
              Bidang Lalu Lintas • Traffic Management Center (TMC)
            </h4>
            <p className="text-[10px] text-slate-600 mt-1 font-sans">
              Jl. Raya Tajur No. 54, RT.01/RW.04, Muarasari, Kec. Bogor Selatan, Kota Bogor, Jawa Barat 16137
            </p>
            <div className="mt-2 border-b border-black w-full" />
          </div>

          {/* JUDUL DOKUMEN & METADATA */}
          <div className="mt-6 text-center">
            <h1 className="text-sm font-semibold uppercase underline tracking-wide">
              Laporan Rekapitulasi Pelanggaran Loitering Angkutan Umum
            </h1>
            <p className="text-[10px] font-sans text-slate-600 mt-1">
              Sistem SILOTER (YOLOv8s ONNX &amp; ByteTrack Real-Time CV)
            </p>
          </div>

          <div className="mt-4 flex justify-between items-end text-[11px] font-sans border-b border-slate-300 pb-2">
            <div>
              <p><strong>Periode Analisis:</strong> {periodTab} ({dateRange})</p>
              <p><strong>Lokasi Pantauan:</strong> {selectedCamera}</p>
              <p><strong>Status Validasi:</strong> Kasus Tervalidasi Resmi TMC Dishub</p>
            </div>
            <div className="text-right">
              <p><strong>Tanggal Unduh:</strong> {new Date().toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" })}</p>
              <p><strong>Waktu Cetak:</strong> {new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })} WIB</p>
              <p><strong>Model Aktif:</strong> YOLOv8s ONNX (Production Locked)</p>
            </div>
          </div>

          {/* RINGKASAN EKSEKUTIF */}
          <div className="mt-4">
            <h5 className="font-semibold text-[11px] uppercase mb-1.5 font-sans text-slate-900">
              I. Ringkasan Eksekutif
            </h5>
            <table className="w-full border-collapse border border-slate-400 text-[11px] font-sans">
              <tbody>
                <tr className="bg-slate-100">
                  <td className="border border-slate-400 p-2 font-semibold">Total Kasus ({kpiData.bulanIniLabel})</td>
                  <td className="border border-slate-400 p-2 font-semibold text-center">{kpiData.bulanIni} Kasus</td>
                  <td className="border border-slate-400 p-2 font-semibold">Insiden Tervalidasi Valid</td>
                  <td className="border border-slate-400 p-2 font-semibold text-center">{locationData.total_valid} Kasus</td>
                </tr>
                <tr>
                  <td className="border border-slate-400 p-2 font-semibold">Titik Paling Sering Terjadi</td>
                  <td className="border border-slate-400 p-2 text-center">{kpiData.titikTeramai}</td>
                  <td className="border border-slate-400 p-2 font-semibold">Rata-Rata Durasi Ngetem</td>
                  <td className="border border-slate-400 p-2 text-center">{kpiData.rataRataDurasi}</td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* TABEL DATA REKAPITULASI PELANGGARAN */}
          <div className="mt-5">
            <h5 className="font-semibold text-[11px] uppercase mb-1.5 font-sans text-slate-900">
              II. Daftar Insiden Pelanggaran Loitering Terekam
            </h5>
            <table className="w-full border-collapse border border-slate-400 text-[10px] font-sans">
              <thead>
                <tr className="bg-slate-100 text-slate-900">
                  <th className="border border-slate-400 px-2 py-1.5 text-center w-8">No</th>
                  <th className="border border-slate-400 px-2 py-1.5 text-left">Track ID</th>
                  <th className="border border-slate-400 px-2 py-1.5 text-left">Nomor Plat</th>
                  <th className="border border-slate-400 px-2 py-1.5 text-left">Lokasi CCTV</th>
                  <th className="border border-slate-400 px-2 py-1.5 text-center">Waktu Kejadian</th>
                  <th className="border border-slate-400 px-2 py-1.5 text-center">Durasi</th>
                  <th className="border border-slate-400 px-2 py-1.5 text-center">Status</th>
                  <th className="border border-slate-400 px-2 py-1.5 text-left">Verifikator</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.slice(0, 20).map((row: RekapItem, idx: number) => (
                  <tr key={row.no} className={idx % 2 === 1 ? "bg-slate-50" : "bg-white"}>
                    <td className="border border-slate-400 px-2 py-1 text-center font-sans font-semibold">{idx + 1}</td>
                    <td className="border border-slate-400 px-2 py-1 font-sans font-semibold font-semibold">{row.track_id}</td>
                    <td className="border border-slate-400 px-2 py-1 font-sans font-semibold">{row.plate_number}</td>
                    <td className="border border-slate-400 px-2 py-1">{row.camera_name}</td>
                    <td className="border border-slate-400 px-2 py-1 text-center">{row.waktu_wib}</td>
                    <td className="border border-slate-400 px-2 py-1 text-center font-sans font-semibold font-semibold">{row.duration_display}</td>
                    <td className="border border-slate-400 px-2 py-1 text-center font-semibold">
                      {row.status === "Valid" ? "VALID" : row.status === "Menunggu" ? "PENDING" : "DITOLAK"}
                    </td>
                    <td className="border border-slate-400 px-2 py-1">{row.verifier_name}</td>
                  </tr>
                ))}
                {filteredRows.length === 0 && (
                  <tr>
                    <td colSpan={8} className="border border-slate-400 p-4 text-center text-slate-500 italic">
                      Tidak ada data pelanggaran untuk kriteria filter yang dipilih.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            {filteredRows.length > 20 && (
              <p className="text-[9px] text-slate-500 italic mt-1 font-sans">
                * Menampilkan 20 data teratas dari total {filteredRows.length} catatan insiden. Seluruh data lengkap dapat diunduh melalui format Excel.
              </p>
            )}
          </div>

          {/* LEMBAR PENGESAHAN DOKUMEN */}
          <div className="mt-10 pt-4 break-inside-avoid">
            <div className="flex justify-between items-start text-[11px] font-sans">
              <div className="text-center w-60">
                <p>Operator Verifikator TMC,</p>
                <div className="h-16" />
                <p className="font-semibold underline uppercase">Bripka Ahmad Hidayat</p>
                <p className="text-slate-600 text-[10px]">NIP. 19880412 201201 1 003</p>
              </div>

              <div className="text-center w-60">
                <p>Bogor, {new Date().toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" })}</p>
                <p>Mengetahui,</p>
                <p className="font-semibold">Kepala Bidang Lalu Lintas Dishub Kota Bogor</p>
                <div className="h-16" />
                <p className="font-semibold underline uppercase">Ir. Bambang Sukmono, M.T.</p>
                <p className="text-slate-600 text-[10px]">NIP. 19740516 199803 1 002</p>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* =========================================================================
          MODAL DETAIL INSIDEN REKAP (LENGKAP DENGAN FOTO BUKTI CCTV)
          ========================================================================= */}
      {selectedIncident && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => setSelectedIncident(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-2xl w-full border border-slate-200 shadow-2xl overflow-hidden my-auto animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/60">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-semibold text-slate-900 text-base">
                    Detail Pelanggaran {selectedIncident.track_id}
                  </h3>
                  <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-red-50 text-red-600 border border-red-200">
                    {selectedIncident.status}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  {selectedIncident.camera_name} &bull; {selectedIncident.waktu_wib}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedIncident(null)}
                className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 max-h-[82vh] overflow-y-auto">
              {/* Foto Bukti Auto-Capture CCTV */}
              <div className="bg-slate-50 rounded-2xl border border-slate-200/80 p-3">
                <div className="flex items-center justify-between mb-2 text-xs">
                  <span className="font-semibold text-slate-800 flex items-center gap-1.5">
                    <Video className="w-3.5 h-3.5 text-blue-600" />
                    Foto Bukti Auto-Capture CCTV
                  </span>
                  <a
                    href={selectedIncident.evidence_image_url || "/placeholder-angkot.jpg"}
                    download={`bukti_${selectedIncident.track_id}.jpg`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-700"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Unduh Bukti</span>
                  </a>
                </div>
                <div className="relative aspect-video w-full rounded-xl overflow-hidden bg-slate-950 border border-slate-200">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={selectedIncident.evidence_image_url || "/placeholder-angkot.jpg"}
                    alt={`Bukti pelanggaran ${selectedIncident.track_id}`}
                    className="w-full h-full object-cover"
                    onError={(e) => {
                      (e.target as HTMLImageElement).src = "/placeholder-angkot.jpg";
                    }}
                  />
                  <div className="absolute top-2.5 left-2.5 bg-slate-950/80 backdrop-blur-xs text-white text-[10px] font-semibold px-2 py-0.5 rounded-md border border-slate-700/80 flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                    Bukti Terverifikasi ({selectedIncident.camera_code.toUpperCase()})
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                  <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block">
                    NOMOR PLAT POLISI
                  </span>
                  <span className="text-base font-sans font-semibold text-slate-900 mt-1 block">
                    {selectedIncident.plate_number || "Belum Diinput"}
                  </span>
                  <span className="text-[10.5px] text-slate-500 mt-0.5 block">
                    {selectedIncident.plate_color}
                  </span>
                </div>

                <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                  <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block">
                    DURASI HENTI DI ROI
                  </span>
                  <span className="text-base font-sans font-semibold text-red-600 mt-1 block">
                    {selectedIncident.duration_display}
                  </span>
                  <span className="text-[10.5px] text-slate-500 mt-0.5 block">
                    Lokasi: {selectedIncident.camera_name}
                  </span>
                </div>
              </div>

              <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-100 text-xs space-y-2.5">
                <div>
                  <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block">
                    ALASAN KEJADIAN / PELANGGARAN
                  </span>
                  <p className="font-semibold text-slate-800 mt-0.5">
                    {selectedIncident.reason || "-"}
                  </p>
                </div>

                <div>
                  <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block">
                    CATATAN PETUGAS LAPANGAN
                  </span>
                  <p className="text-slate-600 mt-0.5">
                    {selectedIncident.notes || "-"}
                  </p>
                </div>

                <div className="pt-2 border-t border-slate-200/80 flex items-center justify-between text-[11px] text-slate-500">
                  <span>Diverifikasi oleh: <strong className="text-slate-700">{selectedIncident.verifier_name}</strong></span>
                  <span>{selectedIncident.verified_at}</span>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => router.push("/events")}
                  className="text-xs font-semibold text-blue-600 hover:text-blue-700 flex items-center gap-1.5 cursor-pointer"
                >
                  <span>Buka di Menu Verifikasi</span>
                  <ChevronRight className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedIncident(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

