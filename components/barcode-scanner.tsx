"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BrowserCodeReader, BrowserMultiFormatReader, type IScannerControls } from "@zxing/browser";
import { Camera, ImageUp, ScanLine } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

type BarcodeScannerProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDetected: (code: string) => void;
};

function readableScanError(): string {
  return "Gambar tidak dapat dipindai. Gunakan foto barcode yang jelas atau masukkan kode manual.";
}

function stopTracks(stream: MediaStream | null): void {
  stream?.getTracks().forEach((track) => track.stop());
}

export function BarcodeScanner({ open, onOpenChange, onDetected }: BarcodeScannerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [videoElement, setVideoElement] = useState<HTMLVideoElement | null>(null);
  const readerRef = useRef<BrowserMultiFormatReader | null>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const generationRef = useRef(0);
  const onDetectedRef = useRef(onDetected);
  const onOpenChangeRef = useRef(onOpenChange);
  const [manual, setManual] = useState("");
  const [status, setStatus] = useState<string | null>(null);

  const captureVideo = useCallback((node: HTMLVideoElement | null): void => {
    videoRef.current = node;
    setVideoElement(node);
  }, []);

  useEffect(() => {
    onDetectedRef.current = onDetected;
  }, [onDetected]);
  useEffect(() => {
    onOpenChangeRef.current = onOpenChange;
  }, [onOpenChange]);

  const stopResources = useCallback((): void => {
    // Invalidate late camera/image promises before releasing their resources.
    generationRef.current += 1;
    controlsRef.current?.stop();
    controlsRef.current = null;
    stopTracks(streamRef.current);
    streamRef.current = null;

    const video = videoRef.current;
    if (video) {
      stopTracks(video.srcObject instanceof MediaStream ? video.srcObject : null);
      video.pause();
      BrowserCodeReader.cleanVideoSource(video);
      try {
        video.load();
      } catch {
        // A detached video element may reject load(); its source is already clean.
      }
    }

    // ZXing tracks streams internally; clear that tracker after stopping our stream.
    BrowserCodeReader.releaseAllStreams();
    readerRef.current = null;
  }, []);

  const closeScanner = useCallback((): void => {
    stopResources();
    setManual("");
    setStatus(null);
    onOpenChangeRef.current(false);
  }, [stopResources]);

  const acceptCode = useCallback((code: string): void => {
    const normalized = code.trim();
    if (!normalized) return;
    onDetectedRef.current(normalized);
    closeScanner();
  }, [closeScanner]);

  useEffect(() => {
    if (!open) {
      stopResources();
      return undefined;
    }

    const session = generationRef.current;
    let cancelled = false;
    const active = () => !cancelled && generationRef.current === session;
    const reader = new BrowserMultiFormatReader(undefined, {
      delayBetweenScanSuccess: 500,
      delayBetweenScanAttempts: 300,
      tryPlayVideoTimeout: 5_000,
    });
    readerRef.current = reader;

    async function startCamera(): Promise<void> {
      if (!navigator.mediaDevices?.getUserMedia) {
        setStatus("Kamera tidak didukung di browser ini. Gunakan kode manual atau unggah gambar.");
        return;
      }
      const video = videoElement;
      if (!video) return;
      try {
        const controls = await reader.decodeFromConstraints(
          { video: { facingMode: { ideal: "environment" } }, audio: false },
          video,
          (result, _error, callbackControls) => {
            if (!active() || !result) return;
            callbackControls.stop();
            acceptCode(result.getText());
          },
        );
        if (!active()) {
          controls.stop();
          return;
        }
        controlsRef.current = controls;
        streamRef.current = video.srcObject instanceof MediaStream ? video.srcObject : null;
      } catch {
        if (active()) {
          setStatus("Kamera tidak dapat diakses. Izinkan kamera atau gunakan kode manual.");
          stopResources();
        }
      }
    }

    void startCamera();
    return () => {
      cancelled = true;
      stopResources();
    };
  }, [open, videoElement, acceptCode, stopResources]);

  async function scanImage(file: File): Promise<void> {
    stopResources();
    const session = generationRef.current;
    setStatus(null);
    let bitmap: ImageBitmap | null = null;
    const reader = new BrowserMultiFormatReader();
    readerRef.current = reader;
    try {
      bitmap = await createImageBitmap(file);
      if (generationRef.current !== session) return;
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas unavailable");
      context.drawImage(bitmap, 0, 0);
      const result = reader.decodeFromCanvas(canvas);
      if (generationRef.current === session) acceptCode(result.getText());
    } catch {
      if (generationRef.current === session) setStatus(readableScanError());
    } finally {
      bitmap?.close();
      if (readerRef.current === reader) readerRef.current = null;
    }
  }

  function applyManual(): void {
    setStatus(null);
    const code = manual.trim();
    if (!code) {
      setStatus("Masukkan kode terlebih dahulu.");
      return;
    }
    acceptCode(code);
  }

  return (
    <Sheet open={open} onOpenChange={(nextOpen) => { if (!nextOpen) closeScanner(); else onOpenChangeRef.current(true); }}>
      <SheetContent side="bottom" className="max-h-[92vh] overflow-y-auto" data-testid="barcode-scanner">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2"><ScanLine aria-hidden="true" />Pindai barcode</SheetTitle>
          <SheetDescription>Arahkan kamera ke kode barang. Jika kamera tidak tersedia, gunakan gambar atau kode manual.</SheetDescription>
        </SheetHeader>
        <div className="grid gap-5 px-4 pb-6 md:grid-cols-[minmax(0,1fr)_minmax(280px,360px)]">
          <div className="overflow-hidden rounded-lg bg-sidebar p-2">
            <video ref={captureVideo} className="aspect-video w-full rounded-md object-cover" muted playsInline aria-label="Pratinjau kamera barcode" data-testid="barcode-camera" />
            <div className="mt-2 flex items-center justify-center gap-2 text-xs text-sidebar-foreground/70"><Camera aria-hidden="true" />Decoder lokal aktif</div>
          </div>
          <div className="flex flex-col gap-4">
            <FieldBlock label="Unggah gambar barcode" inputId="barcode-image">
              <div className="flex items-center gap-3">
                <Input id="barcode-image" type="file" accept="image/*" capture="environment" className="h-auto min-h-11 py-2" onChange={(event) => { const file = event.target.files?.[0]; event.currentTarget.value = ""; if (file) void scanImage(file); }} />
                <ImageUp aria-hidden="true" className="shrink-0 text-muted-foreground" />
              </div>
            </FieldBlock>
            <FieldBlock label="Kode manual" inputId="barcode-manual">
              <div className="flex gap-2">
                <Input id="barcode-manual" aria-label="Kode barcode manual" value={manual} onChange={(event) => { setStatus(null); setManual(event.target.value); }} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); applyManual(); } }} placeholder="Contoh: LCD-A51-001" />
                <Button type="button" onClick={applyManual}>Gunakan</Button>
              </div>
            </FieldBlock>
            {status ? <Alert variant="destructive" role="alert" aria-live="assertive" data-testid="barcode-status"><ScanLine aria-hidden="true" /><AlertTitle>Pemindai</AlertTitle><AlertDescription>{status}</AlertDescription></Alert> : null}
            <p className="text-xs leading-relaxed text-muted-foreground">Kamera otomatis dihentikan ketika panel ditutup. Pencarian dan otorisasi cabang tetap dilakukan oleh server.</p>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function FieldBlock({ label, inputId, children }: { label: string; inputId: string; children: React.ReactNode }) {
  return <div className="flex flex-col gap-2"><label className="text-sm font-medium" htmlFor={inputId}>{label}</label>{children}</div>;
}
