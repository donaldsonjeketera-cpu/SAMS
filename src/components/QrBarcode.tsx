import { useEffect, useRef, useState } from 'react';
import JsBarcode from 'jsbarcode';
import QRCode from 'qrcode';

export function QrCodeImage({
  value,
  size = 112,
  className = '',
}: {
  value: string;
  size?: number;
  className?: string;
}) {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(value, {
      margin: 1,
      width: size * 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#0F172A', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [value, size]);

  if (!dataUrl) {
    return (
      <div
        style={{ width: size, height: size }}
        className={`rounded bg-slate-100 border border-slate-200 flex items-center justify-center text-[10px] text-slate-400 font-mono ${className}`}
      >
        QR
      </div>
    );
  }

  return (
    <img
      src={dataUrl}
      alt={`QR token`}
      width={size}
      height={size}
      className={`rounded bg-white border border-slate-200 ${className}`}
    />
  );
}

export function BarcodeSvg({
  value,
  height = 28,
  className = '',
}: {
  value: string;
  height?: number;
  className?: string;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (!svgRef.current || !value) return;
    try {
      JsBarcode(svgRef.current, value, {
        format: 'CODE128',
        width: 1.35,
        height,
        displayValue: false,
        margin: 2,
        background: '#FFFFFF',
        lineColor: '#0F172A',
      });
    } catch {
      // Ignore invalid barcode characters gracefully
    }
  }, [value, height]);

  return <svg ref={svgRef} className={`max-w-full bg-white rounded ${className}`} aria-label={`Barcode ${value}`} />;
}
