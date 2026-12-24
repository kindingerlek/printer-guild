import i18n from '../i18n';
import { Badge } from '../components/Badge';
import type { BadgeTone } from '../components/Badge';

const states: Record<string, [label: string, tone: BadgeTone]> = {
  offline: ['Offline', 'neutral'],
  idle: ['Ready', 'ok'],
  preparing: ['Preparing', 'info'],
  heating: ['Heating', 'warn'],
  printing: ['Printing', 'info'],
  pausing: ['Pausing', 'warn'],
  paused: ['Paused', 'warn'],
  cancelling: ['Cancelling', 'warn'],
  completed: ['Done', 'ok'],
  busy: ['Busy', 'warn'],
  error: ['Error', 'danger'],
};

// What a printer is doing, on its card and its control page.
export function StatusBadge({ status }: { status: string }) {
  const [label, tone] = states[status] || [status, 'neutral'];
  return (
    <Badge tone={tone} className="printer-status">
      {i18n.t(label)}
    </Badge>
  );
}
