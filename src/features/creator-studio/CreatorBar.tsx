import React, { useRef } from 'react';
import {
  Camera,
  EyeOff,
  FolderOpen,
  Smartphone,
  Square,
  Video,
  X,
} from 'lucide-react';
import { Button } from '../../design-system/Button';
import { SegmentedControl } from '../../design-system/SegmentedControl';
import {
  AspectFrame,
  BlackHoleTelemetry,
  Language,
} from '../../domain/experiments';

interface Props {
  lang: Language;
  aspectFrame: AspectFrame;
  onChangeAspect: (frame: AspectFrame) => void;
  onEnterCinema: () => void;
  onLoadLocalHtml: (name: string, content: string) => void;
  onExit: () => void;
  previewAuthorized?: boolean;
  showSafeZone?: boolean;
  onToggleSafeZone?: () => void;
  modeLabel?: string;
  subtitle?: string;
  telemetry?: BlackHoleTelemetry;
  isRecording?: boolean;
  recordingSec?: number;
  onToggleRecord?: () => void;
  onScreenshot?: () => void;
}

export const CreatorBar: React.FC<Props> = ({
  lang,
  aspectFrame,
  onChangeAspect,
  onEnterCinema,
  onLoadLocalHtml,
  onExit,
  previewAuthorized = false,
  showSafeZone = false,
  onToggleSafeZone,
  modeLabel,
  subtitle,
  telemetry,
  isRecording = false,
  recordingSec = 0,
  onToggleRecord,
  onScreenshot,
}) => {
  const isAr = lang === 'ar';
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    onLoadLocalHtml(file.name, text);
    e.target.value = '';
  };

  const resolvedLabel =
    modeLabel ?? (isAr ? 'وضع المبدع (خاص)' : 'Creator Studio');

  return (
    <div className="z-20 border-b border-white/[0.12] bg-[#0B0B0F]/95 backdrop-blur-md px-4 lg:px-6 py-2 flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-3 text-xs min-w-0">
        <span className="font-semibold text-white">{resolvedLabel}</span>
        {(telemetry || subtitle) && (
          <>
            <span className="text-zinc-600" aria-hidden="true">·</span>
            {telemetry ? (
              <span className="font-mono-tabular text-zinc-400">
                {telemetry.fps} FPS · {telemetry.activeParticles.toLocaleString()} pts
              </span>
            ) : (
              <span className="font-mono-tabular text-zinc-400 truncate max-w-[220px]">
                {subtitle}
              </span>
            )}
          </>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={fileInputRef}
          type="file"
          accept=".html,text/html"
          className="hidden"
          onChange={handleFileChange}
        />

        <Button
          variant="secondary"
          size="sm"
          onClick={() => fileInputRef.current?.click()}
        >
          <FolderOpen className="w-3.5 h-3.5 text-zinc-200" />
          <span>{isAr ? 'جرّب ملف HTML محلي' : 'Test Local .html'}</span>
        </Button>

        <SegmentedControl
          value={aspectFrame}
          onChange={onChangeAspect}
          ariaLabel="Aspect Frame"
          options={[
            { value: 'full', label: 'Full' },
            { value: '16:9', label: '16:9' },
            { value: '9:16', label: '9:16' },
          ]}
        />

        {aspectFrame === '9:16' && onToggleSafeZone && (
          <Button
            variant={showSafeZone ? 'primary' : 'secondary'}
            size="sm"
            onClick={onToggleSafeZone}
            title={
              isAr
                ? 'إظهار حدود أزرار ريلز وشورتس'
                : 'Toggle Reels / Shorts safe-zone guide'
            }
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span>{isAr ? 'دليل ريلز' : 'Safe Zone'}</span>
          </Button>
        )}

        {onToggleRecord && (
          <Button
            variant={isRecording ? 'accent' : 'secondary'}
            size="sm"
            onClick={onToggleRecord}
          >
            {isRecording ? (
              <Square className="w-3.5 h-3.5" />
            ) : (
              <Video className="w-3.5 h-3.5" />
            )}
            <span>
              {isRecording
                ? `${isAr ? 'إيقاف' : 'Stop'} (${recordingSec}s)`
                : isAr
                  ? 'تسجيل'
                  : 'Record'}
            </span>
          </Button>
        )}

        {onScreenshot && (
          <Button variant="secondary" size="sm" onClick={onScreenshot}>
            <Camera className="w-3.5 h-3.5" />
            <span>PNG</span>
          </Button>
        )}

        <Button variant="secondary" size="sm" onClick={onEnterCinema}>
          <EyeOff className="w-3.5 h-3.5" />
          <span>{isAr ? 'تصوير نظيف (H)' : 'Cinema (H)'}</span>
        </Button>

        {previewAuthorized && (
          <a
            href="/_preview-auth?panel=1"
            aria-label={isAr ? 'إدارة الأجهزة والاقتران' : 'Device Vault & QR Pairing'}
            title={isAr ? 'إدارة الأجهزة والاقتران (QR)' : 'Device Vault & QR Pairing'}
            className="inline-flex items-center justify-center px-2 py-1.5 rounded-lg bg-[#121218] border border-white/[0.11] text-xs font-medium text-zinc-200 hover:text-white hover:border-white/[0.24] transition-colors"
          >
            <span aria-hidden="true">📱</span>
          </a>
        )}

        <Button
          variant="ghost"
          size="icon"
          onClick={onExit}
          aria-label="Exit Creator Studio"
        >
          <X className="w-4 h-4" />
        </Button>
      </div>
    </div>
  );
};
