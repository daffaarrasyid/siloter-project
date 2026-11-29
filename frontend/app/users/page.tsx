"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Sidebar } from "@/components/layout/sidebar";
import { UserProfileMenu } from "@/components/layout/user-profile-menu";
import {
  FileSpreadsheet,
  UserPlus,
  Search,
  Pencil,
  Clock,
  X,
  Shield,
  ShieldCheck,
  Eye,
  EyeOff,
} from "lucide-react";
import { toast } from "sonner";
import { GlideSelect } from "@/components/ui/glide-select";
import { TablePagination } from "@/components/ui/table-pagination";

interface Personnel {
  id: string;
  full_name: string;
  username: string;
  email: string;
  role: string;
  role_key: string;
  status: "Aktif" | "Non-aktif";
  is_online: boolean;
  last_active: string;
  avatar_bg?: string;
}

export default function UsersPage() {
  const router = useRouter();
  const [isAuthorized, setIsAuthorized] = useState<boolean>(false);

  // Daftar personel
  const [personnelList, setPersonnelList] = useState<Personnel[]>([]);

  // Filter & Paginasi
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedRole, setSelectedRole] = useState("Semua Peran");
  const [selectedStatus, setSelectedStatus] = useState("Semua Status");
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(10);

  // Modal state
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isHistoryModalOpen, setIsHistoryModalOpen] = useState(false);
  const [activeUser, setActiveUser] = useState<Personnel | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Form State Tambah / Edit (tanpa NIP, tanpa Penempatan)
  const [formData, setFormData] = useState({
    full_name: "",
    username: "",
    email: "",
    password: "",
    role: "Operator",
    status: "Aktif" as "Aktif" | "Non-aktif",
  });

  // Proteksi halaman: hanya dapat diakses oleh Administrator
  useEffect(() => {
    const checkAccess = () => {
      try {
        const saved =
          localStorage.getItem("siloter_auth_user") ||
          sessionStorage.getItem("siloter_auth_user");
        if (!saved) {
          toast.error("Silakan masuk terlebih dahulu.");
          router.replace("/login");
          return;
        }
        const u = JSON.parse(saved);
        const roleStr = String(u?.role || "").toLowerCase();
        const emailStr = String(u?.email || "").toLowerCase();
        const isAdmin = roleStr.includes("admin") || (!roleStr && emailStr.includes("admin"));
        if (!isAdmin) {
          toast.error("Akses ditolak: Halaman Pengguna hanya dapat diakses oleh Administrator.");
          router.replace("/dashboard");
          return;
        }
        setIsAuthorized(true);
      } catch {
        router.replace("/dashboard");
      }
    };
    checkAccess();
  }, [router]);

  // Fetch data pengguna dari backend API
  useEffect(() => {
    if (!isAuthorized) return;
    async function loadBackendData() {
      try {
        const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
        const resUsers = await fetch(`${apiUrl}/api/users?limit=100`);

        if (resUsers.ok) {
          const usersJson = await resUsers.json();
          if (Array.isArray(usersJson)) {
            setPersonnelList(
              usersJson.map((u: any, idx: number) => ({
                id: u.id,
                full_name: u.full_name,
                username:
                  u.username ||
                  (u.email && u.email.includes("@") ? u.email.split("@")[0] : u.nip || "-"),
                email: u.email,
                role: u.role_key === "admin" || String(u.role).toLowerCase().includes("admin")
                  ? "Administrator"
                  : "Operator",
                role_key: u.role_key || "operator",
                status: u.status || "Aktif",
                is_online: Boolean(u.is_online),
                last_active: u.last_active || "-",
                avatar_bg:
                  idx % 4 === 0
                    ? "bg-[#0f172a] text-white"
                    : idx % 4 === 1
                    ? "bg-[#2563eb] text-white"
                    : idx % 4 === 2
                    ? "bg-[#0d9488] text-white"
                    : "bg-[#64748b] text-white",
              }))
            );
          }
        }
      } catch (err) {
        console.warn("Backend users API not reached:", err);
      }
    }

    loadBackendData();
  }, [isAuthorized]);

  // Filter Logic
  const filteredPersonnel = personnelList.filter((p) => {
    const q = searchQuery.toLowerCase();
    const matchQuery =
      searchQuery === "" ||
      p.full_name.toLowerCase().includes(q) ||
      p.username.toLowerCase().includes(q) ||
      p.email.toLowerCase().includes(q);

    const matchRole =
      selectedRole === "Semua Peran" ||
      p.role.toLowerCase() === selectedRole.toLowerCase();

    const matchStatus =
      selectedStatus === "Semua Status" || p.status === selectedStatus;

    return matchQuery && matchRole && matchStatus;
  });

  const paginatedPersonnel = filteredPersonnel.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  );

  const getInitials = (name: string) =>
    name
      .split(" ")
      .map((n) => n[0])
      .join("")
      .substring(0, 2)
      .toUpperCase();

  const renderRoleBadge = (role: string) => {
    const isAdmin = role.toLowerCase().includes("admin");
    if (isAdmin) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
          <ShieldCheck className="w-3 h-3" />
          Administrator
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
        <Shield className="w-3 h-3" />
        Operator
      </span>
    );
  };

  // Export Excel (CSV)
  const handleExportData = () => {
    const headers = [
      "ID",
      "Nama Lengkap",
      "Username",
      "Email",
      "Peran",
      "Status",
      "Aktivitas Terakhir",
    ];
    const rows = filteredPersonnel.map((p) => [
      p.id,
      `"${p.full_name}"`,
      `"${p.username}"`,
      p.email,
      `"${p.role}"`,
      p.status,
      `"${p.last_active}"`,
    ]);

    const csvContent =
      "data:text/csv;charset=utf-8,\uFEFF" +
      [headers.join(","), ...rows.map((e) => e.join(","))].join("\n");

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute(
      "download",
      `Daftar_Pengguna_SILOTER_${new Date().toISOString().slice(0, 10)}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    toast.success("Data pengguna berhasil diekspor ke format Excel (CSV).");
  };

  const handleOpenAdd = () => {
    setFormData({
      full_name: "",
      username: "",
      email: "",
      password: "",
      role: "Operator",
      status: "Aktif",
    });
    setShowPassword(false);
    setIsAddModalOpen(true);
  };

  const handleSaveAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      !formData.full_name.trim() ||
      !formData.username.trim() ||
      !formData.email.trim() ||
      !formData.password
    ) {
      toast.error("Mohon lengkapi Nama, Username, Email, dan Kata Sandi.");
      return;
    }
    if (formData.password.length < 6) {
      toast.error("Kata sandi minimal 6 karakter.");
      return;
    }

    setIsSubmitting(true);
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
      const res = await fetch(`${apiUrl}/api/users`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: formData.full_name.trim(),
          username: formData.username.trim().toLowerCase(),
          email: formData.email.trim().toLowerCase(),
          password: formData.password,
          role: formData.role,
          status: "Aktif",
        }),
      });

      if (res.ok) {
        const created = await res.json();
        setPersonnelList((prev) => [
          {
            id: created.id,
            full_name: created.full_name,
            username: created.username || formData.username.trim().toLowerCase(),
            email: created.email,
            role: created.role_key === "admin" ? "Administrator" : "Operator",
            role_key: created.role_key || "operator",
            status: "Aktif",
            is_online: true,
            last_active: created.last_active || "Baru saja terdaftar",
            avatar_bg: "bg-blue-600 text-white",
          },
          ...prev,
        ]);
        setIsAddModalOpen(false);
        toast.success(`Akun ${formData.full_name} berhasil ditambahkan dan langsung aktif.`);
      } else {
        const errData = await res.json().catch(() => ({}));
        toast.error(errData?.detail || "Gagal menambahkan pengguna.");
      }
    } catch {
      toast.error("Terjadi kendala koneksi ke server backend.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOpenEdit = (user: Personnel) => {
    setActiveUser(user);
    setFormData({
      full_name: user.full_name,
      username: user.username,
      email: user.email,
      password: "",
      role: user.role,
      status: user.status,
    });
    setShowPassword(false);
    setIsEditModalOpen(true);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeUser) return;

    setIsSubmitting(true);
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
      const payload: Record<string, string> = {
        full_name: formData.full_name.trim(),
        username: formData.username.trim().toLowerCase(),
        email: formData.email.trim().toLowerCase(),
        role: formData.role,
        status: formData.status,
      };
      if (formData.password.trim().length >= 6) {
        payload.password = formData.password.trim();
      }

      const res = await fetch(`${apiUrl}/api/users/${activeUser.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        toast.error(errData?.detail || "Gagal memperbarui data pengguna.");
        setIsSubmitting(false);
        return;
      }
    } catch {
      // Tetap sinkronkan lokal jika offline
    } finally {
      setIsSubmitting(false);
    }

    setPersonnelList((prev) =>
      prev.map((item) =>
        item.id === activeUser.id
          ? {
              ...item,
              full_name: formData.full_name,
              username: formData.username.trim().toLowerCase(),
              email: formData.email.trim().toLowerCase(),
              role: formData.role,
              role_key: formData.role === "Administrator" ? "admin" : "operator",
              status: formData.status,
              is_online: formData.status === "Aktif",
              last_active: "Baru saja diperbarui",
            }
          : item
      )
    );

    setIsEditModalOpen(false);
    toast.success(`Data pengguna ${formData.full_name} berhasil diperbarui.`);
  };

  if (!isAuthorized) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-[#f4f7fc] text-slate-500 text-xs">
        Memeriksa hak akses Administrator...
      </div>
    );
  }

  return (
    <div className="flex h-screen w-full bg-[#f4f7fc] text-slate-800 font-sans overflow-hidden">
      <Sidebar />

      <main className="flex-1 flex flex-col min-w-0 overflow-y-auto">
        <div className="p-4 sm:p-6 lg:p-8 pb-24 md:pb-8 space-y-6 max-w-7xl w-full mx-auto">
          {/* BARIS HEADER: JUDUL + SUBJUDUL DI KIRI, PROFILE MENGAMBANG DI KANAN ATAS */}
          <div className="flex items-start justify-between gap-4 pr-14 sm:pr-72">
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="text-2xl font-semibold text-slate-900 tracking-tight leading-tight">
                  Manajemen Pengguna
                </h1>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                  Khusus Administrator
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1 max-w-2xl">
                Kelola akun akses Administrator dan Operator Dishub Kota Bogor untuk sistem pemantauan SILOTER.
              </p>
            </div>
            <UserProfileMenu />
          </div>

          {/* =====================================================================
              SATU CONTAINER PUTIH TERPADU: FILTER & AKSI (ATAS) + TABEL PENGGUNA (BAWAH)
              ===================================================================== */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
            {/* Baris Kontrol Atas: Kiri (Search + Filter), Kanan (Ekspor Hijau + Tambah Pengguna) */}
            <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
              {/* Sisi Kiri: Pencarian & Filter */}
              <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
                <div className="relative flex-1 min-w-[220px] max-w-sm">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Cari nama, username, atau email..."
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setCurrentPage(1);
                    }}
                    className="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
                  />
                </div>

                <GlideSelect
                  value={selectedRole}
                  onChange={(val) => {
                    setSelectedRole(val);
                    setCurrentPage(1);
                  }}
                  options={[
                    { value: "Semua Peran", label: "Semua Peran" },
                    { value: "Administrator", label: "Administrator", tag: "Admin" },
                    { value: "Operator", label: "Operator", tag: "Petugas" },
                  ]}
                  size="sm"
                />

                <GlideSelect
                  value={selectedStatus}
                  onChange={(val) => {
                    setSelectedStatus(val);
                    setCurrentPage(1);
                  }}
                  options={[
                    { value: "Semua Status", label: "Semua Status" },
                    { value: "Aktif", label: "Aktif" },
                    { value: "Non-aktif", label: "Non-aktif" },
                  ]}
                  size="sm"
                />
              </div>

              {/* Sisi Kanan: Ekspor Excel (Hijau) & Tambah Pengguna (Biru) */}
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleExportData}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  <span>Ekspor Excel</span>
                </button>

                <button
                  type="button"
                  onClick={handleOpenAdd}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>Tambah Pengguna</span>
                </button>
              </div>
            </div>

            {/* Tabel Pengguna (Tanpa kolom Penempatan, NIP diganti Username) */}
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold tracking-wider text-slate-500">
                    <th className="py-3.5 px-6">Nama &amp; Username</th>
                    <th className="py-3.5 px-6">Peran &amp; Hak Akses</th>
                    <th className="py-3.5 px-6">Status</th>
                    <th className="py-3.5 px-6">Aktivitas Terakhir</th>
                    <th className="py-3.5 px-6 text-right">Tindakan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {paginatedPersonnel.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="text-center py-12 text-slate-400">
                        Tidak ada pengguna yang sesuai dengan kriteria pencarian.
                      </td>
                    </tr>
                  ) : (
                    paginatedPersonnel.map((person) => (
                      <tr
                        key={person.id}
                        className="hover:bg-slate-50/80 transition-colors group"
                      >
                        <td className="py-4 px-6">
                          <div className="flex items-center gap-3">
                            <div
                              className={`w-9 h-9 rounded-full flex items-center justify-center font-semibold text-xs shrink-0 shadow-xs ${
                                person.avatar_bg || "bg-slate-800 text-white"
                              }`}
                            >
                              {getInitials(person.full_name)}
                            </div>
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-900 group-hover:text-blue-600 transition-colors">
                                {person.full_name}
                              </p>
                              <div className="flex items-center gap-1.5 text-[11px] text-slate-400 mt-0.5">
                                <span className="font-semibold text-slate-600">@{person.username}</span>
                                <span>&bull;</span>
                                <span className="text-slate-500 text-[10.5px]">
                                  {person.email}
                                </span>
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="py-4 px-6">
                          {renderRoleBadge(person.role)}
                        </td>

                        <td className="py-4 px-6">
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                            <span
                              className={`w-2 h-2 rounded-full ${
                                person.status === "Aktif"
                                  ? "bg-emerald-500 ring-2 ring-emerald-100"
                                  : "bg-slate-400"
                              }`}
                            />
                            <span
                              className={
                                person.status === "Aktif"
                                  ? "text-slate-700"
                                  : "text-slate-400"
                              }
                            >
                              {person.status}
                            </span>
                          </span>
                        </td>

                        <td className="py-4 px-6 text-slate-500 font-medium">
                          {person.last_active}
                        </td>

                        <td className="py-4 px-6 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleOpenEdit(person)}
                              title="Edit Pengguna"
                              className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setActiveUser(person);
                                setIsHistoryModalOpen(true);
                              }}
                              title="Riwayat Aktivitas"
                              className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                            >
                              <Clock className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <TablePagination
              totalItems={filteredPersonnel.length}
              currentPage={currentPage}
              pageSize={pageSize}
              onPageChange={(page) => setCurrentPage(page)}
              onPageSizeChange={(size) => setPageSize(size)}
              itemLabel="pengguna terdaftar"
            />
          </div>
        </div>
      </main>

      {/* =========================================================================
          MODAL: TAMBAH PENGGUNA (USERNAME + PASSWORD, TANPA STATUS & PENEMPATAN)
          ========================================================================= */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full border border-slate-200 shadow-xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="font-semibold text-slate-900 text-base">
                  Tambah Pengguna Baru
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Akun baru akan langsung aktif dan dapat mengakses semua titik CCTV.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveAdd} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nama Lengkap &amp; Gelar *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Misal: Agus Setiawan, S.T."
                  value={formData.full_name}
                  onChange={(e) =>
                    setFormData({ ...formData, full_name: e.target.value })
                  }
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Username *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="misal: agus.dishub"
                    value={formData.username}
                    onChange={(e) =>
                      setFormData({ ...formData, username: e.target.value.replace(/\s+/g, "").toLowerCase() })
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 font-semibold"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Email Kedinasan *
                  </label>
                  <input
                    type="email"
                    required
                    placeholder="nama@siloter.bogor.go.id"
                    value={formData.email}
                    onChange={(e) =>
                      setFormData({ ...formData, email: e.target.value })
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kata Sandi (Password) *
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? "text" : "password"}
                      required
                      minLength={6}
                      placeholder="Min. 6 karakter"
                      value={formData.password}
                      onChange={(e) =>
                        setFormData({ ...formData, password: e.target.value })
                      }
                      className="w-full px-3 py-2 pr-9 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((s) => !s)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Peran &amp; Hak Akses
                  </label>
                  <select
                    value={formData.role}
                    onChange={(e) =>
                      setFormData({ ...formData, role: e.target.value })
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 cursor-pointer"
                  >
                    <option value="Operator">Operator</option>
                    <option value="Administrator">Administrator</option>
                  </select>
                </div>
              </div>

              <div className="pt-4 border-t border-slate-100 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-5 py-2 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white shadow-xs transition-colors cursor-pointer"
                >
                  {isSubmitting ? "Menyimpan..." : "Simpan Pengguna"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL: EDIT PENGGUNA
          ========================================================================= */}
      {isEditModalOpen && activeUser && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full border border-slate-200 shadow-xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="font-semibold text-slate-900 text-base">
                  Ubah Data Pengguna
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  @{activeUser.username} &bull; {activeUser.full_name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsEditModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nama Lengkap &amp; Gelar
                </label>
                <input
                  type="text"
                  required
                  value={formData.full_name}
                  onChange={(e) =>
                    setFormData({ ...formData, full_name: e.target.value })
                  }
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Username
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.username}
                    onChange={(e) =>
                      setFormData({ ...formData, username: e.target.value.replace(/\s+/g, "").toLowerCase() })
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 font-semibold"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Email Kedinasan
                  </label>
                  <input
                    type="email"
                    required
                    value={formData.email}
                    onChange={(e) =>
                      setFormData({ ...formData, email: e.target.value })
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Peran &amp; Hak Akses
                  </label>
                  <select
                    value={formData.role}
                    onChange={(e) =>
                      setFormData({ ...formData, role: e.target.value })
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 cursor-pointer"
                  >
                    <option value="Operator">Operator</option>
                    <option value="Administrator">Administrator</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Status Akun
                  </label>
                  <select
                    value={formData.status}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        status: e.target.value as "Aktif" | "Non-aktif",
                      })
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 cursor-pointer"
                  >
                    <option value="Aktif">Aktif</option>
                    <option value="Non-aktif">Non-aktif</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Kata Sandi Baru (Opsional)
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? "text" : "password"}
                    minLength={6}
                    placeholder="Kosongkan jika tidak ingin mengubah kata sandi"
                    value={formData.password}
                    onChange={(e) =>
                      setFormData({ ...formData, password: e.target.value })
                    }
                    className="w-full px-3 py-2 pr-9 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="pt-4 border-t border-slate-100 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsEditModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-5 py-2 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white shadow-xs transition-colors cursor-pointer"
                >
                  {isSubmitting ? "Menyimpan..." : "Perbarui Data"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL: RIWAYAT AKTIVITAS
          ========================================================================= */}
      {isHistoryModalOpen && activeUser && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full border border-slate-200 shadow-xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="font-semibold text-slate-900 text-base">
                  Log Aktivitas Pengguna
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  {activeUser.full_name} ({activeUser.role})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsHistoryModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-3 text-xs">
              <div className="flex justify-between py-2 border-b border-slate-100">
                <span className="text-slate-500">Username</span>
                <span className="font-semibold text-slate-900">@{activeUser.username}</span>
              </div>
              <div className="flex justify-between py-2 border-b border-slate-100">
                <span className="text-slate-500">Status Sesi</span>
                <span className="font-semibold text-emerald-600">{activeUser.status}</span>
              </div>
              <div className="flex justify-between py-2">
                <span className="text-slate-500">Login Terakhir</span>
                <span className="font-semibold text-slate-800">{activeUser.last_active}</span>
              </div>
            </div>

            <div className="p-4 border-t border-slate-100 flex justify-end">
              <button
                type="button"
                onClick={() => setIsHistoryModalOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white transition-colors cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
