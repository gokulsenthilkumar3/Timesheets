/**
 * Which api calls only READ. Everything else is treated as a write and makes every window refresh ('changed').
 * A read mistaken for a write makes the UI reload itself forever; a write mistaken for a read leaves stale screens.
 * channels.test.ts forces every exported api function to be classified on purpose.
 */
export const READ_CALL = /^(get|getIdlePending|getSnoozes|list|lists|today|day|dayLog|insights|report|entries|entrySessions|weekGrid|missing|openDays|quickTasks|hasWork)/
export const isReadCall = (name: string) => READ_CALL.test(name)
