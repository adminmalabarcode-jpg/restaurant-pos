"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, CheckCircle2, RotateCcw, Star } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { Thread } from "@/components/support/Thread";
import { errorText } from "@/lib/format";
import { STATUS, categoryLabel, type Ticket } from "@/lib/support";

export default function HelpTicketPage() {
  const supabase = supabaseBrowser();
  const { id } = useParams<{ id: string }>();
  const ticketId = Number(id);
  const { restaurant } = useStaff();
  const { toast } = useNotify();
  const [t, setT] = useState<Ticket | null>(null);
  const [missing, setMissing] = useState(false);
  const [rating, setRating] = useState(0);
  const [asking, setAsking] = useState(false);

  const load = useCallback(async () => {
    const { data } = await supabase.from("support_tickets").select("*").eq("id", ticketId).eq("restaurant_id", restaurant.id).maybeSingle();
    if (!data) setMissing(true);
    setT(data as Ticket | null);
  }, [supabase, ticketId, restaurant.id]);

  useEffect(() => {
    load();
    const ch = supabase
      .channel(`help-ticket-${ticketId}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "support_tickets", filter: `id=eq.${ticketId}` }, load)
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [supabase, ticketId, load]);

  async function close(reopen = false) {
    const { error } = await supabase.rpc("support_client_close", { p_ticket: ticketId, p_rating: rating || null, p_reopen: reopen });
    if (error) return toast(errorText(error), "error");
    toast(reopen ? "Opened again." : "Thanks! Marked as solved.");
    setAsking(false);
    load();
  }

  if (missing) {
    return (
      <div className="p-6 text-center text-muted">
        Request not found. <Link href="/help" className="underline">Back to Help</Link>
      </div>
    );
  }
  if (!t) return <p className="p-6 text-muted">Loading…</p>;

  return (
    <div className="px-4 md:px-6 pt-4 md:pt-2 pb-8 flex flex-col gap-4 max-w-3xl w-full mx-auto">
      <Link href="/help" className="self-start h-10 px-3 -ml-3 rounded-full flex items-center gap-1.5 text-sm font-semibold text-muted hover:bg-white">
        <ArrowLeft size={16} aria-hidden /> All requests
      </Link>
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-0">
          <div className="text-xs text-muted font-semibold">
            #{t.id} · {categoryLabel(t.category)}
            {t.priority === "urgent" ? " · Urgent" : ""}
          </div>
          <h1 className="font-display text-xl md:text-2xl font-bold break-words">{t.subject}</h1>
        </div>
        <span className={`text-xs font-bold rounded-full px-3 py-1.5 ${STATUS[t.status].cls}`}>{STATUS[t.status].client}</span>
      </div>

      {t.status === "resolved" ? (
        <div className="rounded-[20px] bg-[#E7F6EC] text-[#16743A] px-4 py-3 flex flex-wrap items-center gap-3 text-sm">
          <CheckCircle2 size={18} aria-hidden />
          <span className="flex-1">
            Solved{t.rating ? ` · you rated ${t.rating}/5` : ""}. Still not working?
          </span>
          <button onClick={() => close(true)} className="h-9 px-3 rounded-full bg-white font-bold flex items-center gap-1.5">
            <RotateCcw size={14} aria-hidden /> Open again
          </button>
        </div>
      ) : asking ? (
        <div className="rounded-[20px] bg-white px-4 py-3 flex flex-col gap-2">
          <span className="text-sm font-semibold">How was the help? (optional)</span>
          <div className="flex gap-1" role="radiogroup" aria-label="Rating">
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} role="radio" aria-checked={rating === n} aria-label={`${n} of 5`} onClick={() => setRating(n)} className="size-10 grid place-items-center rounded-full hover:bg-sand">
                <Star size={22} className={n <= rating ? "fill-[#F5B301] text-[#F5B301]" : "text-muted"} />
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <button onClick={() => close(false)} className="h-10 px-4 rounded-full bg-ok text-white font-bold text-sm">
              Mark solved
            </button>
            <button onClick={() => setAsking(false)} className="h-10 px-4 rounded-full bg-sand font-bold text-sm">
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button onClick={() => setAsking(true)} className="self-start h-10 px-4 rounded-full bg-white font-bold text-sm flex items-center gap-1.5">
          <CheckCircle2 size={15} aria-hidden /> It is working now
        </button>
      )}

      <Thread ticketId={t.id} restaurantId={restaurant.id} side="client" closed={t.status === "resolved"} />
    </div>
  );
}
