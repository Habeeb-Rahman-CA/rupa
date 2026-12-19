import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ButtonComponent } from './button.component';

@Component({
  standalone: true,
  imports: [ButtonComponent],
  template: `
    <app-button variant="ghost">Cancel</app-button>
    <app-button variant="primary">Save</app-button>
  `,
})
class ProjectedButtonHostComponent {}

describe('ButtonComponent', () => {
  let fixture: ComponentFixture<ButtonComponent>;
  let button: HTMLButtonElement;

  function queryButton(): HTMLButtonElement {
    return fixture.nativeElement.querySelector('button');
  }

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [ButtonComponent] });
    fixture = TestBed.createComponent(ButtonComponent);
    fixture.detectChanges();
    button = queryButton();
  });

  it('renders a primary filled action button by default', () => {
    expect(button).not.toBeNull();
    expect(button.classList.contains('save-btn')).toBeTrue();
    expect(button.classList.contains('cancel-btn')).toBeFalse();
    expect(button.getAttribute('color')).toBe('primary');
    expect(button.getAttribute('type')).toBe('button');
    expect(button.disabled).toBeFalse();
    expect(button.getAttribute('aria-busy')).toBeNull();
  });

  it('renders a ghost text button when variant is ghost', () => {
    fixture.componentRef.setInput('variant', 'ghost');
    fixture.detectChanges();
    button = queryButton();

    expect(button.classList.contains('cancel-btn')).toBeTrue();
    expect(button.classList.contains('save-btn')).toBeFalse();
    expect(button.getAttribute('color')).toBeNull();
  });

  it('disables the button through the disabled input', () => {
    fixture.componentRef.setInput('disabled', true);
    fixture.detectChanges();
    button = queryButton();

    expect(button.disabled).toBeTrue();
  });

  it('disables the button, marks it busy, and swaps its label while loading', () => {
    fixture.componentRef.setInput('loading', true);
    fixture.detectChanges();
    button = queryButton();

    expect(button.disabled).toBeTrue();
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.textContent).toContain('Saving…');
  });

  it('restores the label and clears aria-busy when loading stops', () => {
    fixture.componentRef.setInput('loading', true);
    fixture.detectChanges();
    fixture.componentRef.setInput('loading', false);
    fixture.detectChanges();
    button = queryButton();

    expect(button.disabled).toBeFalse();
    expect(button.getAttribute('aria-busy')).toBeNull();
  });

  it('uses a custom loading label', () => {
    fixture.componentRef.setInput('loadingLabel', 'Deleting…');
    fixture.componentRef.setInput('loading', true);
    fixture.detectChanges();
    button = queryButton();

    expect(button.textContent).toContain('Deleting…');
    expect(button.textContent).not.toContain('Saving…');
  });

  it('forwards the type input to the underlying button', () => {
    fixture.componentRef.setInput('type', 'submit');
    fixture.detectChanges();
    button = queryButton();

    expect(button.getAttribute('type')).toBe('submit');
  });

  it('projects button label content for both ghost and primary variants', () => {
    const hostFixture = TestBed.createComponent(ProjectedButtonHostComponent);
    hostFixture.detectChanges();
    const buttons = hostFixture.nativeElement.querySelectorAll('button');
    expect(buttons[0].textContent?.trim()).toBe('Cancel');
    expect(buttons[1].textContent?.trim()).toBe('Save');
  });
});
