import photoStorageHandler from "../../netlify/functions/photo-storage.mjs";

export async function onRequest({ request }) {
  return photoStorageHandler(request);
}
