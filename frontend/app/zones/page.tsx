"use client";

import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { Sidebar } from "@/components/layout/sidebar";
import { UserProfileMenu } from "@/components/layout/user-profile-menu";
import {
  Save,
  Undo2,
  Video,
  CheckCircle2,
  AlertTriangle,
  MapPin,
  Info,
  Clock,
  Check,
  X,
  Plus,
  Move,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { RubberSegment } from "@/components/ui/rubber-segment";

interface NormalizedPoint {
  x: number; // 0.0 - 1.0
  y: number; // 0.0 - 1.0
}

type Polygon = NormalizedPoint[];
type EditorMode = "idle" | "draw" | "edit" | "delete";

interface CameraOption {
  code: string;
  label: string;
  dbName: string;
  sub: string;
  defaultWidth: number;
  defaultHeight: number;
  defaultThreshold: number;
}

const CAMERAS: CameraOption[] = [
  {
    code: "empang",
    label: "CCTV 01 • Empang",
    dbName: "Jl. Djuanda - Empang",
    sub: "Bogor Selatan",
    defaultWidth: 1920,
    defaultHeight: 1080,
    defaultThreshold: 60,
  },
  {
    code: "surken",
    label: "CCTV 02 • Suryakencana",
    dbName: "Jl. Djuanda - Suryakencana",
    sub: "Bogor Tengah",
    defaultWidth: 1920,
    defaultHeight: 1080,
    defaultThreshold: 60,
  },
  {
    code: "balaikota",
    label: "CCTV 03 • Balaikota",
    dbName: "Jl. Djuanda - Balaikota",
    sub: "Bogor Tengah",
    defaultWidth: 704,
    defaultHeight: 576,
    defaultThreshold: 60,
  },
];

function serializePolygons(polys: Polygon[]): string {
  return JSON.stringify(
    polys.map((poly) =>
      poly.map((p) => [Number(p.x.toFixed(4)), Number(p.y.toFixed(4))])
    )
  );
}

function parseRoiFromApi(rawRoi: unknown): Polygon[] {
  if (!Array.isArray(rawRoi) || rawRoi.length === 0) return [];
  const first = rawRoi[0];
  // Multi-polygon format: [[[x, y], ...], ...]
  if (Array.isArray(first) && first.length > 0 && Array.isArray(first[0])) {
    return rawRoi
      .filter((poly) => Array.isArray(poly) && poly.length >= 3)
      .map((poly: number[][]) =>
        poly.map((pt) => ({ x: Number(pt[0]), y: Number(pt[1]) }))
      );
  }
  // Single polygon format: [[x, y], ...]
  if (rawRoi.length >= 3 && Array.isArray(first) && typeof first[0] === "number") {
    return [
      (rawRoi as number[][]).map((pt) => ({
        x: Number(pt[0]),
        y: Number(pt[1]),
      })),
    ];
  }
  return [];
}

function isPointInPolygon(pt: NormalizedPoint, poly: Polygon): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export default function ZonesPage() {
  const [selectedCamera, setSelectedCamera] = useState<string>("empang");

  // Resolusi aktual stream kamera (mencegah crop agar kanvas presisi 1:1 dengan backend)
  const [camResolution, setCamResolution] = useState<{ w: number; h: number }>({
    w: 1920,
    h: 1080,
  });

  // Daftar poligon tersimpan & sedang diedit
  const [savedPolygons, setSavedPolygons] = useState<Polygon[]>([]);
  const [polygons, setPolygons] = useState<Polygon[]>([]);
  const [draftPoints, setDraftPoints] = useState<NormalizedPoint[]>([]);

  // Mode interaksi kanvas
  const [editorMode, setEditorMode] = useState<EditorMode>("idle");
  const [mousePos, setMousePos] = useState<NormalizedPoint | null>(null);
  const [draggingVertex, setDraggingVertex] = useState<{
    polyIdx: number;
    ptIdx: number;
  } | null>(null);
  const [hoveredDeleteIdx, setHoveredDeleteIdx] = useState<number | null>(null);
  const [deleteConfirmIdx, setDeleteConfirmIdx] = useState<number | null>(null);

  // Pengaturan Threshold Input (Simpan / Batal muncul saat diubah)
  const [savedThreshold, setSavedThreshold] = useState<number>(60);
  const [thresholdInput, setThresholdInput] = useState<string>("60");
  const [isSavingThreshold, setIsSavingThreshold] = useState<boolean>(false);

  // Status simpan ROI & stream
  const [isSavingRoi, setIsSavingRoi] = useState<boolean>(false);
  const [streamError, setStreamError] = useState<boolean>(false);
  const [streamKey, setStreamKey] = useState<number>(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const currentCamera =
    CAMERAS.find((c) => c.code === selectedCamera) || CAMERAS[0];
  const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

  // Deteksi perubahan poligon dibandingkan data tersimpan di server
  const hasPolygonChanges = useMemo(() => {
    return serializePolygons(polygons) !== serializePolygons(savedPolygons);
  }, [polygons, savedPolygons]);

  // Deteksi perubahan threshold
  const parsedThreshold = Number(thresholdInput);
  const isThresholdValid =
    !Number.isNaN(parsedThreshold) &&
    Number.isInteger(parsedThreshold) &&
    parsedThreshold >= 10 &&
    parsedThreshold <= 600;
  const hasThresholdChanges =
    thresholdInput.trim() !== String(savedThreshold);

  // 1. Load konfigurasi kamera dari backend
  const loadCameraConfig = useCallback(
    async (camCode: string) => {
      const camMeta = CAMERAS.find((c) => c.code === camCode) || CAMERAS[0];
      setCamResolution({ w: camMeta.defaultWidth, h: camMeta.defaultHeight });

      try {
        const res = await fetch(`${apiUrl}/api/cameras`);
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data)) {
            const found = data.find((c: any) => c.camera_code === camCode);
            if (found) {
              if (found.resolution_width && found.resolution_height) {
                setCamResolution({
                  w: found.resolution_width,
                  h: found.resolution_height,
                });
              }
              const thresh = found.threshold_seconds ?? camMeta.defaultThreshold;
              setSavedThreshold(thresh);
              setThresholdInput(String(thresh));

              const parsed = parseRoiFromApi(found.roi_polygon);
              setSavedPolygons(parsed);
              setPolygons(parsed);
              setDraftPoints([]);
              setEditorMode("idle");
              setDeleteConfirmIdx(null);
              setHoveredDeleteIdx(null);
              return;
            }
          }
        }
      } catch (err) {
        console.warn("Backend cameras API unreachable:", err);
      }

      setSavedThreshold(camMeta.defaultThreshold);
      setThresholdInput(String(camMeta.defaultThreshold));
      setSavedPolygons([]);
      setPolygons([]);
      setDraftPoints([]);
      setEditorMode("idle");
    },
    [apiUrl]
  );

  useEffect(() => {
    setStreamError(false);
    loadCameraConfig(selectedCamera);
  }, [selectedCamera, loadCameraConfig]);

  // 2. Hitung koordinat normalisasi [0.0 - 1.0] dari pointer event
  const getNormalizedCoords = (
    e: React.PointerEvent<HTMLCanvasElement> | React.MouseEvent<HTMLCanvasElement>
  ): NormalizedPoint | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const normX = Math.max(0.0, Math.min(1.0, (e.clientX - rect.left) / rect.width));
    const normY = Math.max(0.0, Math.min(1.0, (e.clientY - rect.top) / rect.height));
    return { x: normX, y: normY };
  };

  // 3. Render Kanvas (Poligon Tersimpan + Draft + Mode Edit/Delete)
  const drawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // A. Render semua poligon yang sudah tertutup
    polygons.forEach((poly, polyIdx) => {
      if (poly.length < 3) return;
      const isDeleteHovered = editorMode === "delete" && hoveredDeleteIdx === polyIdx;

      ctx.beginPath();
      ctx.moveTo(poly[0].x * w, poly[0].y * h);
      for (let i = 1; i < poly.length; i++) {
        ctx.lineTo(poly[i].x * w, poly[i].y * h);
      }
      ctx.closePath();

      ctx.fillStyle = isDeleteHovered
        ? "rgba(239, 68, 68, 0.34)"
        : "rgba(245, 158, 11, 0.18)";
      ctx.fill();

      ctx.strokeStyle = isDeleteHovered
        ? "rgba(239, 68, 68, 1.0)"
        : editorMode === "edit"
        ? "rgba(59, 130, 246, 0.95)"
        : "rgba(245, 158, 11, 0.95)";
      ctx.lineWidth = isDeleteHovered ? 3.5 : 2.5;
      ctx.setLineDash([]);
      ctx.stroke();

      // Label nomor poligon di tengah (centroid)
      const cx = (poly.reduce((acc, p) => acc + p.x, 0) / poly.length) * w;
      const cy = (poly.reduce((acc, p) => acc + p.y, 0) / poly.length) * h;
      ctx.font = "600 11px sans-serif";
      ctx.fillStyle = isDeleteHovered ? "#fecaca" : "#fef3c7";
      ctx.textAlign = "center";
      ctx.fillText(
        isDeleteHovered ? `Klik Hapus ROI #${polyIdx + 1}` : `ROI #${polyIdx + 1}`,
        cx,
        cy
      );
      ctx.textAlign = "left";

      // Gambar handle titik simpul saat mode edit atau idle
      if (editorMode === "edit" || editorMode === "idle") {
        poly.forEach((pt, ptIdx) => {
          const px = pt.x * w;
          const py = pt.y * h;
          const isActiveDrag =
            draggingVertex?.polyIdx === polyIdx && draggingVertex?.ptIdx === ptIdx;

          ctx.beginPath();
          ctx.arc(
            px,
            py,
            editorMode === "edit" ? (isActiveDrag ? 9 : 7) : 5,
            0,
            Math.PI * 2
          );
          ctx.fillStyle =
            editorMode === "edit"
              ? isActiveDrag
                ? "#2563eb"
                : "#3b82f6"
              : "#f59e0b";
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = "#ffffff";
          ctx.stroke();

          if (editorMode === "edit") {
            ctx.font = "600 10px sans-serif";
            ctx.fillStyle = "#ffffff";
            ctx.fillText(`T${ptIdx + 1}`, px + 9, py - 6);
          }
        });
      }
    });

    // B. Render poligon draft yang sedang digambar
    if (editorMode === "draw" && draftPoints.length > 0) {
      ctx.beginPath();
      ctx.moveTo(draftPoints[0].x * w, draftPoints[0].y * h);
      for (let i = 1; i < draftPoints.length; i++) {
        ctx.lineTo(draftPoints[i].x * w, draftPoints[i].y * h);
      }
      ctx.strokeStyle = "rgba(59, 130, 246, 0.95)";
      ctx.lineWidth = 2.5;
      ctx.setLineDash([]);
      ctx.stroke();

      if (mousePos) {
        const last = draftPoints[draftPoints.length - 1];
        ctx.beginPath();
        ctx.moveTo(last.x * w, last.y * h);
        ctx.lineTo(mousePos.x * w, mousePos.y * h);
        ctx.strokeStyle = "rgba(239, 68, 68, 0.9)";
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      draftPoints.forEach((pt, idx) => {
        const px = pt.x * w;
        const py = pt.y * h;
        const isFirst = idx === 0;
        ctx.beginPath();
        ctx.arc(px, py, isFirst ? 8 : 6, 0, Math.PI * 2);
        ctx.fillStyle = isFirst ? "#2563eb" : "#f59e0b";
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#ffffff";
        ctx.stroke();

        ctx.font = "600 11px sans-serif";
        ctx.fillStyle = "#ffffff";
        ctx.fillText(isFirst ? "T1 (Awal)" : `T${idx + 1}`, px + 10, py - 6);
      });

      // Magnetic snap ke Titik 1 untuk menutup poligon
      if (draftPoints.length >= 3 && mousePos) {
        const startPt = draftPoints[0];
        const dist = Math.hypot(startPt.x - mousePos.x, startPt.y - mousePos.y);
        if (dist < 0.04) {
          ctx.beginPath();
          ctx.arc(startPt.x * w, startPt.y * h, 14, 0, Math.PI * 2);
          ctx.strokeStyle = "rgba(16, 185, 129, 0.95)";
          ctx.lineWidth = 3;
          ctx.setLineDash([4, 3]);
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.font = "600 11px sans-serif";
          ctx.fillStyle = "#10b981";
          ctx.fillText("Klik untuk Tutup Poligon", startPt.x * w + 16, startPt.y * h + 4);
        }
      }
    }
  }, [polygons, draftPoints, editorMode, mousePos, draggingVertex, hoveredDeleteIdx]);

  useEffect(() => {
    drawCanvas();
  }, [drawCanvas]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        canvas.width = Math.round(entry.contentRect.width);
        canvas.height = Math.round(entry.contentRect.height);
        drawCanvas();
      }
    });
    resizeObserver.observe(canvas);
    return () => resizeObserver.disconnect();
  }, [drawCanvas]);

  // 4. Handler Pointer Down / Click / Move / Up pada Kanvas
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = getNormalizedCoords(e);
    if (!pt) return;

    if (editorMode === "draw") {
      if (draftPoints.length >= 3) {
        const startPt = draftPoints[0];
        const dist = Math.hypot(startPt.x - pt.x, startPt.y - pt.y);
        if (dist < 0.04) {
          setPolygons((prev) => [...prev, draftPoints]);
          setDraftPoints([]);
          setEditorMode("idle");
          setMousePos(null);
          toast.success(`Poligon ROI #${polygons.length + 1} berhasil ditambahkan! Klik Simpan Perubahan untuk mengaktifkan.`);
          return;
        }
      }
      setDraftPoints((prev) => [...prev, pt]);
      return;
    }

    if (editorMode === "edit") {
      // Cari titik simpul terdekat dalam radius 0.035
      let bestDist = 0.035;
      let hit: { polyIdx: number; ptIdx: number } | null = null;
      polygons.forEach((poly, polyIdx) => {
        poly.forEach((v, ptIdx) => {
          const d = Math.hypot(v.x - pt.x, v.y - pt.y);
          if (d < bestDist) {
            bestDist = d;
            hit = { polyIdx, ptIdx };
          }
        });
      });

      if (hit) {
        setDraggingVertex(hit);
        (e.target as HTMLCanvasElement).setPointerCapture(e.pointerId);
      }
      return;
    }

    if (editorMode === "delete") {
      // Cari poligon yang diklik (dari urutan paling atas)
      for (let idx = polygons.length - 1; idx >= 0; idx--) {
        if (isPointInPolygon(pt, polygons[idx])) {
          setDeleteConfirmIdx(idx);
          return;
        }
      }
      toast.info("Klik tepat di dalam area poligon yang ingin dihapus.");
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = getNormalizedCoords(e);
    if (!pt) return;

    if (editorMode === "draw") {
      setMousePos(pt);
      return;
    }

    if (editorMode === "edit" && draggingVertex) {
      setPolygons((prev) =>
        prev.map((poly, pIdx) =>
          pIdx !== draggingVertex.polyIdx
            ? poly
            : poly.map((v, vIdx) => (vIdx === draggingVertex.ptIdx ? pt : v))
        )
      );
      return;
    }

    if (editorMode === "delete") {
      let found: number | null = null;
      for (let idx = polygons.length - 1; idx >= 0; idx--) {
        if (isPointInPolygon(pt, polygons[idx])) {
          found = idx;
          break;
        }
      }
      setHoveredDeleteIdx(found);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (draggingVertex) {
      setDraggingVertex(null);
      try {
        (e.target as HTMLCanvasElement).releasePointerCapture(e.pointerId);
      } catch {}
    }
  };

  const handlePointerLeave = () => {
    setMousePos(null);
    setHoveredDeleteIdx(null);
  };

  // 5. Tombol Aksi Toolbar atas Video (Tambah Poligon, Edit Titik, Hapus Poligon)
  const handleToggleAddPolygon = () => {
    if (editorMode === "draw") {
      setDraftPoints([]);
      setEditorMode("idle");
      setMousePos(null);
      return;
    }
    setDraftPoints([]);
    setEditorMode("draw");
    setDeleteConfirmIdx(null);
    toast.info("Klik pada layar video untuk menentukan titik-titik poligon baru.");
  };

  const handleToggleEditPoints = () => {
    if (polygons.length === 0) {
      toast.info("Belum ada poligon ROI. Klik 'Tambah Poligon' terlebih dahulu.");
      return;
    }
    if (editorMode === "edit") {
      setEditorMode("idle");
      return;
    }
    setDraftPoints([]);
    setEditorMode("edit");
    setDeleteConfirmIdx(null);
    toast.info("Mode Edit Titik: Seret titik simpul biru pada poligon untuk menggesernya.");
  };

  const handleToggleDeleteMode = () => {
    if (polygons.length === 0) {
      toast.info("Tidak ada poligon ROI yang dapat dihapus.");
      return;
    }
    if (editorMode === "delete") {
      setEditorMode("idle");
      setHoveredDeleteIdx(null);
      return;
    }
    setDraftPoints([]);
    setEditorMode("delete");
    setDeleteConfirmIdx(null);
    toast.info("Mode Hapus: Klik area poligon pada video yang ingin dihapus.");
  };

  const handleCloseDraftPolygon = () => {
    if (draftPoints.length < 3) {
      toast.error("Poligon membutuhkan minimal 3 titik sudut.");
      return;
    }
    setPolygons((prev) => [...prev, draftPoints]);
    setDraftPoints([]);
    setEditorMode("idle");
    setMousePos(null);
    toast.success(`Poligon ROI #${polygons.length + 1} ditutup! Klik Simpan Perubahan untuk menerapkan.`);
  };

  const handleConfirmDeletePolygon = () => {
    if (deleteConfirmIdx === null) return;
    const removedNum = deleteConfirmIdx + 1;
    setPolygons((prev) => prev.filter((_, idx) => idx !== deleteConfirmIdx));
    setDeleteConfirmIdx(null);
    setHoveredDeleteIdx(null);
    setEditorMode("idle");
    toast.success(`Poligon ROI #${removedNum} dihapus dari kanvas. Klik Simpan Perubahan untuk menyimpan.`);
  };

  // 6. Simpan Perubahan Poligon ROI ke Backend (Hanya aktif jika ada perubahan)
  const handleSavePolygons = async () => {
    if (draftPoints.length > 0) {
      toast.error("Selesaikan atau batalkan poligon yang sedang digambar terlebih dahulu.");
      return;
    }

    setIsSavingRoi(true);
    try {
      // Backward compatible: 1 polygon -> [[x, y], ...], >1 polygons -> [[[x, y], ...], ...]
      let formattedRoi: any = [];
      if (polygons.length === 1) {
        formattedRoi = polygons[0].map((p) => [
          Number(p.x.toFixed(4)),
          Number(p.y.toFixed(4)),
        ]);
      } else if (polygons.length > 1) {
        formattedRoi = polygons.map((poly) =>
          poly.map((p) => [Number(p.x.toFixed(4)), Number(p.y.toFixed(4))])
        );
      }

      const res = await fetch(`${apiUrl}/api/cameras/${selectedCamera}/config`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roi_polygon: formattedRoi,
          threshold_seconds: savedThreshold,
          is_configured: polygons.length > 0,
        }),
      });

      if (res.ok) {
        setSavedPolygons(polygons);
        setEditorMode("idle");
        setStreamKey(Date.now());
        if (polygons.length > 0) {
          toast.success(
            `${polygons.length} zona ROI untuk ${currentCamera.dbName} berhasil disimpan dan aktif secara realtime!`
          );
        } else {
          toast.info(`Seluruh zona ROI untuk ${currentCamera.dbName} telah dinonaktifkan.`);
        }
      } else {
        toast.error("Gagal menyimpan perubahan zona ROI ke backend.");
      }
    } catch (err) {
      console.error("Gagal menyimpan ROI:", err);
      toast.error("Terjadi kesalahan koneksi ke backend.");
    } finally {
      setIsSavingRoi(false);
    }
  };

  // 7. Simpan / Batal Pengaturan Threshold Input
  const handleSaveThreshold = async () => {
    if (!isThresholdValid) {
      toast.error("Masukkan angka threshold bulat antara 10 hingga 600 detik.");
      return;
    }

    setIsSavingThreshold(true);
    try {
      const res = await fetch(`${apiUrl}/api/cameras/${selectedCamera}/config`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          threshold_seconds: parsedThreshold,
        }),
      });

      if (res.ok) {
        setSavedThreshold(parsedThreshold);
        setThresholdInput(String(parsedThreshold));
        toast.success(
          `Batas toleransi ngetem ${currentCamera.dbName} diperbarui menjadi ${parsedThreshold} detik.`
        );
      } else {
        toast.error("Gagal menyimpan perubahan threshold ke backend.");
      }
    } catch (err) {
      console.error("Gagal menyimpan threshold:", err);
      toast.error("Terjadi kesalahan koneksi ke backend.");
    } finally {
      setIsSavingThreshold(false);
    }
  };

  const handleCancelThreshold = () => {
    setThresholdInput(String(savedThreshold));
  };

  const totalVertices = polygons.reduce((acc, p) => acc + p.length, 0);

  return (
    <div className="flex h-screen w-full bg-[#f4f7fc] text-slate-800 font-sans overflow-hidden">
      <Sidebar />

      <div className="flex-1 flex flex-col h-screen overflow-y-auto">
        <main className="p-4 sm:p-6 lg:p-8 pb-24 md:pb-8 space-y-6 max-w-7xl w-full mx-auto">
          {/* BARIS HEADER: JUDUL + SUBJUDUL DI KIRI, PROFILE MENGAMBANG DI KANAN ATAS */}
          <div className="flex items-start justify-between gap-4 pr-14 sm:pr-72">
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="text-2xl font-semibold text-slate-900 tracking-tight leading-tight">
                  Zona &amp; Durasi Pemantauan
                </h1>
              </div>
              <p className="text-xs text-slate-500 mt-1 max-w-2xl">
                Atur batas zona Region of Interest (ROI) dan batas toleransi waktu ngetem.
              </p>
            </div>
            <UserProfileMenu />
          </div>

          {/* TAB PEMILIH KAMERA CCTV (DISAMAKAN DENGAN PANTAU CCTV: AKTIF BIRU) */}
          <div className="flex items-center justify-start overflow-x-auto pb-1">
            <RubberSegment
              variant="blue"
              options={CAMERAS.map((cam) => ({
                value: cam.code,
                label: cam.label,
              }))}
              value={selectedCamera}
              onChange={(code) => setSelectedCamera(code)}
              size="md"
            />
          </div>

          {/* WORKSPACE AREA: KIRI (8/12 KANVAS VIDEO) | KANAN (4/12 THRESHOLD & PANDUAN) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* KOLOM KIRI (8/12): LOKASI + 3 TOMBOL AKSI + STREAM CANVAS + SIMPAN PERUBAHAN */}
            <div className="lg:col-span-8 flex flex-col gap-3">
              <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-4 flex flex-col gap-3">
                {/* BARIS ATAS STREAM: NAMA LOKASI DI KIRI, 3 TOMBOL (TAMBAH, EDIT, HAPUS) DI KANAN */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2 text-xs flex-wrap">
                    <span className="font-semibold text-slate-800 flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-blue-600" />
                      {currentCamera.dbName}
                    </span>
                  </div>

                  {/* 3 TOMBOL AKSI POLIGON DI ATAS STREAM */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleToggleAddPolygon}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
                        editorMode === "draw"
                          ? "bg-blue-600 text-white shadow-xs"
                          : "bg-blue-50 text-blue-700 border border-blue-200 hover:bg-blue-100"
                      }`}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{editorMode === "draw" ? "Batal" : "Tambah Poligon"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleToggleEditPoints}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
                        editorMode === "edit"
                          ? "bg-yellow-500 text-white shadow-xs"
                          : "bg-yellow-50 text-yellow-700 border border-yellow-300 hover:bg-yellow-100"
                      }`}
                    >
                      <Move className="w-3.5 h-3.5" />
                      <span>{editorMode === "edit" ? "Selesai Edit" : "Edit Titik"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleToggleDeleteMode}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
                        editorMode === "delete"
                          ? "bg-red-600 text-white shadow-xs"
                          : "bg-red-50/70 text-red-600 border border-red-200 hover:bg-red-100"
                      }`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{editorMode === "delete" ? "Batal Hapus" : "Hapus Poligon"}</span>
                    </button>
                  </div>
                </div>

                {/* AREA KANVAS GAMBAR (RASIO ASLI KAMERA AGAR KOORDINAT PRESISI 1:1 TANPA CROP) */}
                <div className="w-full flex justify-center bg-slate-950 rounded-xl overflow-hidden border border-slate-200 shadow-inner">
                  <div
                    className="relative w-full max-h-[540px] select-none"
                    style={{
                      aspectRatio: `${camResolution.w} / ${camResolution.h}`,
                    }}
                  >
                    {!streamError ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        key={streamKey}
                        src={streamKey > 0 ? `${apiUrl}/api/stream/${selectedCamera}?t=${streamKey}` : `${apiUrl}/api/stream/${selectedCamera}`}
                        alt="CCTV Stream Live"
                        className="absolute inset-0 w-full h-full object-fill pointer-events-none"
                        onError={() => setStreamError(true)}
                      />
                    ) : (
                      <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-500 text-xs">
                        <Video className="w-8 h-8 text-slate-600 mb-2" />
                        <span>Stream Offline atau Fallback Video</span>
                      </div>
                    )}

                    {/* Layer Interaktif Canvas */}
                    <canvas
                      ref={canvasRef}
                      onPointerDown={handlePointerDown}
                      onPointerMove={handlePointerMove}
                      onPointerUp={handlePointerUp}
                      onPointerLeave={handlePointerLeave}
                      className={`absolute inset-0 w-full h-full z-10 touch-none ${
                        editorMode === "draw"
                          ? "cursor-crosshair"
                          : editorMode === "edit"
                          ? draggingVertex
                            ? "cursor-grabbing"
                            : "cursor-grab"
                          : editorMode === "delete"
                          ? "cursor-pointer"
                          : "cursor-default"
                      }`}
                    />

                    {/* HUD Status Mode di Pojok Kiri Atas Video */}
                    <div className="absolute top-3 left-3 z-20 pointer-events-none">
                      <span className="bg-slate-950/80 backdrop-blur-xs text-white text-[10px] font-semibold px-2.5 py-1 rounded-md border border-slate-700/80 shadow-xs flex items-center gap-1.5">
                        <span
                          className={`w-2 h-2 rounded-full ${
                            editorMode === "draw"
                              ? "bg-blue-400 animate-pulse"
                              : editorMode === "edit"
                              ? "bg-amber-400 animate-pulse"
                              : editorMode === "delete"
                              ? "bg-red-500 animate-pulse"
                              : polygons.length > 0
                              ? "bg-emerald-400"
                              : "bg-amber-400"
                          }`}
                        />
                        {editorMode === "draw"
                          ? "Mode Gambar: Klik titik baru • Klik kembali ke T1 untuk menutup"
                          : editorMode === "edit"
                          ? "Mode Edit Titik: Seret titik simpul biru untuk menggeser posisi"
                          : editorMode === "delete"
                          ? "Mode Hapus: Klik area poligon yang ingin dihapus"
                          : hasPolygonChanges
                          ? "Ada perubahan zona belum disimpan"
                          : polygons.length > 0
                          ? "Zona ROI sinkron dengan model deteksi"
                          : "Klik 'Tambah Poligon' di atas untuk membuat zona ROI"}
                      </span>
                    </div>
                  </div>
                </div>

                {/* BARIS BAWAH STREAM: KONTROL GAMBAR (KIRI) & SIMPAN PERUBAHAN (KANAN, HANYA JIKA BERUBAH) */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100 min-h-[36px]">
                  <div className="flex flex-wrap items-center gap-2">
                    {editorMode === "draw" && draftPoints.length >= 3 && (
                      <button
                        type="button"
                        onClick={handleCloseDraftPolygon}
                        className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-2xs transition-colors flex items-center gap-1.5 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Tutup Poligon ({draftPoints.length} Titik)</span>
                      </button>
                    )}

                    {editorMode === "draw" && draftPoints.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setDraftPoints((prev) => prev.slice(0, -1))}
                        className="px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer"
                      >
                        <Undo2 className="w-3.5 h-3.5" />
                        <span>Batal Titik Terakhir</span>
                      </button>
                    )}

                    {editorMode !== "draw" && (
                      <span className="text-[11px] font-medium text-slate-500">
                        {polygons.length > 0
                          ? `${polygons.length} poligon aktif (${totalVertices} node)`
                          : "Belum ada poligon ROI terdaftar pada kamera ini"}
                      </span>
                    )}
                  </div>

                  {hasPolygonChanges && (
                    <div className="flex items-center gap-2 ml-auto">
                      <button
                        type="button"
                        disabled={isSavingRoi}
                        onClick={() => {
                          setPolygons(savedPolygons);
                          setDraftPoints([]);
                          setEditorMode("idle");
                        }}
                        className="px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600 text-xs font-semibold transition-colors cursor-pointer"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        disabled={isSavingRoi || draftPoints.length > 0}
                        onClick={handleSavePolygons}
                        className="px-4 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold shadow-xs transition-colors flex items-center gap-1.5 cursor-pointer"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>{isSavingRoi ? "Menyimpan..." : "Simpan Perubahan"}</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* KOLOM KANAN (4/12): THRESHOLD INPUT DINAMIS & PANDUAN RINGKAS */}
            <div className="lg:col-span-4 flex flex-col gap-4">
              {/* Card 1: Pengaturan Ambang Batas Waktu (Kolom Input) */}
              <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-5 space-y-4">
                <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
                  <Clock className="w-4 h-4 text-blue-600" />
                  <h2 className="text-xs font-semibold tracking-wider text-slate-900">
                    Ambang Batas Waktu Ngetem
                  </h2>
                </div>

                <div className="space-y-3">
                  <label
                    htmlFor="threshold-input"
                    className="text-xs font-medium text-slate-600 block"
                  >
                    Toleransi Maksimal
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="threshold-input"
                      type="number"
                      min={10}
                      max={600}
                      value={thresholdInput}
                      onChange={(e) => setThresholdInput(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <span className="text-xs font-semibold text-slate-500 shrink-0">
                      Detik
                    </span>
                  </div>

                  {hasThresholdChanges && (
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={isSavingThreshold || !isThresholdValid}
                        onClick={handleSaveThreshold}
                        className="flex-1 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>{isSavingThreshold ? "Menyimpan..." : "Simpan"}</span>
                      </button>
                      <button
                        type="button"
                        disabled={isSavingThreshold}
                        onClick={handleCancelThreshold}
                        className="px-4 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600 text-xs font-semibold transition-colors cursor-pointer"
                      >
                        Batal
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Card 2: Panduan Mengelola Zona ROI (Bersih tanpa tombol redundan) */}
              <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <Info className="w-4 h-4 text-amber-500" />
                  <h3 className="text-xs font-semibold text-slate-900">
                    Panduan Zona ROI
                  </h3>
                </div>

                <ul className="text-xs text-slate-600 space-y-2 leading-relaxed">
                  <li className="flex items-start gap-2">
                    <span className="font-semibold text-blue-600">1.</span>
                    <span>
                      <strong>Tambah Poligon:</strong> Klik titik sudut area rawan ngetem hingga kembali ke Titik 1. Anda dapat menambahkan lebih dari 1 poligon per kamera.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="font-semibold text-blue-600">2.</span>
                    <span>
                      <strong>Edit Titik:</strong> Aktifkan mode ini lalu seret titik simpul biru untuk menggeser sudut poligon tanpa menggambar ulang.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="font-semibold text-blue-600">3.</span>
                    <span>
                      <strong>Hapus Poligon:</strong> Pilih mode hapus, lalu klik area poligon yang ingin dihapus dan konfirmasi pada pop-up.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="font-semibold text-blue-600">4.</span>
                    <span>
                      <strong>Simpan Perubahan:</strong> Tombol simpan muncul di kanan bawah stream setelah ada perubahan dan langsung menyinkronkan model deteksi.
                    </span>
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </main>
      </div>

      {/* MODAL VALIDASI HAPUS POLIGON */}
      {deleteConfirmIdx !== null && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setDeleteConfirmIdx(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-sm w-full border border-slate-200 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5 text-red-600">
                <Trash2 className="w-5 h-5" />
                <h3 className="font-semibold text-slate-900 text-base">
                  Hapus Poligon ROI #{deleteConfirmIdx + 1}?
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDeleteConfirmIdx(null)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                Poligon ROI #{deleteConfirmIdx + 1} pada <strong>{currentCamera.dbName}</strong> akan dihapus dari kanvas. Jangan lupa klik <strong>Simpan Perubahan</strong> setelahnya agar model AI berhenti memantau area tersebut.
              </p>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setDeleteConfirmIdx(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDeletePolygon}
                  className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-xs font-semibold text-white shadow-xs cursor-pointer"
                >
                  Ya, Hapus Poligon
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
