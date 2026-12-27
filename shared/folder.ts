/** The folder at the top of Dropbox, made by the owner, where every gallery can have a folder of its own */
export const GALLERIES = "/janmors.art galerijen";
/** A name as Dropbox takes it for a file or folder; '' when nothing is left of it */
export const cleanName = (name: unknown) =>
  String(name ?? "")
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+|\.+$/g, "")
    .slice(0, 120)
    .trim();
/** The id (the path in small letters) of the folder of a gallery */
export const folderOf = (gallery: string) => `${GALLERIES}/${cleanName(gallery)}`.toLowerCase();
