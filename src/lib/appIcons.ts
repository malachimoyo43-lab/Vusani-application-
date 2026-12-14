export type AppIconSize = 32 | 36 | 48 | 64 | 96 | 128 | 192 | 512;

export interface IconConfig {
  size: AppIconSize;
  variant: 'default' | 'dark' | 'light' | 'monochrome';
  rounded?: boolean;
}

export const ICON_SIZES: readonly AppIconSize[] = [32, 36, 48, 64, 96, 128, 192, 512];

export function getAppIconUrl(size: number = 192, maskable = false): string {
  if (maskable) {
    return '/icons/icon-512-maskable.png';
  }
  if (size <= 180) {
    return '/icons/apple-touch-icon.png';
  }
  if (size <= 192) {
    return '/icons/icon-192.png';
  }
  return '/icons/icon-512.png';
}
