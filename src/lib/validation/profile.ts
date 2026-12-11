import { parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js/max";
import { z } from "zod";

export function normalizeProfilePhone(value: string, country?: CountryCode) {
  const input = value.trim();
  if (!input) return "";
  if (!country && !input.startsWith("+")) return null;
  const number = parsePhoneNumberFromString(input, { defaultCountry: country, extract: false });
  if (!number?.isValid() || !number.country || number.ext || (country && country !== number.country)) return null;
  return number.number;
}

// [Profile Setup UI → Profile API]
// Validates profile data before it is written to PostgreSQL.
export const profileSchema = z.object({
  // Required because the dashboard needs a display name.
  name: z
    .string()
    .trim()
    .min(2, "Name must contain at least 2 characters")
    .max(100, "Name is too long"),

  // Store DOB instead of age because DOB does not change.
  dateOfBirth: z.iso.date().refine((date) => date <= new Date().toISOString().slice(0, 10), "Date of birth cannot be in the future").optional().or(z.literal("")),

  gender: z.string().trim().max(50).optional().or(z.literal("")),

  phone: z.string().trim().max(40).transform((value, context) => {
    const normalized = normalizeProfilePhone(value);
    if (normalized !== null) return normalized;
    context.addIssue({ code: "custom", message: "Enter a valid international phone number." });
    return z.NEVER;
  }).optional(),
});

export type ProfileInput = z.infer<typeof profileSchema>;
