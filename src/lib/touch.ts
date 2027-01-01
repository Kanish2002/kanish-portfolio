/** On touch screens "click" reads "tap". */
export const forTouch = (text: string) =>
	matchMedia('(hover: none)').matches ? text.replace(/\bclick\b/gi, (word) => (word[0] === 'c' ? 'tap' : 'Tap')) : text;
