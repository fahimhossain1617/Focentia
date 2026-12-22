"use client";

import AiTypingLoader from "./AiTypingLoader";

interface PageParticleLoaderProps {
  active: boolean;
  pageSeed?: string;
}

export default function PageParticleLoader({
  active,
  pageSeed,
}: PageParticleLoaderProps) {
  return <AiTypingLoader active={active} pageSeed={pageSeed} />;
}
