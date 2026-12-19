import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { getAvatarColor, getInitial, resolveAvatarBackground } from '../utils/avatar-utils';

/**
 * Single shared avatar: a coloured circle with the person's initials.
 *
 * Replaces the hand-rolled `.avatar`/`.avatar-circle`/`.avatar-preview`
 * duplicated across people, money-held, debts, settings and profile-dialog.
 * `color`/`initials` override the values derived from `name`.
 */
@Component({
  selector: 'app-avatar',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="avatar"
      [attr.title]="name() || undefined"
      [style.background]="avatarColor() || undefined"
      [style.width.px]="size()"
      [style.height.px]="size()"
      [style.font-size.px]="fontSize()"
    >
      @if (image()) {
        <img class="avatar-img" [src]="image()" alt="" aria-hidden="true" />
      } @else {
        {{ initial() }}
      }
    </div>
  `,
  styles: [
    `
      .avatar {
        width: 40px;
        height: 40px;
        border-radius: 999px;
        display: grid;
        place-items: center;
        background: var(--app-accent);
        color: #ffffff;
        font-weight: 700;
        font-size: 15px;
        letter-spacing: 0.02em;
        box-shadow: inset 0 1px 1px rgba(255, 255, 255, 0.22);
        flex: 0 0 auto;
        overflow: hidden;
      }
      .avatar-img {
        width: 100%;
        height: 100%;
        object-fit: cover;
      }
    `,
  ],
})
export class AppAvatarComponent {
  readonly name = input<string>('');
  readonly size = input<number>(40);
  /** Override background colour (defaults to a colour derived from `name`). */
  readonly color = input<string | null>(null);
  /** Override rendered initials (defaults to initials derived from `name`). */
  readonly initials = input<string>('');
  /** Optional image URL; when set, renders an `img` instead of initials. */
  readonly image = input<string>('');

  readonly avatarColor = computed(() =>
    resolveAvatarBackground(this.color() || (this.name() ? getAvatarColor(this.name()) : '')),
  );
  readonly initial = computed(
    () => this.initials() || (this.name() ? getInitial(this.name()) : '?'),
  );
  readonly fontSize = computed(() => Math.round(this.size() * 0.38));
}
