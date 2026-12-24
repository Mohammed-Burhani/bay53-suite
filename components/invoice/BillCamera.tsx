"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { captureBillPhoto, openBillCamera } from "@/lib/invoices/bill-camera";

export function BillCamera({ onCapture, onBack, onFallback }: {
  onCapture: (photo: File) => void;
  onBack: () => void;
  onFallback: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const [taking, setTaking] = useState(false);
  const [error, setError] = useState("");
  const [captureError, setCaptureError] = useState("");

  useEffect(() => {
    const player = video.current!;
    const controller = new AbortController();
    const { signal } = controller;
    const fail = (message: string) => {
      if (signal.aborted) return;
      controller.abort();
      setError(message);
    };
    const interrupted = () => fail("Camera stopped. Go back to reopen it or choose a photo.");
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) interrupted();
    }, { signal });
    window.addEventListener("pagehide", interrupted, { signal });
    const timer = window.setTimeout(() => fail("Camera timed out. Go back to try again or choose a photo."), 30000);
    signal.addEventListener("abort", () => window.clearTimeout(timer), { once: true });
    // Only request a stream for the active mount, including in React Strict Mode.
    void Promise.resolve().then(async () => {
      if (signal.aborted) return;
      try {
        await openBillCamera(player, signal);
        if (signal.aborted) return;
        window.clearTimeout(timer);
        const stream = player.srcObject as MediaStream;
        stream.addEventListener("inactive", interrupted, { signal });
        setReady(true);
      } catch (cause) {
        fail(cause instanceof DOMException && cause.name === "NotAllowedError"
          ? "Camera access is blocked. Allow camera access in your browser or choose a photo."
          : "Could not start the camera. Check that it’s connected and available, or choose a photo.");
      }
    });
    return () => controller.abort();
  }, []);

  async function takePhoto() {
    const player = video.current;
    if (!player || !ready || taking) return;
    setTaking(true);
    setCaptureError("");
    try {
      const photo = await captureBillPhoto(player);
      if (video.current === player && player.srcObject) onCapture(photo);
    } catch (cause) {
      setCaptureError(cause instanceof Error ? cause.message : "Could not capture this photo.");
    } finally {
      setTaking(false);
    }
  }

  return <div className="space-y-3 overflow-y-auto p-4">
    <div className={error ? "hidden" : "relative overflow-hidden rounded-lg bg-black"}>
      <video ref={video} muted playsInline aria-label="Live bill preview" className="h-[54dvh] w-full object-contain" />
      {!ready && <div role="status" className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-white">
        <Loader2 className="size-4 animate-spin" />Starting camera…
      </div>}
    </div>
    {error || captureError ? <p role="alert" className="text-sm text-destructive">{error || captureError}</p>
      : <p className="text-center text-sm text-muted-foreground">Fit all four corners of one bill in the frame.</p>}
    <div className="flex flex-wrap items-center justify-between gap-2">
      <Button type="button" variant="outline" onClick={onBack}>Back</Button>
      {error ? <Button type="button" onClick={onFallback}>Choose a photo</Button>
        : <Button type="button" disabled={!ready || taking} onClick={takePhoto}>
          {taking ? <Loader2 className="animate-spin" /> : <Camera />}Take photo
        </Button>}
    </div>
  </div>;
}
