import adminHandler from "../../netlify/functions/admin.mjs";

export async function onRequest({ request }) {
  return adminHandler(request);
}
