// "Sign in with GitHub" for the private editor at /admin. Runs on the server, because GitHub needs a secret.
// Needs GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in the hosting settings; see the README.

// The only GitHub account that gets in.
const OWNER = 'Kanish2002';
const COOKIE = 'editor-sign-in';

export async function GET(request) {
	const { searchParams } = new URL(request.url, 'https://localhost');
	const id = process.env.GITHUB_CLIENT_ID, secret = process.env.GITHUB_CLIENT_SECRET;
	if (!id || !secret) return finish({ error: 'GitHub sign-in is not set up yet. Use an access token for now.' });

	// First visit: remember a one-time code in this browser and go to GitHub.
	if (!searchParams.has('code') && !searchParams.has('error')) {
		const state = crypto.randomUUID();
		const ask = new URLSearchParams({ client_id: id, scope: 'public_repo,read:user', state, login: OWNER, allow_signup: 'false' });
		return new Response(null, { status: 302, headers: { Location: `https://github.com/login/oauth/authorize?${ask}`, 'Cache-Control': 'no-store', 'Set-Cookie': cookie(state, 600) } });
	}

	// Back from GitHub. Without the same one-time code, this browser did not start the sign-in.
	const state = /(?:^|;\s*)editor-sign-in=([0-9a-f-]{36})(?:;|$)/.exec(request.headers.get('cookie') ?? '')?.[1];
	if (!state || state !== searchParams.get('state')) return finish({ error: 'This sign-in link is no longer valid. Please try again.' });
	if (!searchParams.get('code')) return finish({ error: 'GitHub sign-in was cancelled.' });
	try {
		const { access_token: token } = await ask('https://github.com/login/oauth/access_token', { method: 'POST', body: JSON.stringify({ client_id: id, client_secret: secret, code: searchParams.get('code') }), headers: { 'Content-Type': 'application/json' } });
		if (!token) return finish({ error: 'GitHub did not confirm the sign-in. Please try again.' });
		const { login } = await ask('https://api.github.com/user', { headers: { Authorization: `Bearer ${token}` } });
		if (String(login).toLowerCase() !== OWNER.toLowerCase()) return finish({ error: 'This editor is private.' });
		return finish({ token });
	} catch {
		return finish({ error: 'GitHub could not be reached. Please try again.' });
	}
}

const ask = async (url, options) => {
	const reply = await fetch(url, { ...options, headers: { Accept: 'application/json', 'User-Agent': 'portfolio-editor', ...options.headers }, signal: AbortSignal.timeout(10_000) });
	if (!reply.ok) throw new Error(`GitHub answered ${reply.status}`);
	return reply.json();
};

const cookie = (value, seconds) => `${COOKIE}=${value}; HttpOnly; Secure; SameSite=Lax; Path=/api; Max-Age=${seconds}`;

/** Hands the result to the editor window that opened this one, and to no other site. */
const finish = (result) => {
	const message = `authorization:github:${result.token ? 'success' : 'error'}:${JSON.stringify({ provider: 'github', ...result })}`;
	const page = `<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><title>Portfolio editor</title>
<body style="font: 1.1rem/1.5 system-ui; padding: 2rem">${result.token ? 'Signed in. This window closes by itself.' : result.error}
<script>
	addEventListener('message', ({ data, origin }) => {
		if (data === 'authorizing:github' && origin === location.origin) opener?.postMessage(${JSON.stringify(message).replaceAll('<', '\\u003c')}, origin);
	});
	opener?.postMessage('authorizing:github', location.origin);
</script>`;
	return new Response(page, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Set-Cookie': cookie('', 0) } });
};
