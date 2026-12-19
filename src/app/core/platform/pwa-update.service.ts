import { Injectable, DestroyRef, inject, signal } from '@angular/core';
import { SwUpdate, VersionReadyEvent } from '@angular/service-worker';
import { filter } from 'rxjs';
import { APP_VERSION, APP_CHANNEL, RELEASE_NOTES, ReleaseNote } from '@core/app-version';
import { ToastService } from '@core/ui/toast.service';
import { SNACKBAR_DURATION } from '@core/ui/snackbar-durations';

/** Longest we ever hold the update banner back while fetching version.json. */
const HOSTED_RELEASE_TIMEOUT_MS = 3000;

@Injectable({ providedIn: 'root' })
export class PwaUpdateService {
  private readonly toast = inject(ToastService);
  private readonly swUpdate = inject(SwUpdate);
  private readonly destroyRef = inject(DestroyRef);

  readonly updateAvailable = signal(false);
  readonly isChecking = signal(false);
  readonly currentVersion = APP_VERSION;
  readonly channel = APP_CHANNEL;
  readonly releaseNotes = RELEASE_NOTES;

  /**
   * Version and notes of the build the server is serving NOW, read from
   * `/version.json` instead of the running bundle. The bundle's own constants
   * describe the release that is already on screen, so without this the update
   * banner would advertise the previous release's notes until the user
   * reloads.
   */
  readonly latestVersion = signal<string | null>(null);
  readonly latestNotes = signal<ReleaseNote[] | null>(null);

  private hostedReleaseInFlight: Promise<void> | null = null;

  constructor() {
    if (this.swUpdate.isEnabled) {
      // 1. Listen for new PWA version ready events
      const sub = this.swUpdate.versionUpdates
        .pipe(filter((evt): evt is VersionReadyEvent => evt.type === 'VERSION_READY'))
        .subscribe(() => {
          void this.announceUpdate();
        });

      this.destroyRef.onDestroy(() => sub.unsubscribe());

      // 2. Proactively check for updates on startup & foreground focus
      void this.checkForUpdate(false);

      // 3. Warm the hosted release info so the banner has it ready
      void this.refreshHostedRelease();

      if (typeof window !== 'undefined') {
        const onFocus = (): void => {
          if (document.visibilityState === 'visible') {
            void this.checkForUpdate(false);
          }
        };
        window.addEventListener('focus', onFocus);
        document.addEventListener('visibilitychange', onFocus);
        this.destroyRef.onDestroy(() => {
          window.removeEventListener('focus', onFocus);
          document.removeEventListener('visibilitychange', onFocus);
        });
      }
    }
  }

  /**
   * Shows the "update available" banner once the incoming build's release
   * notes are known — briefly, so a slow/absent `/version.json` can never keep
   * the banner from appearing (it then falls back to this build's notes).
   */
  private async announceUpdate(): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, HOSTED_RELEASE_TIMEOUT_MS);
    });
    try {
      await Promise.race([this.refreshHostedRelease(), timeout]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      this.updateAvailable.set(true);
    }
  }

  /**
   * Reads `/version.json` — written by `scripts/gen-version-json.mjs` at build
   * time — with the browser cache bypassed, so it always reflects the deployed
   * build. Concurrent callers share one request; failures are silent because
   * the banner can fall back to the bundled notes.
   */
  private refreshHostedRelease(): Promise<void> {
    if (this.hostedReleaseInFlight) return this.hostedReleaseInFlight;

    const run = (async () => {
      try {
        const res = await fetch('version.json', { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as { version?: unknown; notes?: unknown };
        if (typeof data.version === 'string' && data.version.length <= 32) {
          this.latestVersion.set(data.version);
        }
        if (Array.isArray(data.notes)) {
          const notes = data.notes.filter(
            (note): note is ReleaseNote =>
              !!note && typeof note === 'object' && typeof note.title === 'string',
          );
          if (notes.length > 0) this.latestNotes.set(notes);
        }
      } catch {
        // Offline, or the file is missing (a build made without the prebuild
        // hook) — the banner simply uses this build's own release notes.
      } finally {
        this.hostedReleaseInFlight = null;
      }
    })();

    this.hostedReleaseInFlight = run;
    return run;
  }

  /**
   * Manually or automatically check server for new PWA build.
   */
  async checkForUpdate(manual = true): Promise<void> {
    if (!this.swUpdate.isEnabled) {
      if (manual) {
        const ref = this.toast.show(`Running v${this.currentVersion}. Reload app now?`, {
          action: 'Reload',
          duration: SNACKBAR_DURATION.PWA_UPDATE,
        });
        ref.onAction().subscribe(() => this.forceReload());
      }
      return;
    }

    this.isChecking.set(true);
    try {
      const hasUpdate = await this.swUpdate.checkForUpdate();
      if (hasUpdate) {
        void this.announceUpdate();
      } else if (manual) {
        this.toast.show(`You're on the latest version (v${this.currentVersion}).`, {
          action: 'OK',
        });
      }
    } catch (err) {
      console.warn('PWA update check failed:', err);
      if (manual) {
        const ref = this.toast.show(`Unable to check updates. Reload app?`, {
          action: 'Reload',
          duration: SNACKBAR_DURATION.PWA_UPDATE,
        });
        ref.onAction().subscribe(() => this.forceReload());
      }
    } finally {
      this.isChecking.set(false);
    }
  }

  /**
   * Activates the downloaded PWA version and reloads the browser tab.
   */
  async reloadToUpdate(): Promise<void> {
    if (this.swUpdate.isEnabled) {
      try {
        await this.swUpdate.activateUpdate();
      } catch (err) {
        console.warn('Failed to activate SW update:', err);
      }
    }
    this.forceReload();
  }

  private forceReload(): void {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  }
}
