export type ScreenSize =
  | 'smallPhone'
  | 'phone'
  | 'largePhone'
  | 'tablet'
  | 'desktop'
  | 'largeDesktop';

export type Orientation = 'portrait' | 'landscape';

export interface ScreenInfo {
  width: number;
  height: number;
  size: ScreenSize;
  orientation: Orientation;
  isPhone: boolean;
  isTablet: boolean;
  isDesktop: boolean;
  isIOS: boolean;
  isAndroid: boolean;
  hasNotch: boolean;
}

export function getScreenSize(width: number): ScreenSize {
  if (width < 360) return 'smallPhone';
  if (width < 430) return 'phone';
  if (width < 768) return 'largePhone';
  if (width < 1024) return 'tablet';
  if (width < 1440) return 'desktop';
  return 'largeDesktop';
}

export function getResponsiveValue<T>(
  size: ScreenSize,
  values: Partial<Record<ScreenSize, T>> & { default: T }
): T {
  if (values[size] !== undefined) {
    return values[size] as T;
  }
  return values.default;
}

const SCALE_FACTORS: Record<ScreenSize, number> = {
  smallPhone: 0.88,
  phone: 1,
  largePhone: 1.05,
  tablet: 1.12,
  desktop: 1.15,
  largeDesktop: 1.2,
};

export function scale(basePx: number, size: ScreenSize): number {
  return Math.round(basePx * (SCALE_FACTORS[size] ?? 1));
}

export interface SafeAreaInsets {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export function getSafeArea(): SafeAreaInsets {
  if (typeof window === 'undefined') {
    return { top: 0, bottom: 0, left: 0, right: 0 };
  }

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const isIOS = /iPhone|iPad|iPod/.test(ua);
  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;

  if (isIOS && isStandalone) {
    return { top: 44, bottom: 34, left: 0, right: 0 };
  }

  if (isIOS && window.innerHeight >= 780) {
    return { top: 12, bottom: 20, left: 0, right: 0 };
  }

  return { top: 0, bottom: 0, left: 0, right: 0 };
}
