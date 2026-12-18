"use client";
import { useId, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import PixelSprite from "./PixelSprite";
import { CloseIcon } from "./Icons";
import { usePostcards } from "@/hooks/usePostcards";
import { useModalAccessibility } from "@/hooks/useModalAccessibility";
import { ENVELOPE, ENVELOPE_PALETTE } from "@/lib/uiSprites";
import {
  POSTCARD_MAX_CHARACTERS,
  POSTCARD_MAX_LINES,
  POSTCARD_STAMPS,
  STAMP_IDS,
  normalizePostcardMessage,
  postcardMessageProblem,
  type Postcard,
  type PostcardStamp,
} from "@/lib/postcards";
import type { Profile } from "@/lib/types";

type Props = {
  userId: string;
  friends: Profile[];
  friendsLoaded: boolean;
  friendsError: string | null;
  onOpenFriends: () => void;
};
type Mail = ReturnType<typeof usePostcards>;

const control = "min-h-11 rounded-lg border border-line bg-raise px-3 py-2 text-xs font-semibold text-ink hover:border-accent disabled:opacity-50";
const sentAt = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export default function PostcardMailbox(props: Props) {
  const mail = usePostcards(props.userId);
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" aria-haspopup="dialog"
      aria-label={mail.unread ? `Postcards, ${mail.unread} unopened` : "Postcards"}
      onClick={() => { setOpen(true); void mail.refresh(); }}
      className="relative inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-muted hover:bg-raise hover:text-ink transition-colors">
      <span className="relative">
        <PixelSprite map={ENVELOPE} palette={ENVELOPE_PALETTE} scale={2} />
        {mail.unread > 0 && <span aria-hidden="true"
          className="absolute -right-2.5 -top-2.5 min-w-4 h-4 rounded-full bg-accent px-1 text-center text-[10px] font-bold leading-4 text-bg">
          {mail.unread > 9 ? "9+" : mail.unread}
        </span>}
      </span>
      <span className="hidden sm:inline">Postcards</span>
    </button>
    {/* The top bar's backdrop blur would trap a fixed dialog inside it. */}
    {open && createPortal(<PostcardDialog {...props} mail={mail} onClose={() => setOpen(false)} />, document.body)}
  </>;
}

function PostcardDialog({ mail, onClose, ...props }: Props & { mail: Mail; onClose: () => void }) {
  const dialogRef = useModalAccessibility<HTMLDivElement>(true, onClose);
  const [view, setView] = useState<"inbox" | "write">("inbox");
  const titleId = useId();
  const friendName = (id: string) => {
    const friend = props.friends.find(row => row.id === id);
    return friend?.display_name ?? friend?.username ?? "A friend";
  };
  const tab = "min-h-11 flex-1 border-b-2 border-transparent text-sm font-semibold text-muted hover:text-ink aria-pressed:border-accent aria-pressed:text-accent";
  return <div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center sm:p-4">
    <button type="button" tabIndex={-1} aria-label="Close postcards" className="absolute inset-0 bg-black/60" onClick={onClose} />
    <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={titleId}
      className="relative flex max-h-[90dvh] w-full max-w-md flex-col rounded-t-2xl border border-line bg-surface shadow-2xl sm:rounded-2xl">
      <div className="flex items-start justify-between gap-2 pl-[calc(1.25rem+env(safe-area-inset-left))] pr-[calc(0.75rem+env(safe-area-inset-right))] pt-4">
        <div className="min-w-0 pt-1">
          <h2 id={titleId} className="font-display text-2xl text-ink">Postcards</h2>
          <p className="mt-1 text-sm text-muted">Short notes for your friends. Only the friend you choose can read a card.</p>
        </div>
        <button type="button" data-autofocus aria-label="Close" onClick={onClose}
          className="flex h-11 w-11 shrink-0 items-center justify-center text-faint hover:text-ink">
          <CloseIcon className="h-5 w-5" />
        </button>
      </div>
      <div role="group" aria-label="Postcard views" className="mt-2 flex border-b border-line px-5">
        <button type="button" aria-pressed={view === "inbox"} onClick={() => setView("inbox")} className={tab}>
          Inbox{mail.unread ? ` (${mail.unread} new)` : ""}
        </button>
        <button type="button" aria-pressed={view === "write"} onClick={() => setView("write")} className={tab}>Write</button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pl-[calc(1.25rem+env(safe-area-inset-left))] pr-[calc(1.25rem+env(safe-area-inset-right))] pt-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
        <div hidden={view !== "inbox"}><Inbox mail={mail} friendName={friendName} onWrite={() => setView("write")} /></div>
        {/* Stays mounted so switching views keeps the draft. */}
        <div hidden={view !== "write"}>
          <Compose {...props} mail={mail} friendName={friendName}
            onOpenFriends={() => { onClose(); props.onOpenFriends(); }} />
        </div>
      </div>
    </div>
  </div>;
}

function Inbox({ mail, friendName, onWrite }: { mail: Mail; friendName: (id: string) => string; onWrite: () => void }) {
  const items = useRef(new Map<string, HTMLElement>());
  const writeButton = useRef<HTMLButtonElement>(null);
  const [notice, setNotice] = useState("");
  const cards = mail.postcards;

  async function open(card: Postcard) {
    setNotice("");
    if (await mail.open(card)) items.current.get(card.id)?.focus();
  }
  async function dismiss(card: Postcard) {
    setNotice("");
    const index = cards?.findIndex(item => item.id === card.id) ?? -1;
    const neighbour = cards?.[index + 1] ?? cards?.[index - 1];
    if (!await mail.dismiss(card)) return;
    setNotice("Postcard dismissed.");
    // Keep focus inside the dialog once the dismissed card's buttons are gone.
    requestAnimationFrame(() => (neighbour ? items.current.get(neighbour.id) : writeButton.current)?.focus());
  }

  if (!cards) {
    return mail.loadError
      ? <div role="alert" className="space-y-3">
          <p className="text-sm text-danger">Couldn&apos;t load your postcards. Check your connection and try again.</p>
          <button type="button" className={control} onClick={() => void mail.refresh()}>Retry</button>
        </div>
      : <p role="status" className="text-sm text-muted">Loading postcards…</p>;
  }
  return <div className="space-y-3">
    {mail.loadError && <div role="alert" className="flex flex-wrap items-center gap-2">
      <p className="text-xs text-danger">Couldn&apos;t refresh. Showing the postcards loaded earlier.</p>
      <button type="button" className={control} onClick={() => void mail.refresh()}>Retry</button>
    </div>}
    {mail.inboxError && <p role="alert" className="text-sm text-danger">{mail.inboxError}</p>}
    <p role="status" className="sr-only">{notice}</p>
    {cards.length === 0
      ? <div className="space-y-3 rounded-xl border border-dashed border-line p-4">
          <p className="text-sm text-muted">No postcards right now. When a friend sends you one, it waits here until you dismiss it.</p>
          <button ref={writeButton} type="button" className={control} onClick={onWrite}>Write a postcard</button>
        </div>
      : <ul className="space-y-3">
          {cards.map(card => {
            const from = friendName(card.sender_id);
            const stamp = POSTCARD_STAMPS[card.stamp];
            return <li key={card.id}>
              <article tabIndex={-1} aria-label={`Postcard from ${from}`}
                ref={element => { if (element) items.current.set(card.id, element); else items.current.delete(card.id); }}
                className="relative rounded-xl border border-line bg-bg p-4 pr-16 outline-none focus-visible:ring-2 focus-visible:ring-accent">
                <PixelSprite map={stamp.map} palette={stamp.palette} scale={3} className="absolute right-3 top-3" />
                <h3 className="break-words text-sm font-semibold text-ink">From {from}</h3>
                <p className="text-xs text-muted">
                  <time dateTime={card.created_at}>{sentAt.format(new Date(card.created_at))}</time> · {stamp.label} stamp
                </p>
                {card.read_at
                  ? <p className="mt-3 whitespace-pre-line break-words text-sm text-ink">{card.message}</p>
                  : <p className="mt-3 text-sm text-muted">Sealed. Open it to read.</p>}
                <div className="mt-3 flex flex-wrap gap-2">
                  {!card.read_at && <button type="button" className={control} disabled={mail.busy}
                    aria-label={`Open postcard from ${from}`} onClick={() => void open(card)}>Open</button>}
                  <button type="button" className={control} disabled={mail.busy}
                    aria-label={`Dismiss postcard from ${from}`} onClick={() => void dismiss(card)}>Dismiss</button>
                </div>
              </article>
            </li>;
          })}
        </ul>}
    {cards.length >= 50 && <p className="text-xs text-faint">Showing your 50 newest postcards. Dismiss some to see older ones.</p>}
  </div>;
}

function Compose({ friends, friendsLoaded, friendsError, onOpenFriends, mail, friendName }:
  Omit<Props, "userId"> & { mail: Mail; friendName: (id: string) => string }) {
  const [friendId, setFriendId] = useState("");
  const [stamp, setStamp] = useState<PostcardStamp>("heart");
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState("");
  // One request ID per draft: retrying the same draft cannot send it twice.
  const request = useRef<{ key: string; id: string } | null>(null);
  const counterId = useId();
  const recipient = friends.some(friend => friend.id === friendId) ? friendId : friends[0]?.id ?? "";
  const message = normalizePostcardMessage(text);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSentTo("");
    const issue = postcardMessageProblem(message);
    setProblem(issue);
    if (issue || !recipient) return;
    const key = JSON.stringify([recipient, stamp, message]);
    if (request.current?.key !== key) request.current = { key, id: crypto.randomUUID() };
    if (await mail.send({ id: request.current.id, recipientId: recipient, stamp, message })) {
      request.current = null;
      setText("");
      setSentTo(friendName(recipient));
    }
  }

  if (friendsError) return <p className="text-sm text-muted">Friends are unavailable right now, so postcards can&apos;t be sent. Try again later.</p>;
  if (!friendsLoaded) return <p role="status" className="text-sm text-muted">Loading friends…</p>;
  if (!friends.length) {
    return <div className="space-y-3">
      <p className="text-sm text-muted">Postcards go to accepted friends. Add a friend first.</p>
      <button type="button" className={control} onClick={onOpenFriends}>Find friends</button>
    </div>;
  }
  return <form noValidate onSubmit={submit} className="space-y-4">
    <label className="block text-xs font-semibold text-muted">To
      <select className="mt-1 block min-h-11 w-full rounded-lg border border-line bg-raise px-3 text-sm text-ink"
        value={recipient} disabled={mail.busy} onChange={event => { setFriendId(event.target.value); setSentTo(""); }}>
        {friends.map(friend => <option key={friend.id} value={friend.id}>{friendName(friend.id)}</option>)}
      </select>
    </label>
    <fieldset>
      <legend className="text-xs font-semibold text-muted">Stamp</legend>
      <div className="mt-1 grid grid-cols-4 gap-2">
        {STAMP_IDS.map(id => <label key={id} className="cursor-pointer">
          <input type="radio" name="postcard-stamp" value={id} checked={stamp === id} disabled={mail.busy}
            onChange={() => setStamp(id)} className="peer sr-only" />
          <span className="flex min-h-11 flex-col items-center gap-1 rounded-lg border-2 border-line bg-bg px-1 py-2 text-[11px] font-semibold text-muted peer-checked:border-accent peer-checked:text-ink peer-focus-visible:ring-2 peer-focus-visible:ring-accent">
            <PixelSprite map={POSTCARD_STAMPS[id].map} palette={POSTCARD_STAMPS[id].palette} scale={3} />
            {POSTCARD_STAMPS[id].label}
          </span>
        </label>)}
      </div>
    </fieldset>
    <label className="block text-xs font-semibold text-muted">Message
      <textarea rows={4} value={text} disabled={mail.busy} aria-describedby={counterId}
        onChange={event => { setText(event.target.value); setProblem(null); setSentTo(""); }}
        className="mt-1 block w-full resize-y rounded-lg border border-line bg-raise px-3 py-2 text-sm text-ink" />
    </label>
    <p id={counterId} className="text-xs text-faint">
      {[...message].length}/{POSTCARD_MAX_CHARACTERS} characters, up to {POSTCARD_MAX_LINES} lines. Plain text only.
    </p>
    {problem && <p role="alert" className="text-sm text-danger">{problem}</p>}
    {mail.sendError && <p role="alert" className="text-sm text-danger">{mail.sendError}</p>}
    {sentTo && <p role="status" className="text-sm text-accent">Postcard sent to {sentTo}.</p>}
    <button type="submit" disabled={mail.busy}
      className="min-h-11 w-full rounded-lg bg-accent px-4 py-2 text-sm font-bold text-bg disabled:opacity-50">
      {mail.busy ? "Working…" : "Send postcard"}
    </button>
  </form>;
}
