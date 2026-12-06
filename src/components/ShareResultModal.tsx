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
  const [format, setFormat] = useState<ShareCardFormat>('card');
  const [theme, setTheme] = useState<ShareCardTheme>(() => {
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-color-scheme: dark)').matches
    ) {
      return 'dark';
    }
    return 'light';
  });
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [imageBlob, setImageBlob] = useState<Blob | null>(null);
  const [rendering, setRendering] = useState(true);
  const [feedback, setFeedback] = useState<
    'saved' | 'copied-text' | 'copied-img' | 'shared' | null
  >(null);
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
        setErrorMsg('Could not build the card. You can still copy the text recap below.');
        setRendering(false);
      });

    return () => {
      active = false;
    };
  }, [payload, format, theme]);

  useEffect(() => {
    if (!feedback) return;
    const t = window.setTimeout(() => setFeedback(null), 2200);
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
    triggerBlobDownload(imageBlob, filename);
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
      handleSave();
    }
  };

  const handleCopyImage = async () => {
    if (!imageBlob) return;
    const ok = await copyImageBlobToClipboard(imageBlob);
    if (ok) {
      setFeedback('copied-img');
    } else {
      handleSave();
    }
  };

  const handleCopyText = async () => {
    const ok = await copyShareTextToClipboard(shareText);
    if (ok) {
      setFeedback('copied-text');
    } else {
      setErrorMsg('Could not copy text — try saving the card image instead.');
    }
  };

  const modalTitle =
    payload.kind === 'host'
      ? 'Share scoreboard'
      : payload.rank === 1
        ? 'Share your win'
        : 'Share your result';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={modalTitle}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-surface rounded-2xl border border-border w-full max-w-[392px] max-h-[94vh] flex flex-col overflow-hidden min-w-0">
        {/* Compact Header */}
        <div className="px-4 py-3 border-b border-border flex items-center justify-between gap-3 shrink-0">
          <h2 className="font-display font-semibold text-base text-text truncate">
            {modalTitle}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="btn-ghost w-8 h-8 flex items-center justify-center shrink-0 cursor-pointer -mr-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Sleek Centered Preview */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center p-0.5 rounded-[10px] bg-surface-2">
              <button
                type="button"
                onClick={() => setFormat('card')}
                className={`px-2.5 py-1 rounded-[8px] text-xs font-medium cursor-pointer transition-colors ${
                  format === 'card' ? 'bg-surface text-text' : 'text-muted hover:text-text'
                }`}
              >
                Card
              </button>
              <button
                type="button"
                onClick={() => setFormat('story')}
                className={`px-2.5 py-1 rounded-[8px] text-xs font-medium cursor-pointer transition-colors ${
                  format === 'story' ? 'bg-surface text-text' : 'text-muted hover:text-text'
                }`}
              >
                Story
              </button>
            </div>

            <div className="inline-flex items-center p-0.5 rounded-[10px] bg-surface-2">
              <button
                type="button"
                onClick={() => setTheme('light')}
                className={`px-2.5 py-1 rounded-[8px] text-xs font-medium cursor-pointer transition-colors ${
                  theme === 'light' ? 'bg-surface text-text' : 'text-muted hover:text-text'
                }`}
              >
                Paper
              </button>
              <button
                type="button"
                onClick={() => setTheme('dark')}
                className={`px-2.5 py-1 rounded-[8px] text-xs font-medium cursor-pointer transition-colors ${
                  theme === 'dark' ? 'bg-surface text-text' : 'text-muted hover:text-text'
                }`}
              >
                Dark
              </button>
            </div>
          </div>

          <div className="rounded-xl bg-surface-2/80 border border-border p-2.5 flex items-center justify-center">
            {previewUrl ? (
              <img
                src={previewUrl}
                alt="Shareable noggin result card preview"
                className={`rounded-lg object-contain transition-opacity duration-150 ${
                  rendering ? 'opacity-60' : 'opacity-100'
                } ${
                  format === 'story'
                    ? 'max-h-[300px] w-auto'
                    : 'w-full max-w-[260px] h-auto'
                }`}
              />
            ) : (
              <p className="text-xs text-muted py-20">Building card…</p>
            )}
          </div>

          {errorMsg && (
            <p className="text-xs font-medium text-danger text-center" role="alert">
              {errorMsg}
            </p>
          )}
        </div>

        {/* Compact Action Bar */}
        <div className="px-4 py-3.5 border-t border-border bg-surface space-y-2 shrink-0">
          {supportsNativeFiles ? (
            <button
              type="button"
              disabled={!imageBlob || rendering}
              onClick={handleNativeShare}
              className="btn-primary w-full h-11 text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              {feedback === 'shared' ? (
                <>
                  <Check className="w-4 h-4 stroke-[2.5]" />
                  Shared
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
              className="btn-primary w-full h-11 text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              {feedback === 'saved' ? (
                <>
                  <Check className="w-4 h-4 stroke-[2.5]" />
                  Saved PNG
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" />
                  Save image
                </>
              )}
            </button>
          )}

          <div
            className={`grid gap-2 ${
              supportsNativeFiles || supportsCopyImage ? 'grid-cols-2' : 'grid-cols-1'
            }`}
          >
            {supportsNativeFiles ? (
              <button
                type="button"
                disabled={!imageBlob || rendering}
                onClick={handleSave}
                className="btn-secondary h-10 text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap px-3"
              >
                {feedback === 'saved' ? (
                  <>
                    <Check className="w-3.5 h-3.5 stroke-[2.5] text-success" />
                    Saved
                  </>
                ) : (
                  <>
                    <Download className="w-3.5 h-3.5" />
                    Save PNG
                  </>
                )}
              </button>
            ) : supportsCopyImage ? (
              <button
                type="button"
                disabled={!imageBlob || rendering}
                onClick={handleCopyImage}
                className="btn-secondary h-10 text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap px-3"
              >
                {feedback === 'copied-img' ? (
                  <>
                    <Check className="w-3.5 h-3.5 stroke-[2.5] text-success" />
                    Copied
                  </>
                ) : (
                  <>
                    <ImageIcon className="w-3.5 h-3.5" />
                    Copy image
                  </>
                )}
              </button>
            ) : null}

            <button
              type="button"
              onClick={handleCopyText}
              className="btn-secondary h-10 text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap px-3"
            >
              {feedback === 'copied-text' ? (
                <>
                  <Check className="w-3.5 h-3.5 stroke-[2.5] text-success" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copy recap
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
