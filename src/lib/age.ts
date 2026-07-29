// Calendar-accurate age in whole years — year difference, minus one until
// the birthday has passed. Deliberately not the ms/365.25 approximation: that
// version misreports age by one on and around birthdays, and an off-by-one
// age on a medical record is the kind of small-wrong that erodes trust.
export function ageYears(
  dateOfBirth: string | Date | null | undefined,
  now: Date = new Date(),
): number | null {
  if (!dateOfBirth) return null;
  const dob = new Date(dateOfBirth);
  if (Number.isNaN(dob.getTime()) || dob > now) return null;

  let age = now.getFullYear() - dob.getFullYear();
  const birthdayPassed =
    now.getMonth() > dob.getMonth() ||
    (now.getMonth() === dob.getMonth() && now.getDate() >= dob.getDate());
  if (!birthdayPassed) age -= 1;
  return age;
}
