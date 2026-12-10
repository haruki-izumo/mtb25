"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Check, FileText, Loader2, X } from "lucide-react";
import { generateProfileResume } from "@/app/actions/resume-style";
import { cn } from "@/lib/utils";

export type ResumeTemplate = { id: string; name: string };

/**
 * "Resume style" button for a profile. Opens a popup of sample resumes
 * (public/resume-styles/<template id>.png); clicking one generates the
 * profile's resume in that style.
 */
export function ResumeStylePicker({
  profileId,
  templates,
  currentId,
}: {
  profileId: string;
  templates: ResumeTemplate[];
  currentId: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [generatingId, setGeneratingId] = useState<string | null>(null);
  const [done, setDone] = useState<{ id: string; url: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const selectedId = done?.id ?? currentId;
  const nameOf = (id: string) => templates.find((t) => t.id === id)?.name ?? id;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  function generate(id: string) {
    setError(null);
    setDone(null);
    setGeneratingId(id);
    startTransition(async () => {
      try {
        const result = await generateProfileResume({
          profileId,
          resumeTemplateId: id,
        });
        if (result.ok) {
          setDone({ id, url: result.url });
          router.refresh();
        } else {
          setError(result.error);
        }
      } catch {
        setError("Could not generate the resume");
      } finally {
        setGeneratingId(null);
      }
    });
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setError(null);
          setDone(null);
          setOpen(true);
        }}
        className="flex h-9 w-full items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50"
      >
        <FileText className="size-4 text-blue-600" />
        Select resume style
        <span className="ml-auto truncate text-xs font-normal text-slate-400">
          {nameOf(selectedId)}
        </span>
      </button>

      {open ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="resume-style-title"
            className="flex max-h-[90vh] w-full max-w-5xl flex-col rounded-2xl bg-white shadow-xl"
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4">
              <div>
                <h2
                  id="resume-style-title"
                  className="text-base font-semibold text-slate-900"
                >
                  Select a resume style
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Click a sample to generate this profile&apos;s resume in that
                  style. It replaces the current resume.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                autoFocus
                onClick={() => setOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="grid flex-1 grid-cols-2 gap-4 overflow-y-auto p-5 sm:grid-cols-3 lg:grid-cols-4">
              {templates.map((t) => {
                const selected = selectedId === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    aria-pressed={selected}
                    disabled={pending}
                    onClick={() => generate(t.id)}
                    className={cn(
                      "relative self-start rounded-xl border-2 p-2 text-left transition disabled:cursor-wait",
                      selected
                        ? "border-blue-600 bg-blue-50"
                        : "border-slate-200 hover:border-blue-300",
                    )}
                  >
                    <Image
                      src={`/resume-styles/${t.id}.png`}
                      alt={`Sample resume in the ${t.name} style`}
                      width={816}
                      height={1056}
                      unoptimized
                      className="h-auto w-full rounded border border-slate-100"
                    />
                    <span className="mt-2 flex items-center gap-1 text-sm font-medium text-slate-800">
                      {t.name}
                      {selected ? <Check className="size-4 text-blue-600" /> : null}
                    </span>
                    {generatingId === t.id ? (
                      <span className="absolute inset-0 flex items-center justify-center gap-2 rounded-xl bg-white/80 text-sm font-medium text-slate-700">
                        <Loader2 className="size-4 animate-spin" />
                        Generating…
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>

            {error || done ? (
              <div
                role="status"
                className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3 text-sm"
              >
                {error ? (
                  <p className="text-red-600">{error}</p>
                ) : done ? (
                  <>
                    <p className="text-emerald-700">
                      Resume generated in {nameOf(done.id)} style.
                    </p>
                    <a
                      href={done.url}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-xl bg-blue-600 px-4 py-2 font-medium text-white hover:bg-blue-700"
                    >
                      Open resume
                    </a>
                  </>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  );
}
