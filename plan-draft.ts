// What a plan's draft is, without Pi: how long its title and its text may be, and how a title is written.

/** The longest title GitHub takes. */
export const PLAN_TITLE_MAX = 256;

/** The longest text GitHub takes for an issue. */
export const PLAN_TEXT_MAX = 65_536;

/** `title` as an issue has it: one line, no space at its ends. */
export function titleLine(title: string): string {
	return title.replace(/\s+/g, " ").trim();
}
