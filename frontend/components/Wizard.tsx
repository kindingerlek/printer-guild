import { useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { flushSync } from 'react-dom';
import i18n from '../i18n';
import { Button } from './Button';
import { FieldErrors, fieldProblem } from './Field';
import { Modal, useModalClose } from './Modal';

export type Stage = {
  title: string;
  content: ReactNode;
  // What the browser can't check by itself: returns what is wrong, or nothing.
  check?: () => string | undefined | Promise<string | undefined>;
};

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
// The id a Field gave it, also when the control is a Select, or else its name.
const errorKey = (control: Control) =>
  control.id || control.closest('.hub-field')?.querySelector('label')?.htmlFor || control.name;

// A form in steps. Any step can be opened from any other, once the current one
// is valid, and only the last one saves. Every step stays mounted, so that saving
// checks them all and opens the first one with something wrong.
export function Wizard({
  stages,
  start = 0,
  locked = false,
  busy,
  error,
  setError,
  onChange,
  onStep,
  finish,
  submitLabel,
  cancel,
  cancelLabel = i18n.t('Cancel'),
  children,
}: {
  stages: Stage[];
  start?: number;
  // Keeps the person on the current step, for example after part of it was saved.
  locked?: boolean;
  busy: boolean;
  error: string;
  setError: (message: string) => void;
  onChange?: () => void;
  onStep?: (step: number) => void;
  finish: () => void | Promise<void>;
  submitLabel: string;
  // In a dialog, runs only after asking about unsaved changes.
  cancel: () => void;
  cancelLabel?: string;
  children?: ReactNode;
}) {
  const [step, setStep] = useState(start);
  const close = useModalClose();
  useLayoutEffect(() => {
    onStep?.(step);
  }, [step]);
  const checking = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const last = step === stages.length - 1;
  const stageElement = (index: number) => form.current?.querySelector<HTMLElement>(`[data-stage="${index}"]`);

  const [errors, setErrors] = useState<Record<string, string>>({});
  const wrong = useRef(new Map<string, Control>());
  // Drops the errors of what was corrected. It never adds one while the person types.
  function recheck() {
    const next: Record<string, string> = {};
    for (const [key, control] of wrong.current) {
      if (control.isConnected && !control.validity.valid) next[key] = fieldProblem(control);
      else wrong.current.delete(key);
    }
    const keys = Object.keys(next);
    if (keys.length !== Object.keys(errors).length || keys.some((key) => next[key] !== errors[key])) setErrors(next);
  }
  // After every change of a controlled field, or of the rules it follows.
  useLayoutEffect(recheck);

  async function valid(index: number) {
    const found = stageElement(index)?.querySelectorAll<Control>(':is(input, select, textarea):invalid');
    if (found?.length) {
      wrong.current = new Map([...found].map((control) => [errorKey(control), control]));
      flushSync(() => {
        setStep(index);
        setErrors(Object.fromEntries([...wrong.current].map(([key, control]) => [key, fieldProblem(control)])));
      });
      found[0].focus();
      return false;
    }
    const problem = await stages[index].check?.();
    if (problem) {
      setStep(index);
      setError(problem);
    }
    return !problem;
  }
  async function run(work: () => Promise<void>) {
    if (busy || checking.current) return;
    setError('');
    checking.current = true;
    try {
      await work();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      checking.current = false;
    }
  }
  const goTo = (target: number) =>
    run(async () => {
      if (target === step || !(await valid(step))) return;
      flushSync(() => setStep(target));
      stageElement(target)?.focus();
    });

  return (
    <form
      ref={form}
      className="form"
      noValidate
      aria-busy={busy}
      onKeyDown={(e) => {
        // Enter on a checkbox would submit the step, or the whole form in the last one.
        if (e.key === 'Enter' && (e.target as HTMLInputElement).type === 'checkbox') e.preventDefault();
      }}
      onChange={() => {
        setError('');
        recheck();
        onChange?.();
      }}
      onSubmit={(e) => {
        e.preventDefault();
        if (!last) return void goTo(step + 1);
        void run(async () => {
          for (let i = 0; i < stages.length; i++) if (!(await valid(i))) return;
          await finish();
        });
      }}
    >
      {stages.length > 1 && (
        <ol className="wizard-steps">
          {stages.map((stage, i) => (
            <li key={stage.title}>
              <button
                type="button"
                aria-current={step === i ? 'step' : undefined}
                disabled={busy || (locked && step !== i)}
                onClick={() => void goTo(i)}
              >
                {i + 1}. {i18n.t(stage.title)}
              </button>
            </li>
          ))}
        </ol>
      )}
      {stages.map((stage, i) => (
        <fieldset
          key={stage.title}
          data-stage={i}
          className="wizard-stage"
          aria-label={i18n.t(stage.title)}
          tabIndex={-1}
          hidden={step !== i}
          disabled={busy}
        >
          <FieldErrors.Provider value={errors}>{stage.content}</FieldErrors.Provider>
        </fieldset>
      ))}
      {children}
      {error && (
        <p className="err" role="alert">
          {error}
        </p>
      )}
      <Modal.Actions>
        <Button variant="ghost" disabled={busy} onClick={() => close(cancel)}>
          {cancelLabel}
        </Button>
        {step > 0 && !locked && (
          <Button disabled={busy} onClick={() => void goTo(step - 1)}>
            {i18n.t('Back')}
          </Button>
        )}
        <Button
          variant="primary"
          type="submit"
          disabled={busy}
          // The last step's button takes the place of Next: a double click mustn't press both.
          onClick={(e) => e.detail > 1 && e.preventDefault()}
        >
          {last ? submitLabel : i18n.t('Next')}
        </Button>
      </Modal.Actions>
    </form>
  );
}
