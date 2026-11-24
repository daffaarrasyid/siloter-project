import React from "react";
import { Skeleton } from "@/components/ui/skeleton";

export default function DashboardLoading() {
  return (
    <div className="flex h-screen w-full bg-[#f4f7fc] overflow-hidden">
      {/* Sidebar Skeleton Placeholder */}
      <div className="w-64 border-r border-slate-200/80 bg-white p-4 hidden md:flex flex-col justify-between shrink-0">
        <div className="space-y-6">
          <div className="flex items-center gap-3">
            <Skeleton className="w-10 h-10 rounded-xl bg-slate-200" />
            <div className="space-y-1.5 flex-1">
              <Skeleton className="h-4 w-24 bg-slate-200" />
              <Skeleton className="h-2.5 w-32 bg-slate-100" />
            </div>
          </div>
          <div className="space-y-2 pt-4">
            {[...Array(6)].map((_, i) => (
              <Skeleton key={i} className="h-10 w-full rounded-xl bg-slate-100" />
            ))}
          </div>
        </div>
        <div className="p-3 bg-slate-50 rounded-xl space-y-2">
          <Skeleton className="h-3 w-20 bg-slate-200" />
          <Skeleton className="h-4 w-full bg-slate-200" />
        </div>
      </div>

      {/* Main Content Skeleton */}
      <div className="flex-1 flex flex-col min-w-0 overflow-y-auto">
        {/* Navbar Skeleton */}
        <div className="h-16 border-b border-slate-200/80 bg-white px-6 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <Skeleton className="h-6 w-36 bg-slate-200" />
            <Skeleton className="h-5 w-24 rounded-full bg-slate-100" />
          </div>
          <div className="flex items-center gap-3">
            <Skeleton className="h-8 w-28 rounded-xl bg-slate-100" />
            <Skeleton className="h-9 w-9 rounded-full bg-slate-200" />
          </div>
        </div>

        {/* Dashboard Body Skeleton */}
        <div className="p-6 md:p-8 space-y-6 max-w-7xl">
          {/* Header & Controls Skeleton */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1.5">
              <Skeleton className="h-7 w-64 bg-slate-200" />
              <Skeleton className="h-4 w-80 bg-slate-100" />
            </div>
            <div className="flex items-center gap-2">
              <Skeleton className="h-9 w-44 rounded-xl bg-slate-200" />
              <Skeleton className="h-9 w-32 rounded-xl bg-slate-200" />
            </div>
          </div>

          {/* 4 Stats KPI Cards Skeleton */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[...Array(4)].map((_, i) => (
              <div
                key={i}
                className="bg-white rounded-2xl border border-slate-200/80 p-5 space-y-3 shadow-xs"
              >
                <div className="flex justify-between items-center">
                  <Skeleton className="h-3.5 w-28 bg-slate-100" />
                  <Skeleton className="h-8 w-8 rounded-xl bg-slate-100" />
                </div>
                <Skeleton className="h-8 w-20 bg-slate-200" />
                <Skeleton className="h-3 w-36 bg-slate-100" />
              </div>
            ))}
          </div>

          {/* Video Stream & Camera Cards Skeleton */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 bg-white rounded-2xl p-4 border border-slate-200/80 shadow-xs space-y-4">
              <div className="flex justify-between items-center">
                <Skeleton className="h-5 w-48 bg-slate-200" />
                <Skeleton className="h-7 w-64 rounded-xl bg-slate-100" />
              </div>
              <Skeleton className="w-full aspect-video rounded-xl bg-slate-800" />
            </div>

            <div className="space-y-3">
              {[...Array(3)].map((_, i) => (
                <div
                  key={i}
                  className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-xs space-y-3"
                >
                  <div className="flex justify-between items-center">
                    <Skeleton className="h-4 w-32 bg-slate-200" />
                    <Skeleton className="h-4 w-16 rounded-full bg-slate-100" />
                  </div>
                  <Skeleton className="h-3 w-40 bg-slate-100" />
                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100">
                    <Skeleton className="h-6 w-full bg-slate-100" />
                    <Skeleton className="h-6 w-full bg-slate-100" />
                    <Skeleton className="h-6 w-full bg-slate-100" />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Table Skeleton */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs space-y-4">
            <div className="flex justify-between items-center">
              <Skeleton className="h-6 w-52 bg-slate-200" />
              <Skeleton className="h-8 w-60 rounded-xl bg-slate-100" />
            </div>
            <div className="space-y-2 pt-2">
              {[...Array(5)].map((_, i) => (
                <Skeleton key={i} className="h-12 w-full rounded-xl bg-slate-50" />
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
