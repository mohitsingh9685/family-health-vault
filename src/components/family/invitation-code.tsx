"use client";

import { useState } from "react";

type InvitationCodeProps = {
  familyId: string;
  isOwner: boolean;
};

export function InvitationCode({
  familyId,
  isOwner,
}: InvitationCodeProps) {
  const [code, setCode] = useState("");
  const [copyStatus, setCopyStatus] = useState<{ code: string; copied: boolean }>();
  const [error, setError] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);

  // [Family Dashboard → Invitation API]
  // Generate a new invitation code for this family.
  async function generateCode() {
    setError("");
    setIsGenerating(true);

    try {
      const response = await fetch(
        `/api/families/${familyId}/invitations`,
        {
          method: "POST",
        }
      );

      const data = await response.json();

      // [Invitation API → Family Dashboard]
      // Display only the newly generated code.
      if (!response.ok) {
        setError(data.error ?? "Failed to generate code.");
        return;
      }

      setCopyStatus(undefined);
      setCode(data.code);
    } catch {
      // [Network → Family Dashboard]
      setError("Something went wrong. Please try again.");
    } finally {
      setIsGenerating(false);
    }
  }

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(code);
      setCopyStatus({ code, copied: true });
    } catch {
      setCopyStatus({ code, copied: false });
    }
  }

  const copied = copyStatus?.code === code && copyStatus.copied;

  // [Authorization → Family Dashboard]
  // Non-owners should not see the invitation controls.
  if (!isOwner) {
    return null;
  }

  return (
    <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      {/* [Family Dashboard → Invitation] */}
      <h2 className="text-xl font-semibold text-slate-950">
        Invite a family member
      </h2>

      <p className="mt-2 text-sm text-slate-600">
        Generate a code and share it with the person you want
        to invite.
      </p>

      <button type="button"
      onClick={generateCode}
      disabled={isGenerating}
      className="mt-5 rounded-lg bg-slate-950 px-4 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50" aria-busy={isGenerating}>{isGenerating ? "Generating..." : "Generate invitation code"}</button>

      {/* [Invitation API → Code Display]
          The raw code is shown only after successful generation. */}
      {code && (
        <div className="mt-5 rounded-lg bg-slate-50 p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Invitation code
          </p>

          <div className="mt-2 flex flex-wrap items-center gap-3">
            <p className="break-all font-mono text-xl font-bold tracking-widest text-slate-950">
              {code}
            </p>
            <button
              type="button"
              onClick={copyCode}
              disabled={isGenerating}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-teal-700 hover:bg-teal-50 focus-visible:outline-2 focus-visible:outline-teal-700 disabled:opacity-50"
              aria-label={copied ? "Invitation code copied" : "Copy invitation code"}
            >
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <p role="status" className={copyStatus?.code === code && !copied ? "mt-2 text-sm text-slate-600" : "sr-only"}>
            {copyStatus?.code === code && (copied
              ? "Invitation code copied."
              : "Couldn’t copy the code. Select it and copy it manually.")}
          </p>

          <p className="mt-2 text-sm text-slate-500">
            Share this code with the family member. It expires
            after 7 days and can only be used once.
          </p>
        </div>
      )}

      {error && (
        <p
          role="alert"
          className="mt-3 text-sm font-medium text-red-600"
        >
          {error}
        </p>
      )}
    </div>
  );
}
