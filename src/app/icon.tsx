import { ImageResponse } from "next/og";

/** Favicon: 🤑 auf Night-Background — generiert zur Build-Zeit. */

export const size = { width: 32, height: 32 };
export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "radial-gradient(120% 120% at 30% 20%, #182038 0%, #05070d 70%)",
          borderRadius: 7,
          fontSize: 23,
        }}
      >
        🤑
      </div>
    ),
    { ...size }
  );
}
