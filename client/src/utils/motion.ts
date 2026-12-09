// Whether the reader's system asks for less motion ("reduce motion"): a scroll jumps instead of gliding, and nothing
// moves that doesn't have to. Read at the moment it matters; a component that redraws as it changes uses useMedia
// (#hooks/useMedia.ts) with REDUCED_MOTION.
export const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

export const prefersReducedMotion = (): boolean => typeof window !== "undefined" && window.matchMedia?.(REDUCED_MOTION).matches === true;
