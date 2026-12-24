export async function authenticatedPost(user, endpoint, payload, messages) {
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

  let result;
  try { result = await response.json(); }
  catch { throw new Error(messages.invalidResponse); }
  if (!response.ok) throw new Error(result.error || `${messages.failed} (${response.status}).`);
  return result;
}
