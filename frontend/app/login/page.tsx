"use client";

import React, { useState, useEffect } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Loader2, HelpCircle } from "lucide-react";
import { toast } from "sonner";
import { supabase, normalizeLoginIdentifier } from "@/lib/supabase";

export default function LoginPage() {
  const router = useRouter();

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [logoError, setLogoError] = useState(false);
  const [showContactModal, setShowContactModal] = useState(false);

  // Muat kembali nama pengguna yang tersimpan jika fitur "Ingat saya" diaktifkan sebelumnya
  useEffect(() => {
    const remembered = localStorage.getItem("siloter_remembered_user");
    if (remembered) {
      setIdentifier(remembered);
      setRememberMe(true);
    }
  }, []);

  const persistAuthSession = (authUser: Record<string, unknown>, rawIdentifier: string) => {
    if (rememberMe) {
      localStorage.setItem("siloter_remembered_user", rawIdentifier.trim());
      localStorage.setItem("siloter_auth_user", JSON.stringify(authUser));
      sessionStorage.removeItem("siloter_auth_user");
    } else {
      localStorage.removeItem("siloter_remembered_user");
      localStorage.removeItem("siloter_auth_user");
      sessionStorage.setItem("siloter_auth_user", JSON.stringify(authUser));
    }
  };

  const buildInitials = (fullName: string) =>
    fullName
      .trim()
      .split(/\s+/)
      .map((w) => w[0] || "")
      .join("")
      .slice(0, 2)
      .toUpperCase() || "AD";

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!identifier.trim()) {
      toast.error("Silakan masukkan nama pengguna atau email.");
      return;
    }
    if (!password) {
      toast.error("Silakan masukkan kata sandi.");
      return;
    }

    setIsLoading(true);
    const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
    let emailToAuth = normalizeLoginIdentifier(identifier);
    let backendAccountExists: boolean | null = null;
    let isOfflineBackend = false;

    // 1. Cek eksistensi akun via backend agar pesan error bisa spesifik (username vs password)
    try {
      const resolveRes = await fetch(`${apiUrl}/api/auth/resolve-identifier`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: identifier.trim() }),
      });
      if (resolveRes.ok) {
        const resolved = await resolveRes.json();
        backendAccountExists = Boolean(resolved.exists);
        isOfflineBackend = Boolean(resolved.offline_mode);

        if (!resolved.exists) {
          toast.error("Nama pengguna atau email tidak terdaftar.");
          setIsLoading(false);
          return;
        }
        if (resolved.email) {
          emailToAuth = resolved.email;
        }
      }
    } catch {
      // Jika backend FastAPI belum menyala, lanjutkan langsung ke Supabase Auth
      backendAccountExists = null;
    }

    try {
      // 2. Autentikasi ke Supabase Auth
      const { data, error } = await supabase.auth.signInWithPassword({
        email: emailToAuth,
        password: password,
      });

      if (error) {
        // Fallback demo login jika Supabase Auth belum aktif / offline
        const cleanUser = identifier.trim().toLowerCase();
        if (
          isOfflineBackend &&
          ((cleanUser === "admin" && password === "Password123!") ||
            (cleanUser === "operator" && password === "Password123!"))
        ) {
          const isAdmin = cleanUser === "admin";
          const authUser = {
            name: isAdmin ? "Administrator Dishub Kota Bogor" : "Petugas Operator TMC Dishub",
            role: isAdmin ? "Admin Command Center • Dishub" : "Operator TMC • Dishub",
            initials: isAdmin ? "AD" : "PO",
            email: `${cleanUser}@siloter.bogor.go.id`,
          };
          persistAuthSession(authUser, identifier);

          toast.success(`Selamat datang, ${isAdmin ? "Administrator" : "Operator"} (Mode Siap-Pakai)`);
          setTimeout(() => {
            router.push("/dashboard");
          }, 600);
          return;
        }

        console.warn("Supabase Auth error:", error.message);
        if (backendAccountExists === true) {
          toast.error("Kata sandi yang Anda masukkan salah.");
        } else {
          toast.error("Nama pengguna atau kata sandi tidak sesuai.");
        }
        setIsLoading(false);
        return;
      }

      if (data?.user) {
        const email = data.user.email || emailToAuth;
        const meta = data.user.user_metadata || {};

        // Ambil profil & role aktual dari tabel users_profile di Supabase
        let dbFullName = meta.full_name || "";
        let dbRole = meta.role || "";
        let dbPreferredCam = "empang";

        try {
          const { data: prof } = await supabase
            .from("users_profile")
            .select("full_name, role, preferred_camera")
            .eq("id", data.user.id)
            .maybeSingle();

          if (prof) {
            dbFullName = prof.full_name || dbFullName;
            dbRole = prof.role || dbRole;
            dbPreferredCam = prof.preferred_camera || dbPreferredCam;
          }
        } catch {
          // Gunakan metadata user jika query users_profile terkendala RLS
        }

        const isAdmin = dbRole === "admin" || (!dbRole && email.includes("admin"));
        const resolvedName =
          dbFullName ||
          (isAdmin ? "Administrator Dishub Kota Bogor" : "Petugas Operator TMC Dishub");
        const resolvedRoleLabel =
          meta.role_label ||
          (isAdmin ? "Admin Command Center • Dishub" : "Operator TMC • Dishub");

        const authUser = {
          id: data.user.id,
          name: resolvedName,
          role: resolvedRoleLabel,
          initials: buildInitials(resolvedName),
          email: email,
          preferredCamera: dbPreferredCam,
        };
        persistAuthSession(authUser, identifier);
        localStorage.setItem("siloter_selected_camera", dbPreferredCam);

        toast.success("Berhasil masuk. Mengalihkan ke Command Center...");
        setTimeout(() => {
          router.push("/dashboard");
        }, 600);
      }
    } catch (err: any) {
      console.error("Login unexpected error:", err);
      // Fallback demo credentials
      const cleanUser = identifier.trim().toLowerCase();
      if (
        (cleanUser === "admin" && password === "Password123!") ||
        (cleanUser === "operator" && password === "Password123!")
      ) {
        const isAdmin = cleanUser === "admin";
        const authUser = {
          name: isAdmin ? "Administrator Dishub Kota Bogor" : "Petugas Operator TMC Dishub",
          role: isAdmin ? "Admin Command Center • Dishub" : "Operator TMC • Dishub",
          initials: isAdmin ? "AD" : "PO",
          email: `${cleanUser}@siloter.bogor.go.id`,
        };
        persistAuthSession(authUser, identifier);
        toast.success(`Selamat datang, ${cleanUser.toUpperCase()}`);
        setTimeout(() => {
          router.push("/dashboard");
        }, 600);
        return;
      }
      toast.error("Terjadi kendala saat menghubungkan ke server.");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full flex flex-col md:flex-row bg-white">
      {/* =========================================================================
          PANEL KIRI: Branding & Visual Hero (Identik dengan Mockup Desain)
          ========================================================================= */}
      <div className="relative w-full md:w-1/2 min-h-[340px] md:min-h-screen bg-gradient-to-br from-[#f2f6fd] via-[#ecf2fc] to-[#e3edfb] p-8 md:p-14 lg:p-20 flex flex-col justify-between overflow-hidden select-none">
        {/* Watermark Logo di Latar Belakang menggunakan /logo.svg */}
        <div
          className="absolute -right-16 md:-right-24 -bottom-16 md:-bottom-24 w-[380px] md:w-[580px] lg:w-[680px] h-[380px] md:h-[580px] lg:h-[680px] pointer-events-none opacity-20 z-0"
          aria-hidden="true"
        >
          {!logoError ? (
            <div className="relative w-full h-full">
              <Image
                src="/logo.svg"
                alt=""
                fill
                className="object-contain object-bottom-right"
                priority
              />
            </div>
          ) : (
            <svg viewBox="0 0 400 400" fill="none" xmlns="http://www.w3.org/2000/svg" className="w-full h-full text-[#c7daf6]">
              <path
                d="M320 110C320 60 270 20 200 20C125 20 75 65 75 125C75 195 150 215 220 240C270 258 290 280 290 310C290 350 250 380 195 380C130 380 90 335 90 290H25C25 375 95 445 195 445C295 445 360 385 360 310C360 230 290 205 210 180C155 162 140 145 140 120C140 85 170 65 200 65C240 65 260 85 260 110H320Z"
                fill="currentColor"
              />
            </svg>
          )}
        </div>

        {/* Header Logo SILOTER */}
        <div className="relative z-10 flex items-center gap-3">
          {!logoError ? (
            <div className="relative w-10 h-10 flex items-center justify-center">
              <Image
                src="/logo.svg"
                alt="Logo SILOTER"
                width={40}
                height={40}
                className="object-contain"
                onError={() => setLogoError(true)}
                priority
              />
            </div>
          ) : (
            <div className="w-10 h-10 rounded-xl bg-blue-600 flex items-center justify-center text-white shadow-sm font-semibold text-xl">
              S
            </div>
          )}
          <span className="text-2xl font-semibold tracking-tight text-slate-900">
            SILOTER
          </span>
        </div>

        {/* Headline Utama */}
        <div className="relative z-10 my-10 md:my-0">
          <h1 className="text-3xl sm:text-4xl lg:text-[42px] font-semibold text-slate-800 tracking-tight leading-[1.25]">
            Pantau angkot.<br />
            Jaga kelancaran.
          </h1>
        </div>

        {/* Subtitle Footer Kiri */}
        <div className="relative z-10 text-slate-600 text-sm sm:text-base">
          <p className="font-normal">Sistem pemantauan angkot ngetem</p>
          <p className="font-semibold text-slate-900">Kota Bogor</p>
        </div>
      </div>

      {/* =========================================================================
          PANEL KANAN: Form Login (Minimalis, Presisi, Aksesibel)
          ========================================================================= */}
      <div className="w-full md:w-1/2 flex items-center justify-center p-6 sm:p-10 md:p-16 lg:p-24 bg-white">
        <div className="w-full max-w-[380px] flex flex-col">
          {/* Header Form */}
          <div className="mb-8">
            <h2 className="text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight">
              Masuk
            </h2>
            <p className="text-sm text-slate-500 mt-1.5 font-normal">
              Gunakan akun yang diberikan admin.
            </p>
          </div>

          {/* Form Masuk */}
          <form onSubmit={handleLogin} className="space-y-5">
            {/* Field: Nama Pengguna */}
            <div className="space-y-1.5">
              <label
                htmlFor="identifier"
                className="block text-sm font-medium text-slate-800"
              >
                Nama pengguna
              </label>
              <input
                id="identifier"
                type="text"
                autoComplete="username"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="Masukkan nama pengguna"
                disabled={isLoading}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-slate-900 placeholder:text-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600 transition-colors disabled:bg-slate-50 disabled:text-slate-500"
                required
              />
            </div>

            {/* Field: Kata Sandi */}
            <div className="space-y-1.5">
              <label
                htmlFor="password"
                className="block text-sm font-medium text-slate-800"
              >
                Kata sandi
              </label>
              <div className="relative">
                <input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Masukkan kata sandi"
                  disabled={isLoading}
                  className="w-full px-3.5 py-2.5 pr-10 rounded-lg border border-slate-300 text-slate-900 placeholder:text-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600 transition-colors disabled:bg-slate-50 disabled:text-slate-500"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 focus:outline-none"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            {/* Checkbox: Ingat Saya */}
            <div className="flex items-center">
              <label className="flex items-center gap-2 cursor-pointer select-none text-sm text-slate-600 hover:text-slate-900">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 transition-colors"
                />
                <span>Ingat saya</span>
              </label>
            </div>

            {/* Tombol Submit: Masuk */}
            <button
              type="submit"
              disabled={isLoading}
              className="w-full py-3 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white font-medium text-sm shadow-sm transition-all focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2 disabled:opacity-70 disabled:cursor-not-allowed flex items-center justify-center gap-2"
            >
              {isLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Memverifikasi...</span>
                </>
              ) : (
                <span>Masuk</span>
              )}
            </button>
          </form>

          {/* Footer Card */}
          <div className="mt-8 text-center text-sm text-slate-500">
            <span>Butuh akses? </span>
            <button
              type="button"
              onClick={() => setShowContactModal(true)}
              className="font-medium text-blue-600 hover:text-blue-700 hover:underline focus:outline-none"
            >
              Hubungi admin
            </button>
          </div>
        </div>
      </div>

      {/* Modal Kontak Bantuan Admin Dishub */}
      {showContactModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-sm w-full p-6 shadow-xl border border-slate-200">
            <div className="flex items-center gap-3 text-blue-600 mb-3">
              <div className="p-2 rounded-full bg-blue-50">
                <HelpCircle className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-semibold text-slate-900">Bantuan Akses Akun</h3>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed mb-4">
              Akun operator dan administrator diterbitkan secara resmi oleh Dishub Kota Bogor.
              Jika Anda memerlukan akses baru atau lupa kata sandi, hubungi administrator TMC:
            </p>
            <div className="bg-slate-50 rounded-lg p-3 text-xs text-slate-700 space-y-1 mb-5 border border-slate-100">
              <p><strong>Unit:</strong> Seksi Rekayasa & Manajemen Lalu Lintas</p>
              <p><strong>Email:</strong> admin@siloter.bogor.go.id</p>
              <p><strong>TMC Hotline:</strong> (0251) 832-1075</p>
            </div>
            <button
              type="button"
              onClick={() => setShowContactModal(false)}
              className="w-full py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium transition-colors"
            >
              Tutup
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

