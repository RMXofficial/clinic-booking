import { z } from "zod";
import { isValidDate } from "./time.ts";

/** One line or more of text. PostgreSQL cannot store the NUL character, so it is refused here. */
const text = z.string().trim().refine((value) => !value.includes("\0"), "Remove the invalid character.");

const email = z.string().trim().toLowerCase().max(254).pipe(z.email("Enter a valid e-mail address."));

// Long limits cost time in the hash function, so there is a maximum too.
export const loginInput = z.object({ email, password: z.string().min(1, "Enter your password.").max(128) });

export const registerInput = z.object({
  email,
  password: z.string().min(12, "Use at least 12 characters.").max(128, "Use at most 128 characters."),
  fullName: text.min(1, "Enter your name.").max(100),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9 ()/-]{5,29}$/, "Enter a valid phone number."),
});

export const bookingInput = z.object({
  doctorId: z.uuid(),
  startsAt: z.iso.datetime({ offset: true }).transform((value) => new Date(value)),
  reason: text.min(1, "Say briefly why you are coming.").max(500, "Keep it under 500 characters."),
});

export const dateInput = z.string().refine(isValidDate, "Use a real date as YYYY-MM-DD.");

const minute = z.number().int().min(0).max(1440);

export const hoursInput = z.object({
  hours: z
    .array(
      z
        .object({ weekday: z.number().int().min(1).max(7), startMinute: minute, endMinute: minute })
        .refine((entry) => entry.startMinute < entry.endMinute, "Closing time must be after opening time."),
    )
    .max(28)
    .refine(
      (hours) =>
        !hours.some((a, i) =>
          hours.some(
            (b, j) => i < j && a.weekday === b.weekday && a.startMinute < b.endMinute && b.startMinute < a.endMinute,
          ),
        ),
      "Hours on the same day must not overlap.",
    ),
});

export const webhookEvent = z.object({
  id: z.string().min(1).max(100),
  type: z.enum(["payment.succeeded", "payment.failed"]),
  data: z.object({
    reference: z.uuid(),
    amountCents: z.number().int().positive(),
    currency: z.string().length(3),
  }),
});
