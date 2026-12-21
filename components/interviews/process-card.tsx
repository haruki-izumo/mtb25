"use client";

import { useState, useTransition } from "react";
import { ExternalLink, FileText, Pencil, Star, Trash2 } from "lucide-react";
import {
  addRoundToProcess,
  deleteProcess,
  updateProcessDetails,
  updateProcessNote,
  updateProcessStatus,
  updateRound,
  updateRoundTimes,
} from "@/app/actions/interviews";
import {
  extractJobDescriptionFile,
  uploadResumeFile,
} from "@/app/actions/uploads";
import { clockInZone, parseInterviewWallTime, timeInZone } from "@/lib/interview-time";
import { isJobDescriptionFile } from "@/lib/job-description";
import { getStatusConfig, STATUS_CONFIG } from "@/lib/status";
import {
  PHONE_CALL_DIRECTION_LABELS,
  ROUND_OUTCOME_CONFIG,
  ROUND_TYPE_CONFIG,
} from "@/lib/rounds";
import { PhoneCallDirectionField } from "@/components/booking/phone-call-direction-field";
import { BOOKING_DURATIONS, type BookingDuration } from "@/lib/availability";
import { countryFlag, DEFAULT_TIMEZONE } from "@/lib/timezone";
import { cn } from "@/lib/utils";
import type {
  PhoneCallDirection,
  ProcessStatus,
  RoundOutcome,
  RoundType,
} from "@prisma/client";

type Round = {
  id: string;
  roundNumber: number;
  type: keyof typeof ROUND_TYPE_CONFIG;
  startAt: string;
  endAt: string;
  interviewerName: string;
  clientInterviewerName: string;
  clientInterviewerAbout: string | null;
  meetingLink: string | null;
  phoneCallDirection: PhoneCallDirection | null;
  outcome: RoundOutcome;
  rating: number | null;
  feedback: string | null;
};

export type ProcessCardData = {
  id: string;
  companyName: string;
  jobTitle: string;
  jobUrl: string | null;
  jobDescription: string | null;
  resumeFileUrl: string | null;
  status: ProcessStatus;
  note: string | null;
  profileId: string;
  profile: {
    code: string;
    displayName: string;
    country: string;
  };
  roundCount: number;
  nextRoundAt: string | null;
  daysUntil: number | null;
  needsUpdate: boolean;
  rounds: Round[];
};

export function ProcessCard({
  process,
  isAdmin = false,
  readOnly = false,
  timeZone = DEFAULT_TIMEZONE,
  canEdit = false,
  canGiveFeedback = false,
}: {
  process: ProcessCardData;
  isAdmin?: boolean;
  readOnly?: boolean;
  timeZone?: string;
  /** Creator of the interview or admin (CEO). */
  canEdit?: boolean;
  /** Read-only viewers (interviewers) may still rate and comment on rounds. */
  canGiveFeedback?: boolean;
}) {
  const canOpenRound = !readOnly || canGiveFeedback;
  const config = getStatusConfig(process.status);
  const Icon = config.icon;
  const [note, setNote] = useState(process.note ?? "");
  const [pending, startTransition] = useTransition();
  const [editingRound, setEditingRound] = useState<Round | null>(null);
  const [addingRound, setAddingRound] = useState(false);
  const [editingDetails, setEditingDetails] = useState(false);

  return (
    <article
      className={cn(
        "rounded-2xl border bg-white p-4 shadow-sm",
        process.needsUpdate ? "border-red-300" : "border-slate-200",
        pending && "opacity-70",
      )}
    >
      <div className="flex flex-wrap items-start gap-3">
        <span
          className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl"
          style={{ backgroundColor: `${config.color}22`, color: config.color }}
        >
          <Icon className="size-5" />
        </span>

        <div className="min-w-0 flex-1">
          <h3 className="truncate text-base font-semibold text-slate-900">
            {process.companyName} · {process.jobTitle}
          </h3>
          <p className="mt-0.5 text-sm text-slate-500">
            {countryFlag(process.profile.country)} {process.profile.code}.
            {process.profile.displayName} · {process.roundCount} rounds
            {process.nextRoundAt
              ? ` · Next: ${timeInZone(process.nextRoundAt, timeZone, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`
              : ""}
          </p>
          <div className="mt-2 flex flex-wrap gap-2 text-xs">
            {process.jobUrl ? (
              <a
                href={process.jobUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-1 font-medium text-slate-700 hover:bg-slate-200"
              >
                <ExternalLink className="size-3" /> Job link
              </a>
            ) : null}
            {process.resumeFileUrl ? (
              <a
                href={process.resumeFileUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-1 font-medium text-slate-700 hover:bg-slate-200"
              >
                <FileText className="size-3" /> Resume
              </a>
            ) : null}
          </div>
          {process.jobDescription ? (
            <details className="mt-2 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2">
              <summary className="cursor-pointer text-xs font-semibold text-slate-600">
                Job description
              </summary>
              <p className="mt-2 whitespace-pre-wrap text-xs text-slate-600">
                {process.jobDescription}
              </p>
            </details>
          ) : null}
        </div>

        <div className="flex w-full flex-wrap items-center gap-2 pl-13 min-[700px]:w-auto min-[700px]:pl-0">
          {process.daysUntil != null && process.daysUntil >= 0 ? (
            <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
              in {process.daysUntil} day{process.daysUntil === 1 ? "" : "s"}
            </span>
          ) : null}

          <select
            value={process.status}
            disabled={readOnly}
            onChange={(e) => {
              if (readOnly) return;
              const status = e.target.value as ProcessStatus;
              startTransition(async () => {
                await updateProcessStatus({ processId: process.id, status });
              });
            }}
            className="h-8 rounded-full border border-slate-200 px-3 text-xs font-semibold disabled:cursor-default disabled:bg-white"
            style={{ color: config.color }}
          >
            {Object.values(STATUS_CONFIG).map((s) => (
              <option key={s.status} value={s.status}>
                {s.label}
              </option>
            ))}
          </select>

          {canEdit && !readOnly ? (
            <button
              type="button"
              title="Edit interview"
              className="inline-flex size-8 items-center justify-center rounded-lg text-slate-400 hover:bg-blue-50 hover:text-blue-600"
              onClick={() => setEditingDetails(true)}
            >
              <Pencil className="size-4" />
            </button>
          ) : null}

          {readOnly ? null : (
            <button
              type="button"
              title="Delete process"
              className="inline-flex size-8 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600"
              onClick={() => {
                if (!confirm(`Delete ${process.companyName} process?`)) return;
                startTransition(async () => {
                  await deleteProcess(process.id);
                });
              }}
            >
              <Trash2 className="size-4" />
            </button>
          )}
        </div>
      </div>

      <input
        value={note}
        readOnly={readOnly}
        onChange={(e) => {
          if (readOnly) return;
          setNote(e.target.value);
        }}
        onBlur={() => {
          if (readOnly) return;
          if (note === (process.note ?? "")) return;
          startTransition(async () => {
            await updateProcessNote({ processId: process.id, note });
          });
        }}
        placeholder={readOnly ? "No note" : "Add a note…"}
        className="mt-3 h-9 w-full rounded-xl border border-slate-100 bg-slate-50 px-3 text-sm outline-none focus:border-slate-200 focus:bg-white read-only:cursor-default"
      />

      <div className="mt-4 flex gap-3 overflow-x-auto pb-1">
        {process.rounds.map((round) => {
          const type = ROUND_TYPE_CONFIG[round.type];
          const outcome = ROUND_OUTCOME_CONFIG[round.outcome];
          const TypeIcon = type.icon;
          const OutcomeIcon = outcome.icon;
          return (
            <button
              key={round.id}
              type="button"
              onClick={() => {
                if (canOpenRound) setEditingRound(round);
              }}
              className={cn(
                "w-56 shrink-0 rounded-xl border border-slate-200 bg-slate-50/80 p-3 text-left",
                canOpenRound
                  ? "transition hover:border-slate-300 hover:bg-white"
                  : "cursor-default",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex size-6 items-center justify-center rounded-full bg-slate-900 text-[11px] font-bold text-white">
                  {round.roundNumber}
                </span>
                <OutcomeIcon className="size-4" style={{ color: outcome.color }} />
              </div>
              <div className="mt-2 flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <TypeIcon className="size-3.5" style={{ color: type.color }} />
                {type.label}
                {round.phoneCallDirection
                  ? ` · ${PHONE_CALL_DIRECTION_LABELS[round.phoneCallDirection]}`
                  : ""}
              </div>
              <p className="mt-1 text-xs text-slate-500">
                {timeInZone(round.startAt, timeZone, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" })}
                {" – "}
                {timeInZone(round.endAt, timeZone, {
                  ...(clockInZone(round.startAt, timeZone).slice(0, 10) !== clockInZone(round.endAt, timeZone).slice(0, 10)
                    ? { month: "short", day: "numeric" } : {}),
                  hour: "numeric", minute: "2-digit", timeZoneName: "short",
                })}
              </p>
              <p className="mt-1 truncate text-xs text-slate-600">
                Ours: {round.interviewerName}
              </p>
              {round.clientInterviewerName ? (
                <p
                  className="mt-0.5 truncate text-xs text-slate-500"
                  title={round.clientInterviewerAbout ?? undefined}
                >
                  Client: {round.clientInterviewerName}
                </p>
              ) : null}
              <div className="mt-2 flex gap-0.5">
                {[1, 2, 3, 4, 5].map((n) => (
                  <Star
                    key={n}
                    className={cn(
                      "size-3.5",
                      round.rating && n <= round.rating
                        ? "fill-amber-400 text-amber-400"
                        : "text-slate-300",
                    )}
                  />
                ))}
              </div>
              {round.feedback ? (
                <p className="mt-2 line-clamp-2 text-xs text-slate-500">
                  {round.feedback}
                </p>
              ) : null}
            </button>
          );
        })}

        {readOnly ? null : (
          <button
            type="button"
            onClick={() => setAddingRound(true)}
            className="flex w-40 shrink-0 items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white text-sm text-slate-500 transition hover:border-blue-300 hover:text-blue-600"
          >
            + Add round
          </button>
        )}
      </div>

      {editingRound ? (
        <RoundEditDialog
          round={editingRound}
          onClose={() => setEditingRound(null)}
          onSave={(data) => {
            startTransition(async () => {
              await updateRound(data);
              setEditingRound(null);
            });
          }}
        />
      ) : null}

      {editingDetails ? (
        <EditProcessDialog
          process={process}
          timeZone={timeZone}
          onClose={() => setEditingDetails(false)}
        />
      ) : null}

      {addingRound ? (
        <AddRoundDialog
          processId={process.id}
          timeZone={timeZone}
          isAdmin={isAdmin}
          onClose={() => setAddingRound(false)}
          onSaved={() => setAddingRound(false)}
        />
      ) : null}
    </article>
  );
}

const INPUT_CLASS =
  "h-10 w-full rounded-xl border border-slate-200 px-3 text-sm";
const FILE_INPUT_CLASS =
  "block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-200 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-slate-800";

function EditProcessDialog({
  process,
  timeZone,
  onClose,
}: {
  process: ProcessCardData;
  timeZone: string;
  onClose: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [companyName, setCompanyName] = useState(process.companyName);
  const [jobTitle, setJobTitle] = useState(process.jobTitle);
  const [jobUrl, setJobUrl] = useState(process.jobUrl ?? "");
  const [jobDescription, setJobDescription] = useState(
    process.jobDescription ?? "",
  );
  const [resumeFileUrl, setResumeFileUrl] = useState(
    process.resumeFileUrl ?? "",
  );
  const [resumeFileName, setResumeFileName] = useState<string | null>(null);
  // Round times are edited as wall-clock time in the viewer's timezone.
  const [roundTimes, setRoundTimes] = useState(() =>
    process.rounds.map((r) => ({
      roundId: r.id,
      roundNumber: r.roundNumber,
      type: r.type,
      start: clockInZone(r.startAt, timeZone).slice(0, 16),
      duration: Math.round(
        (new Date(r.endAt).getTime() - new Date(r.startAt).getTime()) / 60000,
      ),
    })),
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-xl">
        <h4 className="text-lg font-semibold text-slate-900">Edit interview</h4>
        <p className="text-sm text-slate-500">
          {countryFlag(process.profile.country)} {process.profile.code}.
          {process.profile.displayName}
        </p>

        <div className="mt-4 space-y-3">
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-slate-700">Company</span>
            <input
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              className={INPUT_CLASS}
            />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-slate-700">Job title</span>
            <input
              value={jobTitle}
              onChange={(e) => setJobTitle(e.target.value)}
              className={INPUT_CLASS}
            />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-slate-700">Job link</span>
            <input
              value={jobUrl}
              onChange={(e) => setJobUrl(e.target.value)}
              placeholder="https://…"
              className={INPUT_CLASS}
            />
          </label>

          <div className="space-y-1.5 text-sm">
            <span className="block font-medium text-slate-700">
              Job description
            </span>
            <textarea
              value={jobDescription}
              onChange={(e) => setJobDescription(e.target.value)}
              rows={6}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              placeholder="Paste the job description, or load it from a file below"
            />
            <input
              type="file"
              accept=".txt,.pdf,text/plain,application/pdf"
              className={FILE_INPUT_CLASS}
              onChange={(e) => {
                const input = e.target;
                const file = input.files?.[0];
                if (!file) return;
                setError(null);
                if (!isJobDescriptionFile(file)) {
                  setError("Job description must be a .txt or .pdf file");
                  input.value = "";
                  return;
                }
                startTransition(async () => {
                  const fd = new FormData();
                  fd.set("file", file);
                  const result = await extractJobDescriptionFile(fd);
                  if (!result.ok) {
                    setError(result.error);
                    input.value = "";
                    return;
                  }
                  setJobDescription(result.text);
                });
              }}
            />
          </div>

          <div className="space-y-1.5 text-sm">
            <span className="block font-medium text-slate-700">Resume</span>
            {resumeFileUrl ? (
              <div className="flex items-center gap-2 text-xs">
                <a
                  href={resumeFileUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-1 font-medium text-slate-700 hover:bg-slate-200"
                >
                  <FileText className="size-3" />
                  {resumeFileName ?? "Current resume"}
                </a>
                <button
                  type="button"
                  onClick={() => {
                    setResumeFileUrl("");
                    setResumeFileName(null);
                  }}
                  className="text-slate-400 hover:text-red-600"
                >
                  Remove
                </button>
              </div>
            ) : (
              <p className="text-xs text-slate-400">No resume attached</p>
            )}
            <input
              type="file"
              accept=".pdf,.doc,.docx,.txt,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
              className={FILE_INPUT_CLASS}
              onChange={(e) => {
                const input = e.target;
                const file = input.files?.[0];
                if (!file) return;
                setError(null);
                startTransition(async () => {
                  const fd = new FormData();
                  fd.set("file", file);
                  const result = await uploadResumeFile(fd);
                  if (!result.ok) {
                    setError(result.error);
                    input.value = "";
                    return;
                  }
                  setResumeFileUrl(result.url);
                  setResumeFileName(file.name);
                });
              }}
            />
          </div>

          {roundTimes.length > 0 ? (
            <div className="space-y-1.5 text-sm">
              <span className="block font-medium text-slate-700">
                Round times{" "}
                <span className="font-normal text-slate-400">({timeZone})</span>
              </span>
              {roundTimes.map((rt, i) => {
                const durations = (BOOKING_DURATIONS as readonly number[]).includes(
                  rt.duration,
                )
                  ? BOOKING_DURATIONS
                  : [...BOOKING_DURATIONS, rt.duration].sort((a, b) => a - b);
                const update = (patch: Partial<typeof rt>) =>
                  setRoundTimes((prev) =>
                    prev.map((p, j) => (j === i ? { ...p, ...patch } : p)),
                  );
                return (
                  <div key={rt.roundId} className="flex items-center gap-2">
                    <span className="w-24 shrink-0 truncate text-xs text-slate-500">
                      {rt.roundNumber}. {ROUND_TYPE_CONFIG[rt.type].label}
                    </span>
                    <input
                      type="datetime-local"
                      value={rt.start}
                      onChange={(e) => update({ start: e.target.value })}
                      className="h-10 min-w-0 flex-1 rounded-xl border border-slate-200 px-3 text-sm"
                    />
                    <select
                      value={rt.duration}
                      onChange={(e) => update({ duration: Number(e.target.value) })}
                      className="h-10 w-24 shrink-0 rounded-xl border border-slate-200 px-2 text-sm"
                    >
                      {durations.map((d) => (
                        <option key={d} value={d}>
                          {d} min
                        </option>
                      ))}
                    </select>
                  </div>
                );
              })}
            </div>
          ) : null}

          {error ? (
            <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">
              {error}
            </p>
          ) : null}
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-xl px-4 text-sm text-slate-600 hover:bg-slate-100"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={pending}
            className="h-9 rounded-xl bg-blue-600 px-4 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            onClick={() => {
              setError(null);
              if (!companyName.trim() || !jobTitle.trim()) {
                setError("Company and job title are required");
                return;
              }
              if (roundTimes.some((rt) => !rt.start)) {
                setError("Every round needs a start time");
                return;
              }
              const rounds: { roundId: string; startAt: string; endAt: string }[] = [];
              for (const rt of roundTimes) {
                const original = process.rounds.find((round) => round.id === rt.roundId);
                if (!original) continue;
                const sameStart = rt.start === clockInZone(original.startAt, timeZone).slice(0, 16);
                const sameDuration = rt.duration === Math.round(
                  (new Date(original.endAt).getTime() - new Date(original.startAt).getTime()) / 60_000,
                );
                if (sameStart && sameDuration) continue; // Do not reinterpret existing UTC values.
                const parsed = sameStart
                  ? { ok: true as const, startAt: original.startAt }
                  : parseInterviewWallTime(rt.start, timeZone);
                if (!parsed.ok) {
                  setError(`Round ${rt.roundNumber}: ${parsed.error}`);
                  return;
                }
                rounds.push({
                  roundId: rt.roundId,
                  startAt: parsed.startAt,
                  endAt: new Date(new Date(parsed.startAt).getTime() + rt.duration * 60_000).toISOString(),
                });
              }
              startTransition(async () => {
                const timesResult = await updateRoundTimes({
                  processId: process.id,
                  rounds,
                });
                if (!timesResult.ok) {
                  setError(timesResult.error);
                  return;
                }
                const result = await updateProcessDetails({
                  processId: process.id,
                  companyName,
                  jobTitle,
                  jobUrl,
                  jobDescription,
                  resumeFileUrl,
                });
                if (!result.ok) {
                  setError(result.error);
                  return;
                }
                onClose();
              });
            }}
          >
            {pending ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}

function AddRoundDialog({
  processId,
  timeZone,
  isAdmin,
  onClose,
  onSaved,
}: {
  processId: string;
  timeZone: string;
  isAdmin: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [type, setType] = useState<RoundType>("TECH");
  const [phoneCallDirection, setPhoneCallDirection] =
    useState<PhoneCallDirection>("INCOMING");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [duration, setDuration] = useState<BookingDuration>(60);
  const [localStart, setLocalStart] = useState("");
  const [interviewerName, setInterviewerName] = useState("");
  const [clientInterviewerName, setClientInterviewerName] = useState("");
  const [clientInterviewerAbout, setClientInterviewerAbout] = useState("");
  const [meetingLink, setMeetingLink] = useState("");
  const [overrideAvailability, setOverrideAvailability] = useState(false);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-5 shadow-xl">
        <h4 className="text-lg font-semibold text-slate-900">Add round</h4>
        <div className="mt-4 space-y-3">
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-slate-700">Type</span>
            <select
              value={type}
              onChange={(e) => setType(e.target.value as RoundType)}
              className="h-10 w-full rounded-xl border border-slate-200 px-3"
            >
              {Object.entries(ROUND_TYPE_CONFIG).map(([key, val]) => (
                <option key={key} value={key}>
                  {val.label}
                </option>
              ))}
            </select>
          </label>
          <PhoneCallDirectionField
            type={type}
            value={phoneCallDirection}
            onChange={setPhoneCallDirection}
            phoneNumber={phoneNumber}
            onPhoneNumberChange={setPhoneNumber}
          />
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-slate-700">
              Start ({timeZone})
            </span>
            <input
              type="datetime-local"
              value={localStart}
              onChange={(e) => setLocalStart(e.target.value)}
              className="h-10 w-full rounded-xl border border-slate-200 px-3"
              required
            />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-slate-700">Duration</span>
            <select
              value={duration}
              onChange={(e) =>
                setDuration(Number(e.target.value) as BookingDuration)
              }
              className="h-10 w-full rounded-xl border border-slate-200 px-3"
            >
              {BOOKING_DURATIONS.map((d) => (
                <option key={d} value={d}>
                  {d} min
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-slate-700">
              Our interviewer
            </span>
            <input
              value={interviewerName}
              onChange={(e) => setInterviewerName(e.target.value)}
              className="h-10 w-full rounded-xl border border-slate-200 px-3"
              required
            />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-slate-700">
              Client interviewer name
            </span>
            <input
              value={clientInterviewerName}
              onChange={(e) => setClientInterviewerName(e.target.value)}
              className="h-10 w-full rounded-xl border border-slate-200 px-3"
              placeholder="Name at the hiring company"
              required
            />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-slate-700">
              About client interviewer
            </span>
            <textarea
              value={clientInterviewerAbout}
              onChange={(e) => setClientInterviewerAbout(e.target.value)}
              rows={3}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              placeholder="Role, background, what to expect…"
              required
            />
          </label>
          {type === "PHONE_CALL" ? null : (
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-slate-700">
                Meeting link
              </span>
              <input
                value={meetingLink}
                onChange={(e) => setMeetingLink(e.target.value)}
                className="h-10 w-full rounded-xl border border-slate-200 px-3"
                placeholder="https://…"
              />
            </label>
          )}
          {isAdmin ? (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={overrideAvailability}
                onChange={(e) => setOverrideAvailability(e.target.checked)}
              />
              Override availability
            </label>
          ) : null}
          {error ? (
            <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">
              {error}
            </p>
          ) : null}
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-xl px-4 text-sm text-slate-600 hover:bg-slate-100"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={pending}
            className="h-9 rounded-xl bg-blue-600 px-4 text-sm font-medium text-white disabled:opacity-50"
            onClick={() => {
              setError(null);
              if (!localStart || !interviewerName.trim()) {
                setError("Start time and our interviewer are required");
                return;
              }
              if (!clientInterviewerName.trim()) {
                setError("Client interviewer name is required");
                return;
              }
              if (clientInterviewerAbout.trim().length < 10) {
                setError("Add a short about for the client interviewer");
                return;
              }
              const start = parseInterviewWallTime(localStart, timeZone);
              if (!start.ok) {
                setError(start.error);
                return;
              }
              startTransition(async () => {
                const result = await addRoundToProcess({
                  processId,
                  startAt: start.startAt,
                  durationMinutes: duration,
                  type,
                  interviewerName: interviewerName.trim(),
                  clientInterviewerName: clientInterviewerName.trim(),
                  clientInterviewerAbout: clientInterviewerAbout.trim(),
                  meetingLink: type === "PHONE_CALL" ? "" : meetingLink.trim(),
                  phoneCallDirection:
                    type === "PHONE_CALL" ? phoneCallDirection : undefined,
                  phoneNumber:
                    type === "PHONE_CALL" && phoneCallDirection === "OUTGOING"
                      ? phoneNumber.trim()
                      : undefined,
                  overrideAvailability,
                });
                if (!result.ok) {
                  setError(result.error);
                  return;
                }
                onSaved();
              });
            }}
          >
            {pending ? "Saving…" : "Add round"}
          </button>
        </div>
      </div>
    </div>
  );
}

function RoundEditDialog({
  round,
  onClose,
  onSave,
}: {
  round: Round;
  onClose: () => void;
  onSave: (data: {
    roundId: string;
    outcome: RoundOutcome;
    rating: number | null;
    feedback: string | null;
  }) => void;
}) {
  const [outcome, setOutcome] = useState(round.outcome);
  const [rating, setRating] = useState<number | null>(round.rating);
  const [feedback, setFeedback] = useState(round.feedback ?? "");

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-5 shadow-xl">
        <h4 className="text-lg font-semibold text-slate-900">
          Edit round {round.roundNumber}
        </h4>
        <div className="mt-4 space-y-3">
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-slate-700">Outcome</span>
            <select
              value={outcome}
              onChange={(e) => setOutcome(e.target.value as RoundOutcome)}
              className="h-10 w-full rounded-xl border border-slate-200 px-3"
            >
              {Object.entries(ROUND_OUTCOME_CONFIG).map(([key, val]) => (
                <option key={key} value={key}>
                  {val.label}
                </option>
              ))}
            </select>
          </label>
          <div>
            <span className="mb-1 block text-sm font-medium text-slate-700">
              Rating
            </span>
            <div className="flex gap-1">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setRating(rating === n ? null : n)}
                >
                  <Star
                    className={cn(
                      "size-6",
                      rating && n <= rating
                        ? "fill-amber-400 text-amber-400"
                        : "text-slate-300",
                    )}
                  />
                </button>
              ))}
            </div>
          </div>
          <p className="text-xs text-slate-500">
            Saving a rating and feedback on a pending meeting moves this interview to Done.
          </p>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-slate-700">
              Feedback
            </span>
            <textarea
              value={feedback}
              onChange={(e) => setFeedback(e.target.value)}
              rows={4}
              className="w-full rounded-xl border border-slate-200 px-3 py-2"
            />
          </label>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-xl px-4 text-sm text-slate-600 hover:bg-slate-100"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() =>
              onSave({
                roundId: round.id,
                outcome,
                rating,
                feedback: feedback || null,
              })
            }
            className="h-9 rounded-xl bg-blue-600 px-4 text-sm font-medium text-white hover:bg-blue-700"
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
