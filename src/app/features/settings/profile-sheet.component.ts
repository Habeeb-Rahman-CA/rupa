import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MAT_BOTTOM_SHEET_DATA, MatBottomSheetRef } from '@angular/material/bottom-sheet';
import { LucideAngularModule } from 'lucide-angular';

import { AuthService } from '@core/platform/auth.service';
import { getErrorMessage } from '@shared/utils/error-utils';
import { AVATAR_PALETTE, getInitial } from '@shared/utils/avatar-utils';
import { TextFieldComponent } from '@shared/forms/text-field.component';
import { ToastService } from '@core/ui/toast.service';
import { AppNoticeComponent } from '@shared/ui/app-notice.component';
import { AppAvatarComponent } from '@shared/ui/app-avatar.component';
import { OverlayShellComponent } from '@shared/overlays/overlay-shell.component';

export interface ProfileDialogData {
  name: string;
  email: string;
  avatarColor: string;
}

export type AvatarStyle = 'initials' | 'color';

@Component({
  selector: 'app-profile-sheet',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    LucideAngularModule,
    TextFieldComponent,
    AppNoticeComponent,
    AppAvatarComponent,
    OverlayShellComponent,
  ],
  template: `
    <app-overlay-shell
      mode="sheet"
      title="Edit profile"
      subtitle="Update your display name and avatar colour."
      maxWidth="420px"
      primaryLabel="Save"
      [loading]="busy()"
      [primaryDisabled]="!name().trim()"
      (cancelClick)="ref.dismiss(false)"
      (primaryClick)="save()"
    >
      @if (error(); as err) {
        <app-notice type="error" icon="alert-circle" [message]="err" />
      }

      <!-- Live Profile Preview First -->
      <div class="profile-preview">
        <div class="avatar-edit-wrap">
          <app-avatar [name]="name()" [color]="avatarColor()" [initials]="initials()" [size]="68" />
          <button
            type="button"
            class="avatar-color-btn"
            (click)="cycleColor()"
            [attr.aria-label]="'Change avatar colour: ' + currentColorName()"
            [title]="'Colour: ' + currentColorName() + ' — tap to change'"
          >
            <lucide-icon name="palette" />
          </button>
        </div>
        <div class="preview-meta">
          <strong class="preview-name">{{ name().trim() || 'Your name' }}</strong>
          <span class="preview-email">{{ data.email }}</span>
        </div>
      </div>

      <!-- Display Name Input -->
      <div class="field-group">
        <app-text-field
          label="Display name"
          placeholder="Your name"
          leadIcon="user"
          [maxlength]="60"
          [value]="name()"
          (valueChange)="name.set($any($event) ?? '')"
          (enter)="save()"
          [autofocus]="true"
        />
        <p class="hint">Shown across the app and in notifications.</p>
      </div>
    </app-overlay-shell>
  `,
  styles: [
    `
      .profile-preview {
        display: flex;
        align-items: center;
        gap: 16px;
        padding: 14px 16px;
        margin-bottom: 6px;
        border: 1px solid var(--app-hairline);
        border-radius: 16px;
        background: var(--app-input-bg);
      }
      .avatar-edit-wrap {
        position: relative;
        flex: 0 0 auto;
      }
      .avatar-color-btn {
        position: absolute;
        right: -4px;
        bottom: -4px;
        display: grid;
        place-items: center;
        width: 28px;
        height: 28px;
        padding: 0;
        border: 2px solid var(--app-surface);
        border-radius: 999px;
        background: var(--app-ink-dark);
        color: var(--mat-sys-on-primary);
        cursor: pointer;
        box-shadow: var(--app-shadow-sm);
        transition: transform 140ms ease;
      }
      .avatar-color-btn lucide-icon {
        width: 14px;
        height: 14px;
      }
      .avatar-color-btn:active {
        transform: scale(0.92);
      }
      .avatar-color-btn:focus-visible {
        outline: 2px solid var(--app-accent);
        outline-offset: 2px;
      }
      .preview-meta {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
      }
      .preview-name {
        color: var(--app-ink);
        font-size: 16px;
        font-weight: 700;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .preview-email {
        color: var(--app-ink-muted);
        font-size: 12.5px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .preview-hint {
        margin-top: 2px;
        color: var(--app-ink-subtle);
        font-size: 11px;
      }
      .hint {
        margin: 8px 0 0;
        color: var(--app-ink-muted);
        font-size: 12px;
        line-height: 1.45;
      }
    `,
  ],
})
export class ProfileDialogComponent {
  readonly ref = inject<MatBottomSheetRef<ProfileDialogComponent, boolean>>(MatBottomSheetRef);
  readonly data = inject<ProfileDialogData>(MAT_BOTTOM_SHEET_DATA);

  private readonly toast = inject(ToastService);
  private readonly auth = inject(AuthService);

  readonly name = signal(this.data.name);
  readonly avatarColor = signal(this.data.avatarColor);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  readonly avatarColors = AVATAR_PALETTE;

  readonly initials = computed(() => getInitial(this.name()));
  readonly currentColorName = computed(
    () => this.avatarColors.find((c) => c.id === this.avatarColor())?.name ?? 'Custom',
  );

  cycleColor(): void {
    const idx = this.avatarColors.findIndex((c) => c.id === this.avatarColor());
    this.avatarColor.set(this.avatarColors[(idx + 1) % this.avatarColors.length].id);
  }

  async save(): Promise<void> {
    if (this.busy()) return;
    const trimmed = this.name().trim();
    if (!trimmed) {
      this.error.set('Please enter a name.');
      return;
    }
    if (trimmed.length > 60) {
      this.error.set('Name is too long (max 60 characters).');
      return;
    }

    this.busy.set(true);
    this.error.set(null);
    try {
      const { error } = await this.auth.updateProfile({
        displayName: trimmed,
        avatarColor: this.avatarColor(),
      });
      if (error) {
        this.error.set(getErrorMessage(error, 'Couldn’t save profile.'));
        return;
      }
      this.toast.success('Profile updated.');
      this.ref.dismiss(true);
    } catch (err: unknown) {
      this.error.set(getErrorMessage(err, 'Couldn’t save profile.'));
    } finally {
      this.busy.set(false);
    }
  }
}
