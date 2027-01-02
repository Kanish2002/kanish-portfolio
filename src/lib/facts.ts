// What the corner character tells about me when someone clicks him. It is put together from the content files at that
// moment: entries switched off in the editor are never mentioned, and the time in a job is right on the day.
import { awards, cases, experience, projects, show, site, skills } from './content';
import { tenure } from './tenure';

/** The name only tells facts apart, because some are worded anew each time. */
type Fact = [name: string, text: string];

const list = new Intl.ListFormat('en-GB');
/** Three of them at random, as "a, b and c". Inside a sentence it is "ring buffers", but still "Kafka Streams". */
const some = (items: string[]) => {
	const left = items.map((item) => item.replace(/^[A-Z](?=[a-z-]+ (?!and )[a-z])/, (letter) => letter.toLowerCase()));
	return list.format(Array.from({ length: Math.min(3, left.length) }, () => left.splice(Math.floor(Math.random() * left.length), 1)[0]));
};
const plain = (texts: (string | undefined)[]) => texts.flatMap((text): Fact[] => (text ? [[text, text]] : []));

/** Everything he knows, by topic: where I worked, my tools, my projects, and the rest about me. */
const topics = (today: Date) => [
	show.experience ? experience.jobs.flatMap(({ company, role, start, end, say, facts = [], tags = [] }) => {
		const all = plain([say, ...facts]);
		const time = tenure(start, end, today).replace(/ (?=\d+ \w+$)/, ' and ').replace('~', 'about ');
		if (/\d/.test(time)) all.push([`${company}, time`, `${role} at ${company}: ${time}${end ? '' : ' so far'}.`]);
		if (tags.length > 1) all.push([`${company}, tools`, `At ${company} I ${end ? 'worked' : 'work'} with ${some(tags)}.`]);
		return all;
	}) : [],
	show.skills ? [
		...skills.groups.map(({ name, items }): Fact => [name, `${name}? ${some(items).replace(/^./, (letter) => letter.toUpperCase())}, for a start.`]),
		['All skills', `In my toolbox: ${some(skills.groups.flatMap(({ items }) => items))}.`] satisfies Fact
	] : [],
	show.projects ? plain(projects.items.map(({ name, text, say }) => say || `I built ${name}. ${text}`)) : [],
	plain([
		...(site.guide.facts ?? []),
		site.hero.location && `I'm based in ${site.hero.location}.`,
		...(show.results ? cases.items.map(({ result, resultLabel }) => `One result I'm proud of: ${result} ${resultLabel}.`) : []),
		...(show.recognition ? awards.items.map(({ say, name, by }) => say || `${name}: ${by}.`) : [])
	])
].filter((facts) => facts.length);

const told = new Set<string>();
let last = 0;
/** A fact at random, but not what he says already. Every one is about something else than the one before, and none comes back until the rest of its topic has been told. */
export const anyFact = (now: string) => {
	const all = topics(new Date());
	if (!all.length) return now;
	last = (last + 1 + Math.floor(Math.random() * (all.length - 1))) % all.length;
	const fresh = () => all[last].filter(([name, text]) => !told.has(name) && text !== now);
	if (!fresh().length) for (const [name] of all[last]) told.delete(name);
	const left = fresh();
	if (!left.length) return now;
	const [name, text] = left[Math.floor(Math.random() * left.length)];
	told.add(name);
	return text;
};
