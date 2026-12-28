# 1. Product requirements

## Problem

Linden Street Clinic (fictional) takes bookings by phone. Two receptionists write into the same calendar, so a doctor is sometimes booked twice, and patients who do not show up have not paid.

## Users

| Role | Needs |
| --- | --- |
| Visitor | see doctors and free times without an account |
| Patient | book a free time, pay for it, see and cancel own appointments |
| Doctor | see own schedule, with the patient's name, phone and reason |
| Administrator | change working hours, see all appointments, see which payments need a refund |

## Requirements

| ID | Requirement |
| --- | --- |
| R1 | A visitor sees free times for a doctor for the next 90 days. |
| R2 | A visitor can register as a patient. Doctors and administrators are created by the clinic, never by registration. |
| R3 | A signed-in patient books a free time. It is held for 15 minutes until paid. |
| R4 | **A doctor never has two overlapping appointments**, whatever the timing of requests. The same holds for a patient. |
| R5 | The appointment is confirmed only when the payment provider reports success with a valid signature. A repeated report changes nothing. |
| R6 | An unpaid hold stops blocking the time when it expires. |
| R7 | A patient can cancel an own appointment before it starts; an administrator can cancel any that has not started. If it was paid, it is marked "refund due". |
| R8 | A payment that arrives after the appointment was cancelled is marked "refund due", never lost. |
| R9 | A patient sees only own data. A doctor sees only own schedule and those patients. Checked on the server. |
| R10 | An administrator edits a doctor's weekly hours. Existing appointments stay; the administrator is told how many now fall outside. |
| R11 | Times are shown in the clinic's time zone and stay right across daylight saving changes. |
| R12 | Repeated failed logins are slowed down. |
| R13 | Usable with a keyboard and at 375 px width. |

## Out of scope

Medical records, real card payments or refunds, e-mail and SMS, forgotten password, sign-in with Google, holidays and one-off absences, more than one clinic, translations.
