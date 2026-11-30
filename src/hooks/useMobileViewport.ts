import { useEffect, useState } from 'react';
import {
  getAllowPinchZoomPreference,
  subscribeAllowPinchZoomPreference,
} from '../utils/mobileAccessibility';

export interface MobileViewportState {
  width: number;
  height: number;
  visualViewportHeight: number;
  keyboardInsetPx: number;
  isMobile: boolean; // < 768px
  isTablet: boolean; // 768px - 1279px
  isTabletPortrait: boolean; // 768px - 1023px portrait
  isTabletLandscape: boolean; // 768px - 1279px landscape
  isDesktop: boolean; // >= 1280px
  isLandscape: boolean;
  isStandalone: boolean;
  isVirtualKeyboardOpen: boolean;
}

export function readStandaloneMode(): boolean {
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
      visualViewportHeight: 800,
      keyboardInsetPx: 0,
      isMobile: false,
      isTablet: false,
      isTabletPortrait: false,
      isTabletLandscape: false,
      isDesktop: true,
      isLandscape: true,
      isStandalone: false,
      isVirtualKeyboardOpen: false,
    };
  }

  const width = window.innerWidth;
  const height = window.innerHeight;
  const vvHeight = Math.round(window.visualViewport?.height ?? height);
  const vvOffsetTop = Math.round(window.visualViewport?.offsetTop ?? 0);
  const isMobile = width < 768;
  const isTablet = width >= 768 && width < 1280;
  const isLandscape = width > height;
  const rawInset = Math.max(0, Math.round(height - vvHeight - vvOffsetTop));
  const isVirtualKeyboardOpen = (isMobile || isTablet) && rawInset > 140;

  return {
    width,
    height,
    visualViewportHeight: vvHeight,
    keyboardInsetPx: isVirtualKeyboardOpen ? rawInset : 0,
    isMobile,
    isTablet,
    isTabletPortrait: width >= 768 && width < 1024 && !isLandscape,
    isTabletLandscape: isTablet && isLandscape,
    isDesktop: width >= 1280,
    isLandscape,
    isStandalone: readStandaloneMode(),
    isVirtualKeyboardOpen,
  };
}

function syncViewportCssVars(vp: MobileViewportState): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.style.setProperty('--ef-vvh', `${vp.visualViewportHeight}px`);
  root.style.setProperty('--ef-kb-inset', `${vp.keyboardInsetPx}px`);
  root.dataset.efStandalone = vp.isStandalone ? 'true' : 'false';
  root.dataset.efKeyboard = vp.isVirtualKeyboardOpen ? 'open' : 'closed';
}

export function useMobileViewport(): MobileViewportState {
  const [state, setState] = useState<MobileViewportState>(readViewport);
  const [allowZoomA11y, setAllowZoomA11y] = useState<boolean>(getAllowPinchZoomPreference);

  useEffect(() => subscribeAllowPinchZoomPreference(setAllowZoomA11y), []);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    let prevKbOpen = false;
    const update = () => {
      const next = readViewport();
      syncViewportCssVars(next);
      setState(next);

      // Khi bàn phím ảo vừa mở trên mobile/tablet, nhẹ nhàng cuộn ô đang nhập vào vùng hiển thị
      if (next.isVirtualKeyboardOpen && !prevKbOpen) {
        const active = document.activeElement as HTMLElement | null;
        if (
          active &&
          (active.tagName === 'INPUT' ||
            active.tagName === 'TEXTAREA' ||
            active.tagName === 'SELECT')
        ) {
          window.setTimeout(() => {
            try {
              active.scrollIntoView({ block: 'center', behavior: 'smooth' });
            } catch {
              active.scrollIntoView();
            }
          }, 120);
        }
      }
      prevKbOpen = next.isVirtualKeyboardOpen;
    };

    update();
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    window.visualViewport?.addEventListener('resize', update);
    window.visualViewport?.addEventListener('scroll', update);

    const standaloneMq = window.matchMedia?.('(display-mode: standalone)');
    standaloneMq?.addEventListener?.('change', update);

    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
      window.visualViewport?.removeEventListener('resize', update);
      window.visualViewport?.removeEventListener('scroll', update);
      standaloneMq?.removeEventListener?.('change', update);
    };
  }, []);

  // Kiểm soát cử chỉ phóng to vô tình trong chế độ PWA Standalone (tôn trọng công tắc Trợ năng).
  // TUYỆT ĐỐI không chặn touchmove 1 ngón, cuộn trang hay thao tác nhập liệu.
  useEffect(() => {
    if (typeof window === 'undefined' || !state.isStandalone || allowZoomA11y) {
      return;
    }

    const preventSafariGesture = (e: Event) => {
      e.preventDefault();
    };

    const preventChromePinchInChrome = (e: TouchEvent) => {
      if (e.touches.length >= 2) {
        const target = e.target as HTMLElement | null;
        // Chỉ hạn chế pinch trên vùng chrome/ứng dụng (không phá hủy thao tác cuộn 1 ngón)
        if (!target?.closest('[data-allow-pinch="true"]')) {
          e.preventDefault();
        }
      }
    };

    document.addEventListener('gesturestart', preventSafariGesture, { passive: false });
    document.addEventListener('gesturechange', preventSafariGesture, { passive: false });
    document.addEventListener('touchmove', preventChromePinchInChrome, { passive: false });

    return () => {
      document.removeEventListener('gesturestart', preventSafariGesture);
      document.removeEventListener('gesturechange', preventSafariGesture);
      document.removeEventListener('touchmove', preventChromePinchInChrome);
    };
  }, [state.isStandalone, allowZoomA11y]);

  return state;
}
