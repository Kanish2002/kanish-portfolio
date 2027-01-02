/** Networks with an icon, at the top and the end of the page. Any other profile link is listed by name in the footer. */
export type Network = 'instagram' | 'linkedin' | 'github';
export const network = (url: string) => /^https?:\/\/(?:[a-z]+\.)?(instagram|linkedin|github)\.com\//i.exec(url)?.[1].toLowerCase() as Network | undefined;
