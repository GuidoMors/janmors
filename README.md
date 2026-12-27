# janmors

The website of the artist Jan Mors.

- **Loodsloper** (`/`): a walk through his workshop, "de loods". Things in a room can open a gallery, and details in a painting can open another one.
- **Behind the door** (`/login`): photos in Dropbox, galleries, painted rooms, a paint studio, accounts.

Everything runs in one Cloudflare Worker with a D1 database. The photos stay in Dropbox; the site only keeps a list of them.

| Folder | What is in it |
| --- | --- |
| `server/` | The Worker: accounts, Dropbox, photos, galleries, rooms |
| `src/loodsloper/` | The walk. `rooms.json` holds the doorways of all 102 views |
| `src/show/` | The gallery window and the six looks |
| `src/studio/` | The painting table |
| `src/admin/` | The pages behind the login |
| `src/nl.ts` | All Dutch texts, by their English source |
| `shared/` | Used by both the server and the pages |
| `migrations/` | The database tables. The site applies new files itself after a deploy |
| `public/` | Room photos and gallery backgrounds |

## Setting it up

You need Node 22.12 or newer, and accounts at GitHub, Cloudflare and Dropbox.

### 1. Install

```
npm ci
npx wrangler login
```

### 2. Database

```
npx wrangler d1 create janmors
```

If it asks to add the database to your configuration, answer no. Put the `database_id` it shows in `wrangler.jsonc`, in place of the zeros, then commit and push.

### 3. Cloudflare

In the Cloudflare dashboard: **Workers & Pages > Create application**, connect GitHub and choose this repository.

| Field | Value |
| --- | --- |
| Name | `janmors` (must be the same as `name` in `wrangler.jsonc`) |
| Build command | `npm run build` |
| Deploy command | `npx wrangler deploy` |

From now on every push to `main` puts the site online.

### 4. First admin

```
npm run admin
```

It asks for an email address, a name and a password. The same command also gives an existing account a new password, for when an admin is locked out. `npm run admin -- --print` shows the SQL instead, to paste in the dashboard under **D1 > janmors > Console**.

### 5. Dropbox

1. Go to <https://www.dropbox.com/developers/apps> and choose **Create app**: *Scoped access*, then *App folder*. The site can then only reach its own folder, `Apps/<name of the app>`.
2. On the **Permissions** tab, tick `account_info.read`, `files.metadata.read`, `files.content.read` and `files.content.write`, and press **Submit**. Do this before connecting; otherwise you have to connect again.
3. On the **Settings** tab, under **Redirect URIs**, add `https://<your site>/api/dropbox/callback`. Add one for every address you use to connect. The Settings page of the site shows the exact address.
4. Give the site the app key and app secret: in the Cloudflare dashboard under **janmors > Settings > Variables and Secrets**, both of type **Secret**, or with the commands below. Type **Text** also works, but a value of type Secret is stored encrypted and never shown again.

   ```
   npx wrangler secret put DROPBOX_KEY
   npx wrangler secret put DROPBOX_SECRET
   ```
5. Log in on the site and choose **Settings > Connect Dropbox**.

Photos you put in that Dropbox folder yourself also appear on the site: when someone opens the pages behind the login, or within half an hour.

### 6. Your own domain

Add the domain to Cloudflare (**Add a domain**) and set the two nameservers it gives you at the company where the domain is registered. Then add it under **janmors > Settings > Domains & Routes**. Add the redirect address with the new domain in the Dropbox app too.

## Working on it

```
cp .dev.vars.example .dev.vars    # Dropbox key and secret, if you need photos
npm run admin -- --local
npm run dev                       # http://localhost:5180
npm test                          # builds, then tests against a stand-in for Dropbox
```

For Dropbox on your own computer, add `http://localhost:5180/api/dropbox/callback` as a redirect address.

- A new text: write it in English inside `t("…")` and add the Dutch to `src/nl.ts`. A test fails when one is missing.
- A new table or column: add a file to `migrations/`, such as `0002_….sql`. Never change one that is already online.

## A Dropbox folder for each gallery

The button "Move images to this gallery folder" on the Galleries page moves the photos of a gallery to `janmors.art galerijen/<name of the gallery>` in Dropbox. The top folder must exist; the gallery's own folder is made when needed. When all of them are there already, the button is grey and says so. The name is in `GALLERIES` in `shared/folder.ts`.

## Accounts

| | Admin | User |
| --- | --- | --- |
| Make, change and delete galleries | yes | yes |
| Paint, saved as a new photo | yes | yes |
| Make folders and move photos | yes | yes |
| Upload, rename and delete photos (not those in a gallery), delete folders | yes | no |
| Change Loodsloper rooms: place galleries, paint them, choose the painted or original version | yes | yes |
| Accounts, passwords and Dropbox | yes | no |
