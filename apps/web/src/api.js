export async function request(path, { token, body, signal, method } = {}) {
  const response = await fetch("/api" + path, {
    method: method ?? (body === undefined ? "GET" : "POST"), signal,
    headers: { ...(token && { Authorization: "Bearer " + token }), ...(body !== undefined && { "Content-Type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error?.message || "The API could not complete this request.");
    error.status = response.status;
    error.code = data.error?.code;
    throw error;
  }
  return data;
}
