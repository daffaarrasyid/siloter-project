"use client";

import React, { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import {
  ChevronDown,
  LogOut,
  Edit3,
  X,
  UserCheck,
  AlertTriangle,
} from "lucide-react";
import { toast } from "sonner";

interface UserProfileMenuProps {
  userName?: string;
  userRole?: string;
  avatarInitials?: string;
}

export function UserProfileMenu({
  userName,
  userRole,
  avatarInitials,
}: UserProfileMenuProps) {
  const router = useRouter();
  const dropdownRef = useRef<HTMLDivElement>(null);

  const [profile, setProfile] = useState({
    name: userName || "Administrator Dishub Kota Bogor",
    role: userRole || "Admin Command Center • Dishub",
    initials: avatarInitials || "AD",
    preferredCamera: "empang",
    userId: "",
  });

  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [isEditProfileOpen, setIsEditProfileOpen] = useState(false);
  const [isLogoutModalOpen, setIsLogoutModalOpen] = useState(false);

  const [editName, setEditName] = useState("");
  const [editRole, setEditRole] = useState("");
  const [editCamera, setEditCamera] = useState("empang");
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  const buildInitials = (fullName: string) =>
    fullName
      .trim()
      .split(/\s+/)
      .map((w) => w[0] || "")
      .join("")
      .slice(0, 2)
      .toUpperCase() || "AD";

  useEffect(() => {
    const saved =
      localStorage.getItem("siloter_auth_user") ||
      sessionStorage.getItem("siloter_auth_user");
    if (saved) {
      try {
        const u = JSON.parse(saved);
        if (u.name) {
          setProfile({
            name: u.name,
            role: u.role || "Admin Command Center • Dishub",
            initials: u.initials || buildInitials(u.name),
            preferredCamera: u.preferredCamera || "empang",
            userId: u.id || "",
          });
          return;
        }
      } catch {}
    }

    async function checkSupabaseSession() {
      try {
        const { supabase } = await import("@/lib/supabase");
        const { data } = await supabase.auth.getUser();
        if (data?.user) {
          const email = data.user.email || "";
          const metaName = data.user.user_metadata?.full_name;
          const isAdmin = email.includes("admin") || !email.includes("operator");
          const fullName =
            metaName ||
            (isAdmin
              ? "Administrator Dishub Kota Bogor"
              : "Petugas Operator TMC Dishub");
          const roleTitle =
            data.user.user_metadata?.role_label ||
            (isAdmin
              ? "Admin Command Center • Dishub"
              : "Operator TMC • Dishub");
          setProfile({
            name: fullName,
            role: roleTitle,
            initials: buildInitials(fullName),
            preferredCamera: "empang",
            userId: data.user.id,
          });
        }
      } catch {}
    }

    checkSupabaseSession();
  }, [userName, userRole, avatarInitials]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsDropdownOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsDropdownOpen(false);
        setIsEditProfileOpen(false);
        setIsLogoutModalOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const handleOpenEditProfile = () => {
    setEditName(profile.name);
    setEditRole(profile.role);
    setEditCamera(profile.preferredCamera || "empang");
    setIsDropdownOpen(false);
    setIsEditProfileOpen(true);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = editName.trim();
    if (!cleanName) {
      toast.error("Nama lengkap tidak boleh kosong.");
      return;
    }

    setIsSavingProfile(true);
    const newInitials = buildInitials(cleanName);
    const updatedProfile = {
      ...profile,
      name: cleanName,
      role: editRole.trim() || profile.role,
      initials: newInitials,
      preferredCamera: editCamera,
    };

    try {
      const useLocal = Boolean(localStorage.getItem("siloter_auth_user"));
      const storage = useLocal ? localStorage : sessionStorage;
      const saved = storage.getItem("siloter_auth_user");
      const prevObj = saved ? JSON.parse(saved) : {};
      storage.setItem(
        "siloter_auth_user",
        JSON.stringify({
          ...prevObj,
          name: updatedProfile.name,
          role: updatedProfile.role,
          initials: updatedProfile.initials,
          preferredCamera: updatedProfile.preferredCamera,
        })
      );
      localStorage.setItem("siloter_selected_camera", updatedProfile.preferredCamera);

      const { supabase } = await import("@/lib/supabase");
      const { data } = await supabase.auth.getUser();
      if (data?.user) {
        await supabase.auth.updateUser({
          data: { full_name: updatedProfile.name, role_label: updatedProfile.role },
        });
        await supabase
          .from("users_profile")
          .update({
            full_name: updatedProfile.name,
            preferred_camera: updatedProfile.preferredCamera,
          })
          .eq("id", data.user.id);
      }
    } catch {
      // Local session updated gracefully
    } finally {
      setIsSavingProfile(false);
    }

    setProfile(updatedProfile);
    setIsEditProfileOpen(false);
    toast.success("Profil petugas berhasil diperbarui.");
  };

  const handleConfirmLogout = async () => {
    try {
      const { supabase } = await import("@/lib/supabase");
      await supabase.auth.signOut();
    } catch {}
    localStorage.removeItem("siloter_auth_user");
    sessionStorage.removeItem("siloter_auth_user");
    setIsLogoutModalOpen(false);
    toast.success("Berhasil keluar dari sesi Dishub.");
    router.push("/login");
  };

  return (
    <>
      <div
        className="fixed top-4 right-4 sm:top-6 sm:right-8 z-40 select-none font-sans print:hidden"
        ref={dropdownRef}
      >
        <button
          type="button"
          onClick={() => setIsDropdownOpen((prev) => !prev)}
          className="flex items-center gap-2.5 p-1.5 sm:pl-2 sm:pr-3.5 sm:py-1.5 rounded-full bg-gradient-to-r from-blue-600 via-blue-600 to-blue-700 text-white border border-blue-400/30 shadow-[0_8px_24px_-4px_rgba(37,99,235,0.45)] hover:shadow-[0_12px_28px_-4px_rgba(37,99,235,0.6)] hover:brightness-105 active:scale-[0.98] transition-all cursor-pointer"
        >
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-white text-blue-600 flex items-center justify-center font-semibold text-xs shadow-xs shrink-0">
            {profile.initials}
          </div>
          <div className="text-left hidden sm:block">
            <p className="text-xs font-semibold text-white leading-none">
              {profile.name}
            </p>
            <p className="text-[10.5px] text-blue-100/90 font-normal mt-1 leading-none">
              {profile.role}
            </p>
          </div>
          <ChevronDown
            className={`w-4 h-4 text-white/80 transition-transform duration-200 mr-1 sm:mr-0 ${
              isDropdownOpen ? "rotate-180 text-white" : ""
            }`}
          />
        </button>

        {/* Profile Dropdown Menu */}
        {isDropdownOpen && (
          <div className="absolute right-0 mt-2 w-52 bg-white rounded-2xl border border-slate-200 shadow-xl py-1.5 z-50 animate-in fade-in zoom-in-95 duration-150">
            <div className="px-3.5 py-2 border-b border-slate-100 sm:hidden">
              <p className="text-xs font-semibold text-slate-900 truncate">
                {profile.name}
              </p>
              <p className="text-[10px] text-slate-500 truncate mt-0.5">
                {profile.role}
              </p>
            </div>

            <button
              type="button"
              onClick={handleOpenEditProfile}
              className="w-full px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-blue-600 flex items-center gap-2.5 transition-colors cursor-pointer"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>Edit Profil</span>
            </button>

            <div className="my-1 border-t border-slate-100" />

            <button
              type="button"
              onClick={() => {
                setIsDropdownOpen(false);
                setIsLogoutModalOpen(true);
              }}
              className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-red-600 hover:bg-red-50 flex items-center gap-2.5 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Keluar (Logout)</span>
            </button>
          </div>
        )}
      </div>

      {/* POP-UP MODAL: EDIT PROFIL */}
      {isEditProfileOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 animate-in fade-in duration-150"
          onClick={() => setIsEditProfileOpen(false)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                  <UserCheck className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Edit Profil Petugas
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Perbarui identitas operator &amp; preferensi CCTV
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsEditProfileOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveProfile} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Nama Lengkap
                </label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder="Masukkan nama lengkap..."
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-blue-500/25 focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Jabatan / Peran
                </label>
                <input
                  type="text"
                  value={editRole}
                  onChange={(e) => setEditRole(e.target.value)}
                  placeholder="Contoh: Operator TMC • Dishub"
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-blue-500/25 focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  CCTV Default Saat Login
                </label>
                <select
                  value={editCamera}
                  onChange={(e) => setEditCamera(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-blue-500/25 focus:border-blue-500"
                >
                  <option value="empang">CCTV 01 • Jl. Djuanda - Empang</option>
                  <option value="surken">CCTV 02 • Jl. Djuanda - Suryakencana</option>
                  <option value="balaikota">CCTV 03 • Jl. Djuanda - Balaikota</option>
                </select>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setIsEditProfileOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSavingProfile}
                  className="px-5 py-2 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white shadow-xs disabled:opacity-60 cursor-pointer"
                >
                  {isSavingProfile ? "Menyimpan..." : "Simpan Perubahan"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* POP-UP MODAL: VALIDASI LOGOUT */}
      {isLogoutModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 animate-in fade-in duration-150"
          onClick={() => setIsLogoutModalOpen(false)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-sm p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-red-50 text-red-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Konfirmasi Keluar Sistem
                </h3>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  Apakah Anda yakin ingin mengakhiri sesi aktif dan keluar dari dashboard SILOTER Dishub Kota Bogor?
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 mt-6">
              <button
                type="button"
                onClick={() => setIsLogoutModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmLogout}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold shadow-xs cursor-pointer flex items-center gap-1.5"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Ya, Keluar</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
