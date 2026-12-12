"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FileText, Lock, Paperclip, Send, X } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useNotify } from "@/components/Notify";
import { errorText } from "@/lib/format";
import { SUPPORT_BUCKET, fileProblem, uploadSupportFiles, type TicketMessage } from "@/lib/support";

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** Opens a private file for 5 minutes. */
function FileLink({ path }: { path: string }) {
  const supabase = supabaseBrowser();
  const [url, setUrl] = useState<string | null>(null);
  const isPdf = path.endsWith(".pdf");
  useEffect(() => {
    let alive = true;
    supabase.storage
      .from(SUPPORT_BUCKET)
      .createSignedUrl(path, 300)
      .then(({ data }) => alive && setUrl(data?.signedUrl ?? null));
    return () => {
      alive = false;
    };
  }, [supabase, path]);
  if (!url) return <span className="size-24 rounded-xl bg-track animate-pulse" aria-label="Loading file" />;
  return (
    <a href={url} target="_blank" rel="noreferrer" className="block">
      {isPdf ? (
        <span className="h-24 px-4 rounded-xl bg-white/70 ring-1 ring-black/5 flex items-center gap-2 text-sm font-semibold">
          <FileText size={18} aria-hidden /> PDF
        </span>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="Attached screenshot" className="size-24 rounded-xl object-cover ring-1 ring-black/5" />
      )}
    </a>
  );
}

/**
 * The conversation on one request. Used on the business's Help screen and in Control Center.
 * side = who is reading: replies from the other side show on the left.
 */
export function Thread({
  ticketId,
  restaurantId,
  side,
  closed,
  onChanged,
}: {
  ticketId: number;
  restaurantId: string;
  side: "client" | "support";
  closed?: boolean;
  onChanged?: () => void;
}) {
  const supabase = supabaseBrowser();
  const { toast } = useNotify();
  const [msgs, setMsgs] = useState<TicketMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [internal, setInternal] = useState(false);
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLLIElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("support_messages").select("*").eq("ticket_id", ticketId).order("id");
    if (error) toast(errorText(error), "error");
    setMsgs((data ?? []) as TicketMessage[]);
    setLoading(false);
    supabase.rpc("support_seen", { p_ticket: ticketId }).then(() => onChanged?.());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, ticketId, toast]);

  useEffect(() => {
    load();
    const ch = supabase
      .channel(`support-thread-${ticketId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "support_messages", filter: `ticket_id=eq.${ticketId}` }, load)
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [supabase, ticketId, load]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [msgs.length]);

  function addFiles(list: FileList | null) {
    if (!list) return;
    const next = [...files];
    for (const f of Array.from(list)) {
      const p = fileProblem(f);
      if (p) {
        toast(p, "error");
        continue;
      }
      if (next.length < 4) next.push(f);
    }
    setFiles(next);
    if (fileRef.current) fileRef.current.value = "";
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim() && files.length === 0) return;
    setBusy(true);
    try {
      const paths = await uploadSupportFiles(supabase, restaurantId, files);
      const { error } = await supabase.rpc("support_reply", { p_ticket: ticketId, p_body: body.trim(), p_files: paths, p_internal: side === "support" && internal });
      if (error) throw error;
      setBody("");
      setFiles([]);
      setInternal(false);
      await load();
      onChanged?.();
    } catch (err) {
      toast(errorText(err), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <ol className="flex flex-col gap-3" aria-label="Messages">
        {loading && <li className="text-muted text-sm">Loading…</li>}
        {msgs.map((m) => {
          const mine = side === "support" ? m.from_support : !m.from_support;
          const tone = m.internal
            ? "bg-[#FFF8DB] text-[#5C4A06] ring-1 ring-[#F2D675]"
            : mine
              ? "bg-ink text-white"
              : "bg-white text-ink";
          return (
            <li key={m.id} className={`flex flex-col gap-1 max-w-[88%] ${mine ? "self-end items-end" : "self-start items-start"}`}>
              <span className="text-[11px] text-muted px-1">
                {m.internal && (
                  <span className="inline-flex items-center gap-1 font-bold text-[#8A6D00] mr-1">
                    <Lock size={11} aria-hidden /> Internal note ·
                  </span>
                )}
                {m.from_support ? (side === "client" ? "Malabar Code support" : `${m.author_name} (support)`) : m.author_name} · {when(m.created_at)}
              </span>
              {m.body && <div className={`rounded-2xl px-4 py-2.5 whitespace-pre-wrap break-words text-[15px] leading-relaxed ${tone}`}>{m.body}</div>}
              {m.files.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {m.files.map((f) => (
                    <FileLink key={f} path={f} />
                  ))}
                </div>
              )}
            </li>
          );
        })}
        <li ref={endRef} aria-hidden className="h-0" />
      </ol>

      <form onSubmit={send} className={`rounded-[20px] p-3 flex flex-col gap-2 ${internal ? "bg-[#FFF8DB]" : "bg-white"}`}>
        {closed && side === "client" && <p className="text-xs text-muted">This request is solved. Writing again opens it.</p>}
        <label className="sr-only" htmlFor={`reply-${ticketId}`}>
          Your message
        </label>
        <textarea
          id={`reply-${ticketId}`}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={3}
          maxLength={4000}
          placeholder={internal ? "Note for the support team only" : side === "support" ? "Reply to the business" : "Write your message"}
          className="w-full resize-y bg-transparent outline-none text-[15px] min-h-16"
        />
        {files.length > 0 && (
          <ul className="flex flex-wrap gap-2">
            {files.map((f, i) => (
              <li key={i} className="flex items-center gap-1 rounded-full bg-sand pl-3 pr-1 h-8 text-xs font-semibold max-w-56">
                <span className="truncate">{f.name}</span>
                <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))} className="size-6 grid place-items-center rounded-full hover:bg-white">
                  <X size={12} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex items-center gap-2">
          <input ref={fileRef} type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => addFiles(e.target.files)} />
          <button type="button" onClick={() => fileRef.current?.click()} disabled={files.length >= 4} className="h-10 px-3 rounded-full bg-sand text-sm font-semibold flex items-center gap-1.5 disabled:opacity-50">
            <Paperclip size={15} aria-hidden /> Photo
          </button>
          {side === "support" && (
            <label className="h-10 px-3 rounded-full bg-sand text-sm font-semibold flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} className="size-4 accent-[#B8860B]" />
              Internal note
            </label>
          )}
          <button disabled={busy || (!body.trim() && files.length === 0)} className="ml-auto h-10 px-4 rounded-full bg-ink text-white text-sm font-bold flex items-center gap-1.5 disabled:opacity-40">
            <Send size={15} aria-hidden /> {busy ? "Sending…" : internal ? "Save note" : "Send"}
          </button>
        </div>
      </form>
    </div>
  );
}
