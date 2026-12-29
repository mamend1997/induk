async function authenticatedPostResponse(user, endpoint, payload, messages) {
  const send = async (forceRefresh) => {
    const token = await user.getIdToken(forceRefresh);
    try {
      return await fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });
    } catch {
      throw new Error(messages.unavailable);
    }
  };

  let response = await send(false);
  if (response.status === 401) response = await send(true);
  return response;
}

export async function authenticatedPost(user, endpoint, payload, messages) {
  const response = await authenticatedPostResponse(user, endpoint, payload, messages);
  const contentType = response.headers.get("content-type") || "";
  if (/text\/html/i.test(contentType)) {
    throw new Error(messages.unexpectedContentType || messages.invalidResponse);
  }
  let result;
  try { result = await response.json(); }
  catch { throw new Error(messages.invalidResponse); }
  if (!response.ok) throw new Error(result.error || `${messages.failed} (${response.status}).`);
  return result;
}

export async function authenticatedPostBlob(user, endpoint, payload, messages) {
  const response = await authenticatedPostResponse(user, endpoint, payload, messages);
  if (!response.ok) {
    let result;
    try { result = await response.json(); }
    catch { throw new Error(messages.invalidResponse); }
    throw new Error(result.error || `${messages.failed} (${response.status}).`);
  }
  return response.blob();
}
