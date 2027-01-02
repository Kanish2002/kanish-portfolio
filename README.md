# Kanish S — Java Backend Engineer

Personal portfolio: a 3D land that works like the augmented reality sandbox in the Research section, and a career timeline you travel through along a ridge.

## Built with

- SvelteKit and TypeScript, statically generated
- three.js for the 3D scenes in `src/lib/three/`, loaded after the page text: the opening land and the career journey (`terrain.ts`), the candlesticks and the cube
  - `ground.ts` makes a new random land on every visit: hills, hollows and lakes, with the small bumps of sand that give the contour lines their ragged run. The opening land has no end: it travels away while new strips of it come in at the front
  - `water.ts` works out lakes and streams on the graphics card. The land is a grid of cells, and each one passes water on to its lower neighbours, so rain runs downhill and stays in the hollows
  - `waves.ts` carries the rings of a click across a lake and back from its shores. Only water has them
- `src/lib/rain.ts` for the rain in front of the page. It starts when someone holds still, and lands on the letters, buttons and cards
- `src/lib/facts.ts` for what the corner character tells when someone clicks him: a random fact every time, put together from the content files at that moment
- `src/lib/face.ts` for the moving portrait: it plays the eye, lid, brow and mouth frames in `static/me/face.webp` over the flat outfit pictures
- Sveltia CMS for private editing at `/admin`
- `static/share.jpg` is the picture people see when the link is shared. It shows the name and role, so replace it when those change

## Edit the content

All text and settings live in `src/lib/content/*.json`. Change them there, or use the private editor at `/admin`. Each save is a commit to `main`, which redeploys the site.

**Switches and defaults** in the editor turns whole sections on or off and sets the colour theme, the colours of the 3D land, whether the land is new on every visit and keeps moving, and the outfits. The theme can stay the same, be random on every visit, or keep changing by itself, and *My own theme* builds a new one from a single colour. Every job, project, result, award, number and profile link also has its own *Show on the site* switch. Entries switched off are left out of the published site completely, text and pictures. They stay in the content file, so anyone who can see this repository can still read them there.

When you add a new field to a content file, add it to `static/admin/config.yml` too.

### Signing in

- **Sign In with GitHub** goes through `api/auth.js`, which lets in only the account named at the top of that file. Set it up once:
  1. On GitHub, open Settings, Developer settings, OAuth Apps, New OAuth app. Homepage URL: `https://kanish-s-portfolio.vercel.app`. Authorization callback URL: `https://kanish-s-portfolio.vercel.app/api/auth`.
  2. In Vercel, open the project's Settings, Environment Variables, and add `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` from that app. Redeploy.
- **Sign In Using Access Token** works without any setup. Follow its link to create a fine-grained token limited to this repository, with **Contents: Read and write**. The token stays in that browser, so sign out on shared computers.
- **On your own computer**, run `npm run dev`, open `/admin` in Chrome or Edge, choose **Work with Local Repository** and pick this folder. No login is needed, and nothing is published until you commit.

If the site's address changes, update it in the editor (*Address of this site*), in `static/admin/config.yml` and in the GitHub app.

The sign-in asks for access to public repositories only. Before making this repository private, change `public_repo` to `repo` in `api/auth.js` and deploy it, or the editor stops working.

## Contact form

The form posts to [FormSubmit](https://formsubmit.co), which emails each message to the address in `site.json`. It needs no account or key, but the address has to be confirmed once: send yourself a message from the live site, then click the link FormSubmit emails you. Until then, and whenever the service is unreachable, the form offers to open the visitor's own email app with the message filled in.

To use another service, change `contact.form` in `site.json` to its JSON endpoint.

## Run locally

```sh
npm install
npm run dev
```

## Verify and build

```sh
npm run check
npm run build
```

The production site is generated in `build/`.
