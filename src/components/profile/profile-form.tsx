"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { getCountries, getCountryCallingCode, parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js/max";
import { normalizeProfilePhone, profileSchema } from "@/lib/validation/profile";

export type ProfileFormValues = {
  name: string;
  dateOfBirth: string;
  gender: string;
  phone: string;
};

type ProfileFormProps = {
  username: string;
  initialValues: ProfileFormValues;
  mode: "setup" | "settings";
};

const genders = [
  { value: "", label: "Prefer not to say" },
  { value: "MALE", label: "Male" },
  { value: "FEMALE", label: "Female" },
  { value: "NON_BINARY", label: "Non-binary" },
];

const regionNames = new Intl.DisplayNames(["en"], { type: "region" });
const phoneCountries = getCountries()
  .map((code) => ({ code, name: regionNames.of(code) ?? code, callingCode: getCountryCallingCode(code) }))
  .sort((a, b) => a.name.localeCompare(b.name, "en"));

export default function ProfileForm({ username, initialValues, mode }: ProfileFormProps) {
  const router = useRouter();
  const formId = useId();
  const [savedPhone] = useState(() => parsePhoneNumberFromString(initialValues.phone, { extract: false }));
  const [values, setValues] = useState(() => ({ ...initialValues, phone: savedPhone?.nationalNumber ?? initialValues.phone }));
  const [phoneCountry, setPhoneCountry] = useState<CountryCode | "">(savedPhone?.country ?? "");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  function updateField(field: keyof ProfileFormValues, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    setSuccess(false);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSaving) return;
    setError("");
    setSuccess(false);
    setSessionExpired(false);

    const phone = normalizeProfilePhone(values.phone, phoneCountry || undefined);
    if (phone === null) {
      setError(phoneCountry ? "Enter a valid phone number for the selected country." : "Choose a country code or enter a full international phone number.");
      return;
    }
    const result = profileSchema.safeParse({ ...values, phone });
    if (!result.success) {
      setError(result.error.issues[0]?.message ?? "Check your profile details.");
      return;
    }

    setIsSaving(true);
    try {
      const response = await fetch("/api/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(result.data),
      });

      if (!response.ok) {
        if (response.status === 401) {
          setSessionExpired(true);
          setError("Your session has expired. Sign in again to save your profile.");
        } else if (response.status === 400) {
          setError("Check your profile details and try again.");
        } else if (response.status === 429) {
          setError("Too many attempts. Please wait before trying again.");
        } else {
          setError("Unable to save profile. Please try again.");
        }
        return;
      }

      if (mode === "setup") {
        router.push("/family");
      } else {
        setSuccess(true);
      }
      router.refresh();
    } catch {
      setError("Unable to save profile. Check your connection and try again.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className={mode === "settings" ? "mt-6" : ""}>
      <fieldset disabled={isSaving} className="space-y-5">
        <legend className="sr-only">Personal profile details</legend>
        <div>
          <label htmlFor={`${formId}-username`} className="mb-2 block text-sm font-medium text-slate-700">
            Username
          </label>
          <input
            id={`${formId}-username`}
            type="text"
            value={username}
            readOnly
            autoComplete="username"
            aria-describedby={`${formId}-username-help`}
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-500"
          />
          <p id={`${formId}-username-help`} className="mt-1.5 text-xs text-slate-500">
            Use this username to sign in. It cannot be changed here.
          </p>
        </div>

        <div>
          <label htmlFor={`${formId}-name`} className="mb-2 block text-sm font-medium text-slate-700">
            Full name
          </label>
          <input
            id={`${formId}-name`}
            name="name"
            type="text"
            required
            minLength={2}
            maxLength={100}
            value={values.name}
            onChange={(event) => updateField("name", event.target.value)}
            autoComplete="name"
            className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none transition focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
          />
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label htmlFor={`${formId}-date-of-birth`} className="mb-2 block text-sm font-medium text-slate-700">
              Date of birth
            </label>
            <input
              id={`${formId}-date-of-birth`}
              name="dateOfBirth"
              type="date"
              value={values.dateOfBirth}
              max={new Date().toISOString().slice(0, 10)}
              autoComplete="bday"
              onChange={(event) => updateField("dateOfBirth", event.target.value)}
              className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none transition focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
            />
          </div>
          <div>
            <label htmlFor={`${formId}-gender`} className="mb-2 block text-sm font-medium text-slate-700">
              Gender
            </label>
            <select
              id={`${formId}-gender`}
              name="gender"
              value={values.gender}
              onChange={(event) => updateField("gender", event.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm outline-none transition focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
            >
              {genders.map((gender) => <option key={gender.value} value={gender.value}>{gender.label}</option>)}
              {!genders.some((gender) => gender.value === values.gender) && <option value={values.gender}>{values.gender}</option>}
            </select>
          </div>
        </div>

        <div>
          <label htmlFor={`${formId}-phone`} className="mb-2 block text-sm font-medium text-slate-700">
            Phone number
          </label>
          <div className="grid gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <select
              aria-label="Phone country code"
              autoComplete="tel-country-code"
              value={phoneCountry}
              onChange={(event) => {
                setPhoneCountry(event.target.value as CountryCode | "");
                setError("");
                setSuccess(false);
              }}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-100"
            >
              <option value="">Select country code</option>
              {phoneCountries.map(({ code, name, callingCode }) => (
                <option key={code} value={code}>{name} (+{callingCode})</option>
              ))}
            </select>
            <input
              id={`${formId}-phone`}
              name="phone"
              type="tel"
              maxLength={40}
              value={values.phone}
              onChange={(event) => updateField("phone", event.target.value)}
              autoComplete="tel"
              placeholder={phoneCountry ? "Phone number" : "+ country code and number"}
              className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none transition focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
            />
          </div>
        </div>

        {error && (
          <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">
            {error}{" "}
            {sessionExpired && <Link href="/signin" className="font-semibold underline">Sign in</Link>}
          </p>
        )}
        {success && (
          <p role="status" className="flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700">
            <CheckCircle2 size={17} aria-hidden="true" />
            Profile saved successfully.
          </p>
        )}
        <div className="flex justify-end border-t border-slate-200 pt-5">
          <button
            type="submit"
            disabled={isSaving}
            aria-busy={isSaving}
            className={`${mode === "setup" ? "w-full " : ""}rounded-xl bg-teal-700 px-5 py-3 text-sm font-semibold text-white transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50`}
          >
            {isSaving ? "Saving..." : mode === "setup" ? "Continue" : "Save profile"}
          </button>
        </div>
      </fieldset>
    </form>
  );
}
