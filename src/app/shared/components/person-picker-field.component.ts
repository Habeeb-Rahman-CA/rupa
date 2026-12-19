import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  model,
  output,
} from '@angular/core';

import { PeopleService } from '../../core/services/people.service';
import { SelectFieldComponent, SelectOption } from './select-field.component';
import { TextFieldComponent } from './text-field.component';

export const NEW_PERSON_SENTINEL = '__new__';

/**
 * Shared person selector with built-in "Other — add new person" option and
 * inline name input. Used by debt, money-held, and quick-add overlays.
 */
@Component({
  selector: 'app-person-picker-field',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SelectFieldComponent, TextFieldComponent],
  template: `
    <div class="person-picker">
      <app-select-field
        [label]="label()"
        [placeholder]="placeholder()"
        [options]="personOptions()"
        [value]="personId()"
        (valueChange)="personId.set($any($event))"
      />

      @if (personId() === NEW_PERSON) {
        <app-text-field
          label="New person"
          placeholder="e.g. Ahmed"
          [maxlength]="60"
          [value]="newPersonName()"
          (valueChange)="newPersonName.set($any($event) ?? '')"
          (enter)="enter.emit()"
          [autofocus]="true"
        />
      }
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .person-picker {
        display: flex;
        flex-direction: column;
        gap: 14px;
      }
    `,
  ],
})
export class PersonPickerFieldComponent {
  private readonly peopleService = inject(PeopleService);
  protected readonly NEW_PERSON = NEW_PERSON_SENTINEL;

  readonly label = input('Person');
  readonly placeholder = input('Choose a person');
  /** Optional list of person IDs to exclude (e.g. already added to Money Held). */
  readonly excludeIds = input<ReadonlySet<string> | null>(null);

  readonly personId = model<string | null>(null);
  readonly newPersonName = model<string>('');
  readonly enter = output<void>();

  readonly personOptions = computed<SelectOption<string>[]>(() => {
    const excluded = this.excludeIds();
    const opts: SelectOption<string>[] = this.peopleService
      .people()
      .filter((p) => !excluded || !excluded.has(p.id))
      .map((p) => ({ label: p.name, value: p.id, icon: 'user' }));
    opts.push({ label: 'Other — add new person', value: NEW_PERSON_SENTINEL, icon: 'plus' });
    return opts;
  });
}
