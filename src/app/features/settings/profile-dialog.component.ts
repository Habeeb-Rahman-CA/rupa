import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MAT_BOTTOM_SHEET_DATA, MatBottomSheetRef } from '@angular/material/bottom-sheet';

import { AuthService } from '../../core/services/auth.service';
import { getErrorMessage } from '../../shared/utils/error-utils';
import { getAvatarColor, getInitial } from '../../shared/utils/avatar-utils';
import { TextFieldComponent } from '../../shared/components/text-field.component';
import { ToastService } from '../../core/ui/toast.service';
import { AppNoticeComponent } from '../../shared/components/app-notice.component';
import { AppAvatarComponent } from '../../shared/components/app-avatar.component';
import {
  ThemePickerFieldComponent,
  ThemeSwatchOption,
} from '../../shared/components/theme-picker-field.component';
import { OverlayShellComponent } from '../../shared/components/overlay-shell.component';

export interface ProfileDialogData {
  name: string;
  email: string;
  avatarColor: string;
}

export type AvatarStyle = 'initials' | 'color';

@Component({
  selector: 'app-profile-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TextFieldComponent,
    AppNoticeComponent,
    AppAvatarComponent,
    ThemePickerFieldComponent,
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
      (cancelClick)="ref.dismiss(false)"
      (primaryClick)="save()"
    >
      @if (error(); as err) {
        <app-notice type="error" icon="alert-circle" [message]="err" />
      }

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

      <div class="field-group">
        <app-theme-picker-field
          label="Avatar colour"
          [options]="avatarColorOptions"
          [value]="avatarColor()"
          (valueChange)="avatarColor.set($event)"
        />
        <p class="hint">Applied to your avatar circle.</p>
      </div>

      <app-avatar [name]="name()" [color]="avatarColor()" [initials]="initials()" />
      <p class="preview-label">Preview</p>
    </app-overlay-shell>
  `,
  styles: [
    `
      .hint {
        margin: 8px 0 0;
        color: var(--app-ink-muted);
        font-size: 12px;
        line-height: 1.45;
      }

      .preview-label {
        margin: 0;
        color: var(--app-ink-muted);
        font-size: 12px;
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

  readonly avatarColorOptions: ThemeSwatchOption[] = [
    { id: '#ef4444', name: 'Red', background: '#ef4444' },
    { id: '#f97316', name: 'Orange', background: '#f97316' },
    { id: '#f59e0b', name: 'Amber', background: '#f59e0b' },
    { id: '#22c55e', name: 'Green', background: '#22c55e' },
    { id: '#14b8a6', name: 'Teal', background: '#14b8a6' },
    { id: '#ec4899', name: 'Pink', background: '#ec4899' },
  ];

  readonly initials = computed(() => getInitial(this.name()));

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
