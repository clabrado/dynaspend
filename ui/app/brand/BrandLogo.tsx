// The Dynatrace mark. It sits only in the header and on the intro, on the dark vault, never recoloured.
import React, { useState } from "react";

export const LOGO_URL = "./brand/dt-logo-rev-horizontal.svg";

export const BrandLogo = ({ className, height = 24 }: { className?: string; height?: number }) => {
  const [failed, setFailed] = useState(false);
  if (failed) return <span className={`cb-dt-fallback ${className ?? ""}`} style={{ fontSize: height * 0.8 }}>Dynatrace</span>;
  return <img className={className} src={LOGO_URL} alt="Dynatrace" style={{ height }} onError={() => setFailed(true)} />;
};
