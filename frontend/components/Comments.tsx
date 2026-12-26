import { useCallback, useEffect, useState } from 'react';
import i18n from '../i18n';
import { api } from '../api';
import { askConfirm } from './askConfirm';
import { Person } from './Avatar';
import { Badge } from './Badge';
import { Button } from './Button';
import { Checkbox } from './Checkbox';
import { DateTime } from './DateTime';
import { Field } from './Field';
import { PhotoGrid, PhotoPicker } from './Photos';
import { RowMenu } from './RowMenu';
import { RichText } from '../richtext/RichText';
import { Markdown } from '../richtext/Markdown';

export type CommentEntry = {
  id: string;
  text: string;
  photos: string[];
  author: string | null;
  authorId: string;
  everyone: boolean;
  createdAt: number;
  editedAt: number | null;
  editable: boolean;
  removable: boolean;
};
export type CommentThread = {
  comments: CommentEntry[];
  open?: boolean;
  // choose: who sees it. open: whether everyone with access may comment.
  may: { comment: boolean; photos: boolean; choose?: boolean; open?: boolean };
};
export type CommentKind = 'file' | 'filament' | 'spool' | 'request';
type Draft = { text: string; photos: string[]; everyone: boolean };
const blank: Draft = { text: '', photos: [], everyone: false };
// Written and not sent yet. Kept while the app is open, as opening another item
// or page would throw it away otherwise.
const drafts = new Map<string, Draft>();

function CommentForm({
  start,
  may,
  submitLabel,
  save,
  cancel,
  keep,
}: {
  start: Draft;
  may: CommentThread['may'];
  submitLabel: string;
  save: (draft: Draft) => Promise<void>;
  cancel?: () => void;
  keep?: (draft: Draft) => void;
}) {
  const [draft, setDraft] = useState(start),
    [sending, setSending] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const change = (part: Partial<Draft>) =>
    setDraft((before) => {
      const next = { ...before, ...part };
      keep?.(next);
      return next;
    });
  return (
    <form
      className="form comment-form"
      noValidate
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy || sending) return;
        if (!draft.text.trim() && !draft.photos.length) return setError(i18n.t('Write a comment or add a photo'));
        setBusy(true);
        setError('');
        try {
          await save(draft);
          setDraft(blank);
        } catch (err) {
          setError((err as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <Field label={i18n.t('Comment')} error={error}>
        <RichText
          name="comment"
          rows={3}
          maxLength={2000}
          value={draft.text}
          disabled={busy}
          onChange={(event) => change({ text: event.target.value })}
        />
      </Field>
      {(may.photos || !!draft.photos.length) && (
        <PhotoPicker photos={draft.photos} change={(photos) => change({ photos })} busy={setSending} disabled={busy} />
      )}
      {may.choose && (
        <Checkbox
          label={i18n.t('Share with everyone who can open the file')}
          checked={draft.everyone}
          disabled={busy}
          onChange={(event) => change({ everyone: event.target.checked })}
        />
      )}
      <div className="comment-actions">
        {cancel && (
          <Button size="small" variant="ghost" disabled={busy} onClick={cancel}>
            {i18n.t('Cancel')}
          </Button>
        )}
        <Button type="submit" size="small" variant="primary" disabled={busy || sending}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}

export function CommentList({
  thread,
  kind,
  save = async () => {},
  remove = () => {},
}: {
  thread: CommentThread;
  kind: CommentKind;
  save?: (id: string, draft: Draft) => Promise<void>;
  remove?: (comment: CommentEntry) => void;
}) {
  const [editing, setEditing] = useState<string>();
  if (!thread.comments.length) return <p className="dlg-hint">{i18n.t('No comments yet.')}</p>;
  return (
    <ol className="comments">
      {thread.comments.map((comment) => (
        <li key={comment.id}>
          <div className="comment-head">
            <Person name={comment.author || i18n.t('Former member')} id={comment.author ? comment.authorId : null} />
            <small>
              <DateTime value={comment.createdAt} focusable />
              {comment.editedAt && ` · ${i18n.t('edited')}`}
            </small>
            {!comment.everyone && <Badge>{i18n.t('Only the author and the file’s owner')}</Badge>}
            <RowMenu
              label={i18n.t('Actions for the comment by {{name}}', { name: comment.author || i18n.t('Former member') })}
              actions={[
                ...(comment.editable ? [{ label: i18n.t('Edit'), run: () => setEditing(comment.id) }] : []),
                ...(comment.removable ? [{ label: i18n.t('Delete'), danger: true, run: () => remove(comment) }] : []),
              ]}
            />
          </div>
          {editing === comment.id ? (
            <CommentForm
              start={{ text: comment.text, photos: comment.photos, everyone: comment.everyone }}
              may={thread.may}
              submitLabel={i18n.t('Save')}
              cancel={() => setEditing(undefined)}
              save={async (draft) => {
                await save(comment.id, draft);
                setEditing(undefined);
              }}
            />
          ) : (
            <>
              {comment.text && <Markdown text={comment.text} />}
              <PhotoGrid photos={comment.photos} />
            </>
          )}
        </li>
      ))}
    </ol>
  );
}

// What people wrote about a library file, a filament, a spool or their own printed request.
export function Comments({
  kind,
  id,
  counted,
}: {
  kind: CommentKind;
  id: string | number;
  counted?: (comments: number) => void; // told how many there are
}) {
  const key = `${kind}/${encodeURIComponent(id)}`,
    url = `/api/comments/${key}`;
  const [thread, setThread] = useState<CommentThread | null>(null),
    [error, setError] = useState('');
  const load = useCallback(() => api<CommentThread>(url).then(setThread), [url]);
  useEffect(() => {
    let active = true;
    setThread(null);
    setError('');
    api<CommentThread>(url)
      .then((found) => active && setThread(found))
      .catch((err: Error) => active && setError(err.message));
    return () => {
      active = false;
    };
  }, [url]);
  const count = thread?.comments.length ?? 0;
  useEffect(() => counted?.(count), [counted, count]);
  const attempt = (work: Promise<unknown>) => {
    setError('');
    work.catch((err: Error) => setError(err.message));
  };
  return (
    <section className="comments-section" aria-label={i18n.t('Comments')}>
      {error && (
        <p className="err" role="alert">
          {error}
        </p>
      )}
      {!thread && !error && <p role="status">{i18n.t('Loading…')}</p>}
      {thread && (
        <>
          {thread.may.open && (
            <Checkbox
              label={i18n.t('Let everyone who can open this file comment')}
              checked={!!thread.open}
              onChange={(event) =>
                attempt(api<CommentThread>(`${url}/access`, 'PUT', { open: event.target.checked }).then(setThread))
              }
            />
          )}
          {kind === 'request' && thread.may.comment && (
            <p className="dlg-hint">
              {i18n.t(
                'The comment stays with the file. If the file isn’t in your library yet, it’s saved there and uses your space.'
              )}
            </p>
          )}
          {thread.may.comment ? (
            <CommentForm
              key={key}
              start={drafts.get(key) || blank}
              may={thread.may}
              submitLabel={i18n.t('Add comment')}
              keep={(draft) => {
                if (draft.text || draft.photos.length) drafts.set(key, draft);
                else drafts.delete(key);
              }}
              save={async (draft) => {
                setThread(await api<CommentThread>(url, 'POST', draft));
                drafts.delete(key);
              }}
            />
          ) : (
            <p className="dlg-hint">
              {i18n.t(
                kind === 'filament' || kind === 'spool'
                  ? 'You don’t have permission to comment on filaments and spools.'
                  : 'Only people who printed this file can comment on it.'
              )}
            </p>
          )}
          <CommentList
            thread={thread}
            kind={kind}
            save={async (comment, draft) => {
              await api(`/api/comments/${comment}`, 'PATCH', draft);
              await load();
            }}
            remove={async (comment) => {
              const sure = await askConfirm({
                title: i18n.t('Delete this comment?'),
                message: i18n.t('Its photos are deleted too. This can’t be undone.'),
                action: i18n.t('Delete'),
                danger: true,
              });
              if (sure) attempt(api(`/api/comments/${comment.id}`, 'DELETE').then(load));
            }}
          />
        </>
      )}
    </section>
  );
}
