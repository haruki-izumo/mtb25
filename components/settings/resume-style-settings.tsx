"use client";

import { useState, useTransition } from "react";
import { updateResumeStyle } from "@/app/actions/settings";

type Template = { id: string; name: string };
type ProfileStyle = { id: string; label: string; resumeTemplateId: string };

function TwoColumnPreview() {
  const blocks = [
    { x: 8, w: 28, ys: [33, 62, 91] },
    { x: 43, w: 49, ys: [8, 47, 86] },
  ];
  return (
    <svg viewBox="0 0 100 124" className="w-full" aria-hidden="true">
      <rect x="0.5" y="0.5" width="99" height="123" rx="2" fill="#fff" stroke="#e2e8f0" />
      <rect x="8" y="8" width="26" height="5" rx="1" fill="#1e293b" />
      <rect x="8" y="16" width="20" height="2.5" rx="1" fill="#64748b" />
      <rect x="8" y="22" width="24" height="2" rx="1" fill="#94a3b8" />
      {blocks.flatMap(({ x, w, ys }) =>
        ys.map((y, b) => (
          <g key={`${x}-${y}`}>
            <rect x={x} y={y} width="20" height="3" rx="1" fill="#1e293b" />
            <rect x={x} y={y + 4.5} width={w} height="0.6" fill="#1e293b" />
            {Array.from({ length: x === 8 || b === 2 ? 4 : 6 }, (_, i) => (
              <rect
                key={i}
                x={x}
                y={y + 8 + i * 4.5}
                width={w - (i % 3) * 4}
                height="1.8"
                rx="0.9"
                fill="#cbd5e1"
              />
            ))}
          </g>
        )),
      )}
    </svg>
  );
}

function PlumPreview() {
  return (
    <svg viewBox="0 0 100 124" className="w-full" aria-hidden="true">
      <rect x="0.5" y="0.5" width="99" height="123" rx="2" fill="#fff" stroke="#e2e8f0" />
      <rect x="0.5" y="0.5" width="99" height="4" fill="#6B3A5B" />
      <rect x="20" y="10" width="34" height="6" rx="1" fill="#1e293b" />
      <rect x="58" y="11.5" width="22" height="3.5" rx="1" fill="#64748b" />
      <rect x="18" y="20" width="64" height="2" rx="1" fill="#94a3b8" />
      {[29, 61, 93].map((y) => (
        <g key={y}>
          <rect x="8" y={y} width="28" height="3" rx="1" fill="#1e293b" />
          <rect x="8" y={y + 4.5} width="84" height="0.8" fill="#1e293b" />
          <rect x="8" y={y + 9} width="16" height="1.8" rx="0.9" fill="#94a3b8" />
          {[60, 54, 57, 48].map((w, i) => (
            <rect
              key={w}
              x="31"
              y={y + 9 + i * 4.5}
              width={w}
              height="1.8"
              rx="0.9"
              fill="#cbd5e1"
            />
          ))}
        </g>
      ))}
    </svg>
  );
}

/** Tiny page sketch: header alignment and accent colour tell the styles apart. */
function StylePreview({ id }: { id: string }) {
  if (id === "columns") return <TwoColumnPreview />;
  if (id === "plum") return <PlumPreview />;
  const serif = id === "serif";
  const banner = id === "banner";
  const modern = id === "modern" || serif || banner; // left-aligned header
  const accent = banner ? "#045D85" : id === "modern" ? "#365F86" : "#1e293b";
  const nameW = id === "style2" ? 52 : 40;
  const contactW = 62;
  return (
    <svg viewBox="0 0 100 124" className="w-full" aria-hidden="true">
      <rect x="0.5" y="0.5" width="99" height="123" rx="2" fill="#fff" stroke="#e2e8f0" />
      {banner ? <rect x="0.5" y="0.5" width="99" height="27" fill={accent} /> : null}
      <rect
        x={modern ? 8 : 50 - nameW / 2}
        y="8"
        width={nameW}
        height="6"
        rx="1"
        fill={banner ? "#fff" : accent}
      />
      {modern ? (
        <rect x="8" y="17" width="30" height="2.5" rx="1" fill={banner ? "#cfe3ed" : "#64748b"} />
      ) : null}
      <rect
        x={modern ? 8 : 50 - contactW / 2}
        y={modern ? 23 : 18}
        width={contactW}
        height="2"
        rx="1"
        fill="#94a3b8"
      />
      {[31, 61, 91].map((y) => (
        <g key={y}>
          {serif || banner ? (
            <rect x="8" y={y - 1.5} width="84" height="6.5" fill={banner ? "#dbeaf1" : "#e5e7eb"} />
          ) : (
            <rect x="8" y={y + 4.5} width="84" height={modern ? 1 : 0.6} fill={accent} />
          )}
          <rect x={serif || banner ? 38 : 8} y={y} width="24" height="3" rx="1" fill={accent} />
          {[58, 52, 55].map((w, i) => (
            <rect
              key={w}
              x="8"
              y={y + 9 + i * 4.5}
              width={w}
              height="1.8"
              rx="0.9"
              fill="#cbd5e1"
            />
          ))}
          {y === 61 ? (
            <rect x="76" y={y + 9} width="16" height="1.8" rx="0.9" fill="#94a3b8" />
          ) : null}
        </g>
      ))}
    </svg>
  );
}

export function ResumeStyleSettings({
  templates,
  profiles,
}: {
  templates: Template[];
  profiles: ProfileStyle[];
}) {
  const [pending, startTransition] = useTransition();
  const [profileId, setProfileId] = useState(profiles[0].id);
  const [styles, setStyles] = useState<Record<string, string>>(() =>
    Object.fromEntries(profiles.map((p) => [p.id, p.resumeTemplateId])),
  );
  const [status, setStatus] = useState<{ text: string; error?: boolean } | null>(
    null,
  );

  function choose(resumeTemplateId: string) {
    const previous = styles[profileId];
    if (resumeTemplateId === previous) return;
    setStatus(null);
    setStyles((s) => ({ ...s, [profileId]: resumeTemplateId }));
    startTransition(async () => {
      try {
        await updateResumeStyle({ profileId, resumeTemplateId });
        setStatus({ text: "Resume style saved" });
      } catch {
        setStyles((s) => ({ ...s, [profileId]: previous }));
        setStatus({ text: "Could not save resume style", error: true });
      }
    });
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="text-sm font-semibold text-slate-900">Resume style</h2>
      <p className="mt-1 text-xs text-slate-500">
        Used for every new resume generated for this profile.
      </p>
      <select
        aria-label="Profile"
        value={profileId}
        disabled={pending}
        onChange={(e) => {
          setProfileId(e.target.value);
          setStatus(null);
        }}
        className="mt-3 h-10 w-full rounded-xl border border-slate-200 px-3 text-sm"
      >
        {profiles.map((p) => (
          <option key={p.id} value={p.id}>
            {p.label}
          </option>
        ))}
      </select>
      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {templates.map((t) => {
          const selected = styles[profileId] === t.id;
          return (
            <button
              key={t.id}
              type="button"
              aria-pressed={selected}
              disabled={pending}
              onClick={() => choose(t.id)}
              className={`rounded-xl border-2 p-2 text-center ${
                selected
                  ? "border-blue-600 bg-blue-50"
                  : "border-slate-200 hover:border-slate-300"
              }`}
            >
              <StylePreview id={t.id} />
              <span className="mt-2 block text-xs font-medium text-slate-700">
                {t.name}
              </span>
            </button>
          );
        })}
      </div>
      {status ? (
        <p
          role="status"
          className={`mt-3 text-sm ${status.error ? "text-red-600" : "text-emerald-600"}`}
        >
          {status.text}
        </p>
      ) : null}
    </section>
  );
}
