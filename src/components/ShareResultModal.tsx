import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Download, Image as ImageIcon, Share2, X } from 'lucide-react';
import {
  buildShareText,
  canCopyImageToClipboard,
  canNativeShareFiles,
  copyImageBlobToClipboard,
  copyShareTextToClipboard,
  generateShareCardImage,
  getShareFilename,
  nativeShareCard,
  triggerBlobDownload,
  type ShareCardFormat,
  type ShareCardTheme,
  type SharePayload,
} from '../lib/shareCard';

interface ShareResultModalProps {
  payload: SharePayload;
  onClose: () => void;
}

export function ShareResultModal({ payload, onClose }: ShareResultModalProps) {
  const [format, setFormat] = useState<ShareCardFormat>('square');
  const [theme, setTheme] = useState<ShareCardTheme>(() => {
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
    return 'light';
  });
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [imageBlob, setImageBlob] = useState<Blob | null>(null);
  const [rendering, setRendering] = useState(true);
  const [feedback, setFeedback] = useState<'saved' | 'copied-text' | 'copied-img' | 'shared' | null>(
    null,
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const supportsNativeFiles = useMemo(() => canNativeShareFiles(), []);
  const supportsCopyImage = useMemo(() => canCopyImageToClipboard(), []);
  const shareText = useMemo(() => buildShareText(payload), [payload]);
  const filename = useMemo(() => getShareFilename(payload, format), [payload, format]);

  useEffect(() => {
    let active = true;
    setRendering(true);
    setErrorMsg(null);

    generateShareCardImage(payload, format, theme)
      .then(({ blob, dataUrl }) => {
        if (!active) return;
        setImageBlob(blob);
        setPreviewUrl(dataUrl);
        setRendering(false);
      })
      .catch(() => {
        if (!active) return;
        setErrorMsg('Could not build the image card. You can still copy the text recap below.');
        setRendering(false);
      });

    return () => {
      active = false;
    };
  }, [payload, format, theme]);

  useEffect(() => {
    if (!feedback) return;
    const t = window.setTimeout(() => setFeedback(null), 2400);
    return () => window.clearTimeout(t);
  }, [feedback]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleSave = () => {
    if (!imageBlob) return;
    triggerSave(imageBlob, filename);
  };

  const triggerSave = (blob: Blob, name: string) => {
    triggerBlobDownload(blob, name);
    setFeedback('saved');
  };

  const handleNativeShare = async () => {
    if (!imageBlob) return;
    const result = await nativeShareCard(
      imageBlob,
      filename,
      shareText,
      payload.roundTitle || 'noggin results',
    );
    if (result === 'shared') {
      setFeedback('shared');
    } else if (result === 'unsupported') {
      // Fallback cleanly to downloading the PNG
      triggerSave(imageBlob, filename);
    }
  };

  const handleCopyImage = async () => {
    if (!imageBlob) return;
    const ok = await copyImageBlobToClipboard(imageBlob);
    if (ok) {
      setFeedback('copied-img');
    } else {
      // Graceful fallback to saving image if clipboard image write is blocked in iframe
      triggerSave(imageBlob, filename);
    }
  };

  const handleCopyText = async () => {
    const ok = await copyShareTextToClipboard(shareText);
    if (ok) {
      setFeedback('copied-text');
    } else {
      setErrorMsg('Could not copy automatically — try saving the image card instead.');
    }
  };

  const modalTitle =
    payload.kind === 'host'
      ? 'Share final scoreboard'
      : payload.rank === 1
        ? 'Share your win'
        : 'Share your result';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label={modalTitle}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-surface rounded-2xl border border-border w-full max-w-lg max-h-[92vh] flex flex-col overflow-hidden min-w-0">
        {/* Header */}
        <div className="px-5 py-4 border-b border-border flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="font-display font-semibold text-xl text-text leading-tight">
              {modalTitle}
            </h2>
            <p className="text-xs text-muted mt-0.5">
              Drop the card in WhatsApp, Stories, or copy the spoiler-free recap.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="btn-secondary w-9 h-9 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Preview & Style Controls */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4">
          {/* Format + Theme Switchers */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center p-1 rounded-[12px] bg-surface-2">
              <button
                type="button"
                onClick={() => setFormat('square')}
                className={`px-3 py-1.5 rounded-[9px] text-xs font-medium cursor-pointer transition-colors ${
                  format === 'square' ? 'bg-surface text-text' : 'text-muted hover:text-text'
                }`}
              >
                Square · Post
              </button>
              <button
                type="button"
                onClick={() => setFormat('story')}
                className={`px-3 py-1.5 rounded-[9px] text-xs font-medium cursor-pointer transition-colors ${
                  format === 'story' ? 'bg-surface text-text' : 'text-muted hover:text-text'
                }`}
              >
                Vertical · Story
              </button>
            </div>

            <div className="inline-flex items-center p-1 rounded-[12px] bg-surface-2">
              <button
                type="button"
                onClick={() => setTheme('light')}
                className={`px-3 py-1.5 rounded-[9px] text-xs font-medium cursor-pointer transition-colors ${
                  theme === 'light' ? 'bg-surface text-text' : 'text-muted hover:text-text'
                }`}
              >
                Paper
              </button>
              <button
                type="button"
                onClick={() => setTheme('dark')}
                className={`px-3 py-1.5 rounded-[9px] text-xs font-medium cursor-pointer transition-colors ${
                  theme === 'dark' ? 'bg-surface text-text' : 'text-muted hover:text-text'
                }`}
              >
                Dark
              </button>
            </div>
          </div>

          {/* Crisp Live PNG Preview */}
          <div className="rounded-2xl bg-surface-2 border border-border p-3 flex items-center justify-center min-h-[260px]">
            {previewUrl ? (
              <img
                src={previewUrl}
                alt="Shareable noggin result card preview"
                className={`rounded-xl border border-border object-contain transition-opacity duration-150 ${
                  rendering ? 'opacity-60' : 'opacity-100'
                } ${
                  format === 'story'
                    ? 'max-h-[380px] w-auto aspect-[9/16]'
                    : 'w-full max-w-[360px] aspect-square'
                }`}
              />
            ) : (
              <p className="text-xs text-muted py-16">Building your card…</p>
            )}
          </div>

          {errorMsg && (
            <p className="text-xs font-medium text-danger text-center" role="alert">
              {errorMsg}
            </p>
          )}
        </div>

        {/* Action Footer */}
        <div className="px-5 py-4 border-t border-border bg-surface space-y-2.5 shrink-0">
          {supportsNativeFiles ? (
            <button
              type="button"
              disabled={!imageBlob || rendering}
              onClick={handleNativeShare}
              className="btn-primary w-full h-12 text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              {feedback === 'shared' ? (
                <>
                  <Check className="w-4 h-4 stroke-[2.5]" />
                  Shared!
                </>
              ) : (
                <>
                  <Share2 className="w-4 h-4" />
                  Share card
                </>
              )}
            </button>
          ) : (
            <button
              type="button"
              disabled={!imageBlob || rendering}
              onClick={handleSave}
              className="btn-primary w-full h-12 text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              {feedback === 'saved' ? (
                <>
                  <Check className="w-4 h-4 stroke-[2.5]" />
                  Saved PNG!
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" />
                  Save image card
                </>
              )}
            </button>
          )}

          <div
            className={`grid gap-2.5 ${
              supportsNativeFiles || supportsCopyImage ? 'grid-cols-2' : 'grid-cols-1'
            }`}
          >
            {supportsNativeFiles ? (
              <button
                type="button"
                disabled={!imageBlob || rendering}
                onClick={handleSave}
                className="btn-secondary h-11 text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap px-3"
              >
                {feedback === 'saved' ? (
                  <>
                    <Check className="w-4 h-4 stroke-[2.5] text-success" />
                    Saved!
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4" />
                    Save PNG
                  </>
                )}
              </button>
            ) : supportsCopyImage ? (
              <button
                type="button"
                disabled={!imageBlob || rendering}
                onClick={handleCopyImage}
                className="btn-secondary h-11 text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap px-3"
              >
                {feedback === 'copied-img' ? (
                  <>
                    <Check className="w-4 h-4 stroke-[2.5] text-success" />
                    Image copied!
                  </>
                ) : (
                  <>
                    <ImageIcon className="w-4 h-4" />
                    Copy image
                  </>
                )}
              </button>
            ) : null}

            <button
              type="button"
              onClick={handleCopyText}
              className="btn-secondary h-11 text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap px-3"
            >
              {feedback === 'copied-text' ? (
                <>
                  <Check className="w-4 h-4 stroke-[2.5] text-success" />
                  Recap copied!
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" />
                  Copy text recap
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
