/** Networks with an icon at the top of the page. Any other profile link is listed in the footer. */
export type Network = 'instagram' | 'linkedin' | 'github';
export const network = (url: string) => /^https?:\/\/(?:[a-z]+\.)?(instagram|linkedin|github)\.com\//i.exec(url)?.[1].toLowerCase() as Network | undefined;
