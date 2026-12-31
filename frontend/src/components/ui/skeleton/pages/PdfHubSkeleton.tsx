import React from "react";
import Skeleton from "../Skeleton";
import SkeletonCircle from "../SkeletonCircle";
import SkeletonCard from "../SkeletonCard";

export default function PdfHubSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading PDF documents"
      role="status"
      className="fade-in space-y-5 pb-12"
    >
      {/* Header + Action Search Row */}
      <div className="flex items-center justify-between gap-3">
        <Skeleton variant="rounded" className="h-10 w-32 rounded-2xl" />
        <div className="flex items-center gap-2">
          <SkeletonCircle size={38} />
          <SkeletonCircle size={38} />
        </div>
      </div>

      {/* 2-Column Mobile / Multi-Column Desktop Compact Document Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
        {[1, 2, 3, 4].map((item) => (
          <SkeletonCard key={item} className="p-2.5 flex flex-col rounded-[18px]">
            <Skeleton
              variant="rounded"
              className="w-full aspect-[4/4.3] rounded-[12px]"
            />
            <div className="mt-2.5 px-0.5 space-y-1.5">
              <Skeleton variant="rounded" className="h-3.5 w-4/5" />
              <Skeleton variant="rounded" className="h-3 w-3/5" />
            </div>
            <div className="mt-2.5 flex items-center gap-1.5">
              <Skeleton variant="rounded" className="h-8 flex-1 rounded-xl" />
              <Skeleton variant="rounded" className="h-8 w-8 rounded-xl" />
            </div>
          </SkeletonCard>
        ))}
      </div>
    </div>
  );
}
