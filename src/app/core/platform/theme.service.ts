import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { DEVICE_KEYS } from '@core/config/storage-keys';

const THEME_KEY = DEVICE_KEYS.THEME;

type Theme = 'light' | 'dark' | 'system';

@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly storedTheme = signal<Theme>('system');

  readonly theme = this.storedTheme.asReadonly();
  readonly isDark = signal(false);

  /**
   * Logo artwork for the current theme — deliberately inverted: the
   * dark-mode art is shown on light backgrounds and the default art on
   * dark backgrounds.
   */
  readonly biletLogo = computed(() =>
    this.isDark() ? 'bilet-ai-animated-logo.gif' : 'bilet-logo-dark-mode-animated.gif',
  );

  constructor() {
    // Load saved preference on init.
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(THEME_KEY) as Theme | null;
      if (saved === 'light' || saved === 'dark' || saved === 'system') {
        this.storedTheme.set(saved);
      }
    }

    // Apply theme whenever preference changes.
    effect(() => {
      const t = this.storedTheme();
      this.applyTheme(t);
    });
  }

  /** Toggle between light → dark → system → light. */
  toggle(): void {
    const next: Theme =
      this.storedTheme() === 'light' ? 'dark' : this.storedTheme() === 'dark' ? 'system' : 'light';
    this.storedTheme.set(next);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(THEME_KEY, next);
    }
  }

  setTheme(theme: Theme, event?: MouseEvent): void {
    const prevResolved = this.resolveTheme(this.storedTheme());
    const nextResolved = this.resolveTheme(theme);

    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(THEME_KEY, theme);
    }

    const canAnimate =
      prevResolved !== nextResolved &&
      typeof document !== 'undefined' &&
      typeof window !== 'undefined' &&
      'startViewTransition' in document &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (!canAnimate) {
      this.storedTheme.set(theme);
      return;
    }

    const x = event && event.clientX > 0 ? event.clientX : window.innerWidth / 2;
    const y = event && event.clientY > 0 ? event.clientY : window.innerHeight / 2;
    const endRadius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y),
    );

    const html = document.documentElement;
    html.setAttribute('data-theme-wipe', 'true');

    const doc = document as Document & {
      startViewTransition: (cb: () => void) => { ready: Promise<void>; finished: Promise<void> };
    };

    const transition = doc.startViewTransition(() => {
      this.storedTheme.set(theme);
      this.applyTheme(theme);
    });

    transition.ready
      .then(() => {
        html.animate(
          {
            clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${endRadius}px at ${x}px ${y}px)`],
          },
          {
            duration: 480,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            pseudoElement: '::view-transition-new(root)',
          },
        );
      })
      .catch(() => {
        // Fallback silently if transition is interrupted.
      });

    transition.finished.finally(() => {
      html.removeAttribute('data-theme-wipe');
    });
  }

  private resolveTheme(theme: Theme): 'light' | 'dark' {
    if (theme === 'system') {
      return typeof window !== 'undefined' &&
        window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light';
    }
    return theme;
  }

  private applyTheme(theme: Theme): void {
    if (typeof document === 'undefined') return;

    const html = document.documentElement;
    const resolved = this.resolveTheme(theme);

    this.isDark.set(resolved === 'dark');

    // Apply both the CSS attribute and the color-scheme meta.
    html.setAttribute('data-theme', resolved);
    html.style.colorScheme = resolved;

    // Update the theme-color meta tag for browser chrome.
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', resolved === 'dark' ? '#0b0d10' : '#f5f6f8');
    }

    // Listen for system preference changes when in system mode.
    if (theme === 'system') {
      this.watchSystemPreference();
    }
  }

  private watchSystemPreference(): void {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => {
      if (this.storedTheme() === 'system') {
        this.applyTheme('system');
      }
    };
    mq.addEventListener('change', handler);
  }
}
