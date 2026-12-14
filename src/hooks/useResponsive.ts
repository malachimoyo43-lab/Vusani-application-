import { useEffect, useState } from 'react';
import { getScreenSize, ScreenInfo } from '../lib/responsive.ts';

function computeScreenInfo(): ScreenInfo {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const ua = navigator.userAgent || '';

  return {
    width,
    height,
    size: getScreenSize(width),
    orientation: height > width ? 'portrait' : 'landscape',
    isPhone: width < 768,
    isTablet: width >= 768 && width < 1024,
    isDesktop: width >= 1024,
    isIOS: /iPhone|iPad|iPod/.test(ua),
    isAndroid: /Android/.test(ua),
    hasNotch: /iPhone/.test(ua) && Math.max(width, height) >= 812,
  };
}

const DEFAULT_SCREEN_INFO: ScreenInfo = {
  width: 390,
  height: 844,
  size: 'phone',
  orientation: 'portrait',
  isPhone: true,
  isTablet: false,
  isDesktop: false,
  isIOS: false,
  isAndroid: false,
  hasNotch: false,
};

export function useResponsive(): ScreenInfo {
  const [info, setInfo] = useState<ScreenInfo>(() =>
    typeof window !== 'undefined' ? computeScreenInfo() : DEFAULT_SCREEN_INFO
  );

  useEffect(() => {
    const onResize = () => setInfo(computeScreenInfo());
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);

  return info;
}
