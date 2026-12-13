"use client";

import { useState } from "react";
import { FileSpreadsheet, FileText, Printer } from "lucide-react";
import { useNotify } from "@/components/Notify";
import { csvLine, downloadText } from "@/lib/csv";
import { downloadBlob, xlsxBlob, type Cell } from "@/lib/xlsx";

/** PDF (print → Save as PDF), Excel (.xlsx) and CSV of the same rows. */
export function DownloadBar({ name, rows }: { name: string; rows: () => Promise<Cell[][]> | Cell[][] }) {
  const { toast } = useNotify();
  const [busy, setBusy] = useState("");
  async function run(kind: "pdf" | "xlsx" | "csv") {
    setBusy(kind);
    try {
      if (kind === "pdf") {
        toast("Choose “Save as PDF” as the printer to keep a PDF.", "info", { title: "Print or save as PDF" });
        window.setTimeout(() => window.print(), 300);
      } else {
        const r = await rows();
        if (kind === "xlsx") downloadBlob(`${name}.xlsx`, xlsxBlob(r));
        else downloadText(`${name}.csv`, r.map((x) => csvLine(x)).join("\n"));
        toast(`${name}.${kind} downloaded`, "ok", { title: kind === "xlsx" ? "Excel file ready" : "CSV file ready" });
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not make the file", "error", { title: "Download failed" });
    } finally {
      setBusy("");
    }
  }
  const btn = "h-12 px-4 rounded-2xl font-bold text-sm flex items-center justify-center gap-2 mc-tap disabled:opacity-50";
  return (
    <div className="no-print grid grid-cols-3 gap-2 sm:flex sm:flex-wrap">
      <button disabled={Boolean(busy)} onClick={() => run("pdf")} className={`${btn} bg-sidebar text-white`}>
        <Printer size={17} aria-hidden /> PDF
      </button>
      <button disabled={Boolean(busy)} onClick={() => run("xlsx")} className={`${btn} bg-[#ECFDF3] text-[#15803D] border border-[#BBF7D0]`}>
        <FileSpreadsheet size={17} aria-hidden /> {busy === "xlsx" ? "…" : "Excel"}
      </button>
      <button disabled={Boolean(busy)} onClick={() => run("csv")} className={`${btn} bg-white border border-line`}>
        <FileText size={17} aria-hidden /> {busy === "csv" ? "…" : "CSV"}
      </button>
    </div>
  );
}
