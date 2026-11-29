import { useEffect, useState } from 'react';

export interface MobileViewportState {
  width: number;
  height: number;
  isMobile: boolean; // < 768px
  isTablet: boolean; // 768px - 1279px
  isDesktop: boolean; // >= 1280px
  isLandscape: boolean;
  isStandalone: boolean;
  isVirtualKeyboardOpen: boolean;
}

function readStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const mq = window.matchMedia?.('(display-mode: standalone)')?.matches;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const iosStandalone = Boolean((window.navigator as any)?.standalone);
  return Boolean(mq || iosStandalone);
}

function readViewport(): MobileViewportState {
  if (typeof window === 'undefined') {
    return {
      width: 1280,
      height: 800,
      isMobile: false,
      isTablet: false,
      isDesktop: true,
      isLandscape: true,
      isStandalone: false,
      isVirtualKeyboardOpen: false,
    };
  }

  const width = window.innerWidth;
  const height = window.innerHeight;
  const vvHeight = window.visualViewport?.height ?? height;
  const isMobile = width < 768;
  const isVirtualKeyboardOpen = isMobile && height - vvHeight > 150;

  return {
    width,
    height,
    isMobile,
    isTablet: width >= 768 && width < 1280,
    isDesktop: width >= 1280,
    isLandscape: width > height,
    isStandalone: readStandalone(),
    isVirtualKeyboardOpen,
  };
}

export function useMobileViewport(): MobileViewportState {
  const [state, setState] = useState<MobileViewportState>(readViewport);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const update = () => {
      setState(readViewport());
    };

    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    window.visualViewport?.addEventListener('resize', update);

    const standaloneMq = window.matchMedia?.('(display-mode: standalone)');
    standaloneMq?.addEventListener?.('change', update);

    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
      window.visualViewport?.removeEventListener('resize', update);
      standaloneMq?.removeEventListener?.('change', update);
    };
  }, []);

  return state;
}
