// The small pictures of photos are only served with a signature, so nobody can ask the site for any picture in the Dropbox.
// The server makes the key from its Dropbox secret; people who are logged in get it, so their browser can sign the photos it lists.
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const digest = async (text: string) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));

export const makeKey = (secret: string) => digest("janmors-img:" + secret);
/** the signature of one photo: the same for all its versions, so a gallery keeps working when the photo changes */
export const sign = async (key: string, id: string) => (await digest(key + ":" + id)).slice(0, 20);
