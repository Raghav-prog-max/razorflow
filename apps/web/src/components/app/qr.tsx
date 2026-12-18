"use client";

import QRCode from "qrcode";
import { useEffect, useState } from "react";

/** A real, scannable QR code for any text (a UPI intent or a checkout URL). */
export function Qr({ value, size = 168, label }: { value: string; size?: number; label: string }) {
  const [svg, setSvg] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    QRCode.toString(value, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#07080a", light: "#eceef2" } })
      .then((s) => live && setSvg(s))
      .catch(() => live && setSvg(null));
    return () => { live = false; };
  }, [value]);
  return (
    <div role="img" aria-label={label} style={{ width: size, height: size }} className="overflow-hidden rounded-md bg-[#eceef2] p-1.5">
      {svg ? <div className="size-full [&>svg]:size-full" dangerouslySetInnerHTML={{ __html: svg }} /> : <div className="skeleton size-full" />}
    </div>
  );
}
