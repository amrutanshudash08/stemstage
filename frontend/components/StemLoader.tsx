"use client";

/** Premium loading state: album art with a soft halo and an animated
 *  equaliser — thematic for stem separation, and calmer than a spinner. */
export default function StemLoader({
  coverSrc,
  caption,
  sub,
}: {
  coverSrc?: string | null;
  caption: string;
  sub?: string;
}) {
  const bars = (
    <div className="eq" aria-hidden>
      <span />
      <span />
      <span />
      <span />
      <span />
      <span />
    </div>
  );

  return (
    <div className="relative flex flex-col items-center gap-7">
      <div className="loader-halo" aria-hidden />

      {coverSrc ? (
        <div
          className="relative w-36 h-36 rounded-2xl overflow-hidden"
          style={{
            boxShadow:
              "0 26px 60px -16px rgba(0,0,0,0.85), inset 0 0 0 1px rgba(255,255,255,0.1)",
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={coverSrc} alt="" className="w-full h-full object-cover" />
          <div
            className="absolute inset-0"
            style={{ background: "linear-gradient(180deg, rgba(0,0,0,0.12), rgba(0,0,0,0.62))" }}
          />
          <div className="absolute inset-0 flex items-center justify-center">{bars}</div>
        </div>
      ) : (
        <div className="relative">{bars}</div>
      )}

      <div className="relative text-center">
        <p className="text-sm font-semibold">{caption}</p>
        {sub && (
          <p className="text-xs mt-1.5" style={{ color: "var(--text-3)" }}>
            {sub}
          </p>
        )}
      </div>
    </div>
  );
}
