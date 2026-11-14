// src/pages/media/MediaLightbox.tsx — просмотр файла во весь экран (фото, видео, PDF-каталог); и в Медиа, и в проекте
import React, { Suspense, lazy, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { mediaUrl, type MediaFile } from '../../api/media';
import { pdfLabels } from '../../components/media/pdfLabels';
import { Ic, MIC } from './mediaUi';

const PdfFlipbook = lazy(() => import('../../components/media/PdfFlipbook'));

export const MediaLightbox: React.FC<{ files: MediaFile[]; idx: number; setIdx: (i: number | null) => void; onDownload: (f: MediaFile) => void }> = ({ files, idx, setIdx, onDownload }) => {
  const f = files[idx];
  const { t } = useTranslation();
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIdx(null);
      if (e.key === 'ArrowRight') setIdx((idx + 1) % files.length);
      if (e.key === 'ArrowLeft') setIdx((idx - 1 + files.length) % files.length);
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [idx, files.length, setIdx]);
  const src = mediaUrl(f.viewUrl) || undefined;
  return (
    <div className="mf-lb" onClick={() => setIdx(null)}>
      <div className="cap">{idx + 1} / {files.length} · {f.name}</div>
      <button type="button" className="md-ib x" onClick={() => setIdx(null)}><Ic d={MIC.x} size={14} /></button>
      {files.length > 1 && <button type="button" className="md-ib nav l" onClick={(e) => { e.stopPropagation(); setIdx((idx - 1 + files.length) % files.length); }}><Ic d={MIC.chevL} size={16} /></button>}
      <div onClick={(e) => e.stopPropagation()} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%', height: '100%' }}>
        {f.kind === 'video' ? <video key={f.id} src={src} controls autoPlay /> : f.kind === 'pdf' && src ? (
          <Suspense fallback={<div className="pfb-lazy" />}>
            <PdfFlipbook key={f.id} src={src} name={f.name} labels={pdfLabels(t)} onDownload={() => onDownload(f)} />
          </Suspense>
        ) : <img key={f.id} src={src} alt={f.name} />}
      </div>
      {files.length > 1 && <button type="button" className="md-ib nav r" onClick={(e) => { e.stopPropagation(); setIdx((idx + 1) % files.length); }}><Ic d={MIC.chevR} size={16} /></button>}
    </div>
  );
};
