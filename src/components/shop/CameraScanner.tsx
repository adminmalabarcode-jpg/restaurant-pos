"use client";

import { useEffect, useRef, useState } from "react";
import { Flashlight, Keyboard, X } from "lucide-react";

type Detector = { detect: (src: HTMLVideoElement) => Promise<{ rawValue: string }[]> };

/** Short beep when a code is read (no sound file needed). */
export function beep(ok = true) {
  try {
    const Ctx = (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext);
    const ctx = new Ctx();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = ok ? 1320 : 330;
    g.gain.value = 0.12;
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + (ok ? 0.09 : 0.25));
    o.onended = () => ctx.close();
  } catch {
    /* no sound on this device */
  }
  try {
    navigator.vibrate?.(ok ? 40 : [60, 40, 60]);
  } catch {
    /* no vibration */
  }
}

/**
 * The phone camera as a barcode scanner. Uses the browser's own barcode reader where there is one
 * (Chrome on Android), and a small reader loaded on demand everywhere else (iPhone).
 * Calls onCode for every new code; the same code again within 1.5 s is ignored.
 */
export function CameraScanner({ onCode, hint, onClose, onType, flashOk }: { onCode: (code: string) => void; hint: string; onClose?: () => void; onType?: () => void; flashOk?: number }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState("");
  const [torch, setTorch] = useState(false);
  const [flash, setFlash] = useState(0);
  const last = useRef<{ code: string; at: number }>({ code: "", at: 0 });
  const stream = useRef<MediaStream | null>(null);
  const cb = useRef(onCode);
  cb.current = onCode;

  useEffect(() => {
    if (flashOk) setFlash(flashOk);
  }, [flashOk]);

  useEffect(() => {
    let alive = true;
    let stopZxing: (() => void) | null = null;
    let timer = 0;
    const seen = (code: string) => {
      const now = Date.now();
      if (code === last.current.code && now - last.current.at < 1500) return;
      last.current = { code, at: now };
      cb.current(code);
    };
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser cannot use the camera. Type the code instead.");
        const W = window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector };
        if (W.BarcodeDetector) {
          const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 } }, audio: false });
          if (!alive) return s.getTracks().forEach((t) => t.stop());
          stream.current = s;
          if (video.current) {
            video.current.srcObject = s;
            await video.current.play();
          }
          const det = new W.BarcodeDetector({ formats: ["ean_13", "ean_8", "code_128", "code_39", "upc_a", "upc_e", "qr_code"] });
          const loop = async () => {
            if (!alive || !video.current) return;
            try {
              const r = await det.detect(video.current);
              if (r[0]?.rawValue) seen(r[0].rawValue.trim());
            } catch {
              /* frame not ready */
            }
            timer = window.setTimeout(loop, 180);
          };
          loop();
        } else {
          const { BrowserMultiFormatReader } = await import("@zxing/browser");
          const reader = new BrowserMultiFormatReader();
          if (!video.current || !alive) return;
          const controls = await reader.decodeFromConstraints({ video: { facingMode: "environment" }, audio: false }, video.current, (res) => {
            if (res) seen(res.getText().trim());
          });
          stopZxing = () => controls.stop();
          stream.current = (video.current.srcObject as MediaStream) ?? null;
        }
      } catch (e) {
        const m = e instanceof Error ? e.message : String(e);
        setError(/denied|NotAllowed|Permission/i.test(m) ? "Camera blocked. Allow the camera for this site in your browser settings, or type the code." : m || "Could not start the camera.");
      }
    })();
    return () => {
      alive = false;
      window.clearTimeout(timer);
      stopZxing?.();
      stream.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  async function toggleTorch() {
    const track = stream.current?.getVideoTracks()[0];
    if (!track) return;
    try {
      await track.applyConstraints({ advanced: [{ torch: !torch } as unknown as MediaTrackConstraintSet] });
      setTorch(!torch);
    } catch {
      setError("This phone does not let the app use its torch.");
    }
  }

  return (
    <div className="relative h-[300px] md:h-[340px] bg-[#0E0C0A] overflow-hidden rounded-b-[28px] md:rounded-[28px]">
      <video ref={video} playsInline muted className="absolute inset-0 size-full object-cover opacity-90" />
      <div aria-hidden className="absolute inset-0 bg-[radial-gradient(120%_80%_at_50%_45%,transparent_0%,rgba(14,12,10,.65)_70%)]" />
      <div className="absolute left-4 right-4 top-4 flex justify-between items-center text-[#F3ECE3]">
        <b className="text-base">Scan</b>
        <span className="flex gap-2">
          <button type="button" aria-label={torch ? "Torch off" : "Torch on"} onClick={toggleTorch} className="size-10 rounded-full bg-white/15 grid place-items-center mc-tap">
            <Flashlight size={18} aria-hidden />
          </button>
          {onType && (
            <button type="button" aria-label="Type the code" onClick={onType} className="size-10 rounded-full bg-white/15 grid place-items-center mc-tap">
              <Keyboard size={18} aria-hidden />
            </button>
          )}
          {onClose && (
            <button type="button" aria-label="Close camera" onClick={onClose} className="size-10 rounded-full bg-white/15 grid place-items-center mc-tap">
              <X size={18} aria-hidden />
            </button>
          )}
        </span>
      </div>
      <div className={`absolute left-[12%] right-[12%] top-[26%] h-[44%] rounded-[22px] border-[3px] transition-colors ${flash ? "border-[#22C55E]" : "border-[#FDBA74]/80"}`}>
        <span aria-hidden className="absolute left-[8%] right-[8%] h-0.5 bg-bright shadow-[0_0_16px_#F97316] animate-[mc-scan_2s_ease-in-out_infinite]" />
        {flash > 0 && <span key={flash} aria-hidden className="absolute inset-0 rounded-[18px] bg-[#22C55E] animate-[mc-flashout_.6s_ease_both]" />}
      </div>
      <p role="status" className="absolute left-4 right-4 bottom-12 text-center text-[13px] font-bold text-[#CFC4B6]">
        {error || hint}
      </p>
    </div>
  );
}
