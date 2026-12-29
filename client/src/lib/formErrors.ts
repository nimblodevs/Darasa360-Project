import { ApiClientError } from './api.ts';

export type FieldErrors = Record<string, string>;

export const FIELD_ERROR_INPUT_CLASS =
  'border-red-500 dark:border-red-500 focus:border-red-500 focus:ring-red-500/20';

export function fieldClass(base: string, error?: string | null): string {
  return error ? `${base} ${FIELD_ERROR_INPUT_CLASS}` : base;
}

export function clearFieldError(prev: FieldErrors, key: string): FieldErrors {
  if (!prev[key]) return prev;
  const next = { ...prev };
  delete next[key];
  return next;
}

interface ZodLikeIssue {
  path?: Array<string | number>;
  message?: string;
}

/**
 * Extracts per-field errors from structured server Zod validation details
 * (or fallback "field: message; field2: message2" error strings).
 */
export function extractApiFieldErrors(
  err: unknown,
  aliases: Record<string, string> = {}
): FieldErrors {
  const result: FieldErrors = {};
  if (!err) return result;

  if (err instanceof ApiClientError && Array.isArray(err.details)) {
    for (const raw of err.details as ZodLikeIssue[]) {
      const pathArr = Array.isArray(raw?.path) ? raw.path : [];
      const rawKey = pathArr.map(String).filter(Boolean).join('.');
      const leafKey = pathArr.length > 0 ? String(pathArr[pathArr.length - 1]) : '';
      const message = typeof raw?.message === 'string' ? raw.message.trim() : '';
      if (!message) continue;
      const mapped = aliases[rawKey] ?? aliases[leafKey] ?? rawKey;
      if (mapped && !result[mapped]) {
        result[mapped] = message;
      }
    }
  }

  // Fallback for semicolon-delimited Zod messages embedded in err.message
  if (Object.keys(result).length === 0 && err instanceof Error) {
    const msg = err.message ?? '';
    const segments = msg.split(';').map((s) => s.trim()).filter(Boolean);
    for (const seg of segments) {
      const match = seg.match(/^([a-zA-Z0-9_.-]+):\s+(.+)$/);
      if (!match) continue;
      const [, rawKey, text] = match;
      if (rawKey === 'input' || rawKey.includes(' ')) continue;
      const mapped = aliases[rawKey] ?? rawKey;
      if (!result[mapped]) {
        result[mapped] = text.trim();
      }
    }
  }

  return result;
}

export interface FieldInferenceRule {
  test: RegExp;
  field: string;
}

/**
 * Maps a single validation or server error message onto one field key using ordered rules.
 */
export function inferFieldError(
  message: string,
  rules: FieldInferenceRule[],
  fallbackField?: string
): FieldErrors {
  for (const rule of rules) {
    if (rule.test.test(message)) {
      return { [rule.field]: message };
    }
  }
  return fallbackField ? { [fallbackField]: message } : {};
}

/**
 * Focuses and scrolls to the first invalid control inside a container or document.
 */
export function focusFirstInvalidField(root?: ParentNode | null): void {
  const scope = root ?? document;
  window.requestAnimationFrame(() => {
    const el = scope.querySelector<HTMLElement>(
      '[aria-invalid="true"]:not([disabled]), [data-field-error-anchor="true"]'
    );
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (typeof el.focus === 'function') {
      el.focus({ preventScroll: true });
    }
  });
}

function getFieldErrorMessage(el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement): string {
  const validity = el.validity;
  if (validity.valueMissing) {
    if (el instanceof HTMLSelectElement) return 'Please select an option.';
    if (el instanceof HTMLInputElement && el.type === 'checkbox') {
      return 'This box must be checked to continue.';
    }
    return 'This field is required.';
  }
  if (validity.typeMismatch) {
    if (el instanceof HTMLInputElement && el.type === 'email') {
      return 'Enter a valid email address.';
    }
    if (el instanceof HTMLInputElement && el.type === 'url') {
      return 'Enter a valid URL (starting with https:// or http://).';
    }
  }
  if (validity.tooShort && 'minLength' in el && el.minLength > 0) {
    return `Enter at least ${el.minLength} characters.`;
  }
  if (validity.tooLong && 'maxLength' in el && el.maxLength > 0) {
    return `Use ${el.maxLength} characters or fewer.`;
  }
  if (validity.rangeUnderflow && 'min' in el && el.min !== '') {
    return `Value must be at least ${el.min}.`;
  }
  if (validity.rangeOverflow && 'max' in el && el.max !== '') {
    return `Value must be ${el.max} or less.`;
  }
  if (validity.patternMismatch) {
    return el.title ? el.title : 'Enter a value in the expected format.';
  }
  return el.validationMessage || 'Please check this field.';
}

const DOM_ERROR_ATTR = 'data-darasa-field-error';
let globalValidationInstalled = false;
let focusScheduled = false;

function getInsertionAnchor(el: HTMLElement): HTMLElement {
  const parent = el.parentElement;
  if (!parent) return el;
  // If input sits inside a compact relative icon/toggle wrapper, insert error right after that wrapper
  const cls = parent.className ?? '';
  if (
    typeof cls === 'string' &&
    cls.includes('relative') &&
    parent.querySelectorAll('input, select, textarea').length === 1
  ) {
    return parent;
  }
  return el;
}

function removeDomFieldError(el: HTMLElement): void {
  el.removeAttribute('aria-invalid');
  const anchor = getInsertionAnchor(el);
  const next = anchor.nextElementSibling;
  if (next && next.getAttribute(DOM_ERROR_ATTR) === 'true') {
    next.remove();
  }
}

function showDomFieldError(
  el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement,
  message: string
): void {
  el.setAttribute('aria-invalid', 'true');
  const anchor = getInsertionAnchor(el);
  const existing = anchor.nextElementSibling;
  if (existing && existing.getAttribute(DOM_ERROR_ATTR) === 'true') {
    existing.textContent = message;
    return;
  }
  const p = document.createElement('p');
  p.setAttribute(DOM_ERROR_ATTR, 'true');
  p.setAttribute('role', 'alert');
  p.className = 'darasa-field-error';
  p.textContent = message;
  anchor.insertAdjacentElement('afterend', p);
}

/**
 * Installs a lightweight global listener that upgrades native browser constraint validation
 * across every <form> in the app into clean inline error messages directly below each affected
 * field (no floating browser tooltips), and clears each error automatically when the user edits it.
 */
export function installGlobalFormFieldErrors(): void {
  if (globalValidationInstalled || typeof document === 'undefined') return;
  globalValidationInstalled = true;

  document.addEventListener(
    'invalid',
    (event) => {
      const target = event.target;
      if (
        !(target instanceof HTMLInputElement) &&
        !(target instanceof HTMLSelectElement) &&
        !(target instanceof HTMLTextAreaElement)
      ) {
        return;
      }
      // Suppress the browser tooltip and render inline under the field
      event.preventDefault();
      showDomFieldError(target, getFieldErrorMessage(target));

      if (!focusScheduled) {
        focusScheduled = true;
        window.requestAnimationFrame(() => {
          focusScheduled = false;
          const form = target.form;
          const first = (form ?? document).querySelector<HTMLElement>('[aria-invalid="true"]');
          if (first) {
            first.scrollIntoView({ behavior: 'smooth', block: 'center' });
            first.focus({ preventScroll: true });
          }
        });
      }
    },
    true
  );

  const handleEdit = (event: Event) => {
    const target = event.target;
    if (
      !(target instanceof HTMLInputElement) &&
      !(target instanceof HTMLSelectElement) &&
      !(target instanceof HTMLTextAreaElement)
    ) {
      return;
    }
    if (target.getAttribute('aria-invalid') === 'true' && target.nextElementSibling?.getAttribute(DOM_ERROR_ATTR) === 'true') {
      removeDomFieldError(target);
      return;
    }
    const anchor = getInsertionAnchor(target);
    if (anchor.nextElementSibling?.getAttribute(DOM_ERROR_ATTR) === 'true') {
      removeDomFieldError(target);
    }
  };

  document.addEventListener('input', handleEdit, true);
  document.addEventListener('change', handleEdit, true);

  document.addEventListener(
    'reset',
    (event) => {
      const form = event.target;
      if (!(form instanceof HTMLFormElement)) return;
      form.querySelectorAll(`[${DOM_ERROR_ATTR}="true"]`).forEach((node) => node.remove());
      form.querySelectorAll('[aria-invalid="true"]').forEach((node) => {
        node.removeAttribute('aria-invalid');
      });
    },
    true
  );
}
