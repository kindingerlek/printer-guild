export type UploadProgressState = { percent: number; message: string } | null;
// At 100% the hub has the file and is still passing it on or saving it, which
// gives no numbers: the bar moves instead.
export function UploadProgress({ value, id }: { value: UploadProgressState; id?: string }) {
  const waiting = !!value && value.percent >= 100;
  return (
    <div className={waiting ? 'progress waiting' : 'progress'} id={id} hidden={!value} role="status">
      <div className="progress-fill" style={{ width: `${value?.percent || 0}%` }} />
      <span className="progress-text">{value?.message}</span>
    </div>
  );
}
