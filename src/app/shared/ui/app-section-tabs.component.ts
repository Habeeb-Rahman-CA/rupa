import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';

export interface SectionTab {
  icon: string;
  label: string;
  hint: string;
  link: string;
}

/**
 * Single shared section tab strip. Replaces app-cards-tabs, app-owed-tabs and
 * app-manage-data-tabs, which were identical except for their hardcoded tabs
 * and column count. Callers supply their tabs via the `tabs` input.
 */
@Component({
  selector: 'app-section-tabs',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RouterLinkActive, LucideAngularModule],
  template: `
    <nav
      class="section-tabs"
      [style.grid-template-columns]="'repeat(' + columns() + ', minmax(0, 1fr))'"
      aria-label="Section tabs"
    >
      @for (tab of tabs(); track tab.link) {
        <a
          class="section-tab"
          [routerLink]="tab.link"
          routerLinkActive="active"
          [routerLinkActiveOptions]="{ exact: true }"
          ariaCurrentWhenActive="page"
        >
          <span class="tab-icon"><lucide-icon [name]="tab.icon" /></span>
          <span class="tab-copy">
            <strong>{{ tab.label }}</strong>
            <span>{{ tab.hint }}</span>
          </span>
        </a>
      }
    </nav>
  `,
  styles: [
    `
      .section-tabs {
        display: grid;
        gap: 5px;
        margin: -4px 0 20px;
        padding: 5px;
        border: 1px solid var(--app-hairline);
        border-radius: var(--app-radius-lg);
        background: var(--app-input-bg);
      }
      .section-tab {
        display: flex;
        align-items: center;
        gap: 9px;
        min-width: 0;
        padding: 10px 12px;
        border: 1px solid transparent;
        border-radius: calc(var(--app-radius-lg) - 4px);
        color: var(--app-ink-muted);
        text-decoration: none;
        transition:
          background 0.18s ease,
          box-shadow 0.18s ease,
          color 0.18s ease;
      }
      .section-tab:hover {
        color: var(--app-ink);
      }
      .section-tab.active {
        background: var(--app-surface);
        box-shadow: var(--app-shadow-sm);
        color: var(--app-ink);
      }
      .section-tab.active .tab-icon {
        color: var(--app-accent);
      }
      @media (max-width: 480px) {
        .section-tabs {
          margin-bottom: 16px;
        }
        .section-tab {
          justify-content: center;
          padding: 4px 8px;
        }
        .tab-copy span {
          display: none;
        }
      }
    `,
  ],
})
export class AppSectionTabsComponent {
  readonly tabs = input<SectionTab[]>([]);

  readonly columns = computed(() => this.tabs().length || 1);
}
