export type Question = {
  message: string;
  // What the button that goes ahead says. It's the heading too, unless there's a title.
  action: string;
  title?: string;
  dismiss?: string;
  danger?: boolean;
};
export type Pending = Question & { id: number; answer: (ok: boolean) => void };

let show: ((pending: Pending) => void) | null = null,
  lastId = 0;

// The dialog that shows the questions, or null once it's gone.
export function setAsker(asker: typeof show) {
  show = asker;
}

// Asks in the hub's own dialog, instead of the browser's confirm(). Resolves to false when dismissed.
export function askConfirm(question: Question): Promise<boolean> {
  return new Promise((resolve) => {
    if (show) show({ ...question, id: ++lastId, answer: resolve });
    else resolve(false);
  });
}
