/** Dates are written YYYY-MM-DD and read as plain calendar days, whatever the time zone. */
const read = (day: string) => {
	const [year, month, date] = day.split('-').map(Number);
	return new Date(year, month - 1, date || 1);
};
const month = new Intl.DateTimeFormat('en', { month: 'short', year: 'numeric' });

/** "Nov 2022 — Feb 2026", or "Dec 2026 — Present" without an end. */
export const period = (start: string, end?: string) => `${month.format(read(start))} — ${end ? month.format(read(end)) : 'Present'}`;

/** Time in a job: years, months and days while it lasts, rounded to "~ years and months" once it has ended. */
export function tenure(start: string, end: string | undefined, today: Date) {
	const from = read(start);
	const to = end ? read(end) : new Date(today.getFullYear(), today.getMonth(), today.getDate());
	if (end) to.setDate(to.getDate() + 1); // The last day was worked too.
	if (!(to >= from)) return '';

	/** The same day, some months later. The 31st becomes the last day of a shorter month. */
	const after = (count: number) => {
		const last = new Date(from.getFullYear(), from.getMonth() + count + 1, 0).getDate();
		return new Date(from.getFullYear(), from.getMonth() + count, Math.min(from.getDate(), last));
	};
	let months = (to.getFullYear() - from.getFullYear()) * 12 + to.getMonth() - from.getMonth();
	if (after(months) > to) months--;
	let days = Math.round((to.getTime() - after(months).getTime()) / 86_400_000);
	if (end && (months || days > 14)) {
		if (days > 14) months++;
		days = 0;
	}
	const parts = ([[Math.floor(months / 12), 'year'], [months % 12, 'month'], [days, 'day']] as const)
		.filter(([count]) => count)
		.map(([count, unit]) => `${count} ${unit}${count === 1 ? '' : 's'}`);
	return `${end ? '~' : ''}${parts.join(' ') || 'first day'}`;
}
