// All editable text. These JSON files are what the private editor at /admin changes.
import settingsData from './settings.json';
import siteData from './site.json';
import experienceData from './experience.json';
import casesData from './cases.json';
import systemsData from './systems.json';
import projectsData from './projects.json';
import skillsData from './skills.json';
import researchData from './research.json';
import awardsData from './awards.json';

export type Step = { role: string; period: string; text: string };
export type Job = {
	show?: boolean; id: string; company: string; role: string; start: string; end?: string;
	logo?: string; location?: string; say?: string; facts?: string[]; outfit?: string; summary?: string; impact?: string; tags?: string[]; steps?: Step[];
};
export type Project = { show?: boolean; name: string; kind: string; text: string; say?: string; image?: string; tags?: string[]; live?: string; source?: string; embed?: boolean };
export type Photo = { show?: boolean; image: string; caption: string; alt: string };
type Research = { heading: string; text: string; paper?: string; paperUrl?: string; photos: Photo[]; video?: string };

/** Entries switched off in the editor stay in the file but never reach the page. */
const shown = <Item extends { show?: boolean }>(items: Item[]) => items.filter((item) => item.show !== false);

export const look = settingsData.look;
export const theme = settingsData.theme;
export const site = { ...siteData, links: shown(siteData.links), metrics: shown(siteData.metrics) };
export const experience: { heading: string; intro: string; jobs: Job[] } = { ...experienceData, jobs: shown(experienceData.jobs) };
export const cases = { ...casesData, items: shown(casesData.items) };
export const systems = systemsData;
export const projects: { heading: string; intro: string; items: Project[] } = { ...projectsData, items: shown(projectsData.items) };
export const skills = skillsData;
export const research: Research = { ...researchData, photos: shown(researchData.photos ?? []) };
export const awards = { ...awardsData, items: shown(awardsData.items) };

/** The switches from the editor. A section also disappears when nothing is left in it. */
const on = settingsData.show;
export const show = {
	...on,
	statement: on.statement && Boolean(site.statement),
	metrics: on.metrics && site.metrics.length > 0,
	experience: on.experience && experience.jobs.length > 0,
	results: on.results && cases.items.length > 0,
	systems: on.systems && systems.domains.length > 0,
	projects: on.projects && projects.items.length > 0,
	skills: on.skills && skills.groups.length > 0,
	recognition: on.recognition && (awards.items.length > 0 || on.cube)
};
