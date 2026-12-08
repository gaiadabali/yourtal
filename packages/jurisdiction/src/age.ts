/**
 * Turning a date of birth into an age, and an age into the adult check.
 * `identity.user_profile` stores `date_of_birth` and nothing else
 * age-related; age is computed at read time, from here, never stored, so it
 * cannot drift the day a birthday passes.
 */

/**
 * Whole years between a date of birth and `now`, using UTC calendar fields
 * throughout so the answer does not depend on the server's local timezone.
 * `dateOfBirth` is an ISO date string (`YYYY-MM-DD`, matching the Postgres
 * `date` column `identity.user_profile.date_of_birth` reads back as).
 */
export function ageYearsFrom(dateOfBirth: string, now: Date): number {
  const dob = new Date(dateOfBirth);
  let age = now.getUTCFullYear() - dob.getUTCFullYear();
  const hadBirthdayThisYear =
    now.getUTCMonth() > dob.getUTCMonth() ||
    (now.getUTCMonth() === dob.getUTCMonth() && now.getUTCDate() >= dob.getUTCDate());
  if (!hadBirthdayThisYear) age -= 1;
  return age;
}

/** Accounts exist only for adults: 18 whole years or more. */
export function isAdultAge(ageYears: number): boolean {
  return ageYears >= 18;
}
