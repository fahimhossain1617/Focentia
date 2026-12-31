import React from "react";
import Skeleton from "../Skeleton";
import SkeletonCircle from "../SkeletonCircle";

export default function TimerSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading timer"
      role="status"
      className="fade-in max-w-2xl mx-auto flex flex-col items-center justify-center py-8 sm:py-12 space-y-8"
    >
      {/* Ring / Dial */}
      <div className="relative flex items-center justify-center">
        <SkeletonCircle size={248} />
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5">
          <Skeleton variant="rounded" className="h-9 w-36 rounded-xl" />
          <Skeleton variant="rounded" className="h-3.5 w-24" />
        </div>
      </div>

      {/* Controls Row */}
      <div className="flex items-center justify-center gap-3 w-full max-w-xs">
        <Skeleton variant="rounded" className="h-12 flex-1 rounded-full" />
        <Skeleton variant="rounded" className="h-12 w-24 rounded-full" />
      </div>
    </div>
  );
}
