import { vi } from 'vitest';

// jsdom cannot draw. Pages run as they do around a map that is ready, and the map itself is
// checked in a real browser.
vi.mock('./city/useMap.ts', () => ({
  useMap: () => ({
    map: { current: null },
    progress: 'ready',
    isReady: true,
    attempt: 0,
    names: [],
    retry: () => undefined,
  }),
  useCovered: () => undefined,
  paddingOf: () => ({ left: 0, right: 0, top: 0, bottom: 0 }),
}));

// Assigned and not stubbed, because stubs are taken away after the first test of a file.
Object.assign(globalThis, {
  matchMedia: () => ({
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }),
  // Nothing is laid out in jsdom, so nothing ever changes its size or comes into view.
  IntersectionObserver: class {
    observe() {}
    disconnect() {}
  },
  ResizeObserver: class {
    observe() {}
    disconnect() {}
  },
});
