import React from "react";
import Skeleton from "../Skeleton";
import SkeletonCircle from "../SkeletonCircle";
import SkeletonCard from "../SkeletonCard";

export default function SettingsDetailSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading settings detail"
      role="status"
      className="fade-in space-y-5 pb-12"
    >
      {/* Back Header */}
      <div className="flex items-center gap-3">
        <SkeletonCircle size={36} />
        <div className="space-y-1.5">
          <Skeleton variant="rounded" className="h-6 w-40" />
          <Skeleton variant="rounded" className="h-3.5 w-56 max-w-full" />
        </div>
      </div>

      {/* Main Card */}
      <SkeletonCard className="p-5 sm:p-6 space-y-5">
        {[1, 2, 3, 4].map((row) => (
          <div
            key={row}
            className="flex items-center justify-between py-3 border-b border-black/5 dark:border-white/5 last:border-0"
          >
            <div className="flex items-center gap-3 flex-1 pr-4">
              <SkeletonCircle size={34} />
              <div className="space-y-1.5 flex-1">
                <Skeleton variant="rounded" className="h-4 w-40 max-w-full" />
                <Skeleton variant="rounded" className="h-3 w-56 max-w-full" />
              </div>
            </div>
            <Skeleton variant="rounded" className="h-6 w-11 rounded-full shrink-0" />
          </div>
        ))}
      </SkeletonCard>
    </div>
  );
}
