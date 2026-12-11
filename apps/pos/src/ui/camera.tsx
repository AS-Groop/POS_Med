/** Kodni telefon kamerasi bilan o'qish (faqat Android ilovasida): DataMatrix (markirovka) va chiziqli shtrix-kodlar. */
import { useEffect, useRef, useState } from 'react';
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';
import { Icon } from './phone.tsx';
import { READ_OPTIONS, scannedText } from './camera-read.ts';

prepareZXingModule({ overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) } });

/** Kadrning o'qiladigan qismi: ekrandagi ramka atrofi. Kichik kadr — tez o'qish va yonidagi qutining kodi tushib qolmasligi. */
const CROP = 0.72;

function problemText(err: unknown): string {
  const name = err instanceof Error ? err.name : '';
  if (name === 'NotAllowedError') return "Kameraga ruxsat berilmagan. Telefon sozlamalari → Ilovalar → POS Med → Ruxsatlar bo'limida kamerani yoqing.";
  if (name === 'NotFoundError') return 'Bu qurilmada kamera topilmadi.';
  return "Kamerani ochib bo'lmadi. Boshqa ilova uni ishlatayotgan bo'lishi mumkin.";
}

export function CameraScanner(props: { onScan: (code: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const track = useRef<MediaStreamTrack | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [torch, setTorch] = useState<boolean | null>(null); // null — chirog'i yo'q
  const ref = useRef(props);
  ref.current = props;

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | null = null;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

    const loop = async () => {
      const v = video.current;
      if (stopped || !v) return;
      if (v.videoWidth > 0) {
        const side = Math.round(Math.min(v.videoWidth, v.videoHeight) * CROP);
        canvas.width = side;
        canvas.height = side;
        ctx.drawImage(v, (v.videoWidth - side) / 2, (v.videoHeight - side) / 2, side, side, 0, 0, side, side);
        const found = await readBarcodes(ctx.getImageData(0, 0, side, side), READ_OPTIONS);
        const code = found.map(scannedText).find(Boolean);
        if (code && !stopped) {
          stopped = true;
          navigator.vibrate?.(60);
          ref.current.onScan(code);
          return;
        }
      }
      setTimeout(() => void guarded(), 60);
    };
    const guarded = () => loop().catch((err) => {
      console.error(err);
      if (!stopped) setProblem("Kod o'qish moduli ishlamadi. Ilovani qayta oching.");
    });

    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
        if (stopped) return stream.getTracks().forEach((t) => t.stop());
        const t = stream.getVideoTracks()[0]!;
        track.current = t;
        const can = t.getCapabilities() as { torch?: boolean; focusMode?: string[] };
        if (can.torch) setTorch(false);
        if (can.focusMode?.includes('continuous')) void t.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] }).catch(() => undefined);
        video.current!.srcObject = stream;
        await video.current!.play();
        void guarded();
      } catch (err) {
        if (!stopped) setProblem(problemText(err));
      }
    })();

    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && ref.current.onClose();
    // Ilova fonga o'tsa kamera ochiq qolmaydi.
    const onHide = () => document.hidden && ref.current.onClose();
    window.addEventListener('keydown', onKey);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      stopped = true;
      stream?.getTracks().forEach((t) => t.stop());
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, []);

  const toggleTorch = () => void track.current?.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] }).then(() => setTorch(!torch)).catch(() => setTorch(null));

  return (
    <div className="camera" role="dialog" aria-label="Kodni skanerlash">
      <video ref={video} muted playsInline />
      <div className="phone-bar">
        <button className="phone-icon" aria-label="Yopish" onClick={props.onClose}><Icon name="close" size={24} /></button>
        <b className="grow phone-title">Kodni skanerlash</b>
        {torch !== null && <button className="phone-text" aria-pressed={torch} onClick={toggleTorch}>{torch ? "Chiroqni o'chirish" : 'Chiroq'}</button>}
      </div>
      {problem ? <div className="camera-problem"><div className="alert danger">{problem}</div><button className="btn" onClick={props.onClose}>Yopish</button></div> : (
        <>
          <div className="camera-frame" />
          <div className="camera-hint">Qutidagi kvadrat kodni yoki shtrix-kodni ramkaga tuting</div>
        </>
      )}
    </div>
  );
}
