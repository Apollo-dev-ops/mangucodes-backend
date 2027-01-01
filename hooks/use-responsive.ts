import { useWindowDimensions } from "react-native";

/** Breakpoints: sm 640, md 768, lg 1024, xl 1280. The left rail starts at lg. */
export const BREAKPOINTS = { sm: 640, md: 768, lg: 1024, xl: 1280 } as const;

export function useResponsive() {
  const { width, height, fontScale } = useWindowDimensions();
  const isMobile = width < BREAKPOINTS.sm;
  const isTablet = width >= BREAKPOINTS.sm && width < BREAKPOINTS.lg;
  const isDesktop = width >= BREAKPOINTS.lg;
  return {
    width,
    height,
    fontScale,
    isMobile,
    isTablet,
    isDesktop,
    contentMaxWidth: isDesktop ? 1280 : isTablet ? 1080 : undefined,
    horizontalGutter: isMobile ? 20 : isTablet ? 28 : 36,
  };
}
