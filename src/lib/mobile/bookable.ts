/** The statuses a job takes a booking in from the phone. A Completed job
    is booked as it is and stays Completed: a return or warranty visit goes
    on the job it came from, so its hours count against that job, and the
    job is never reopened, so an invoice already approved or paid is never
    touched (Isaac, 10 December 2026, booking 3260: "It can stay completed
    probably, it may be warranty", then "Build it" to
    https://claude.ai/artifact/LX5gZJ8AJ8PxrdVET1UL7K; docs/warranty-plan.md
    keeps an invoiced job closed). ServiceM8 takes a visit on a Completed
    job: the clock's recorded time has gone onto them since 27 October. */
export const PHONE_BOOKABLE: readonly string[] = ["Quote", "Work Order", "Completed"];
